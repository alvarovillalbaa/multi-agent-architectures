import { choiceOperation, digest, proposal, seal, unseal, validateSpec } from './graph-contract.mjs';
import { facts, grade } from './graph-corpus.mjs';

const terminal = new Set(['completed', 'error', 'cancelled', 'skipped']);
const billable = node => node.kind === 'agent' || (node.kind === 'decision' && node.policy !== 'rule');
const validChoice = (node, value) => value && Object.keys(value).length === 2 &&
  value.operation === choiceOperation(node.action) && node.choices.includes(value.key);
const failure = (reason, uncertain = false) => ({ error: reason, uncertain });

function matches(edge, state) {
  if (!terminal.has(state.status)) return false;
  switch (edge.condition) {
    case 'terminal': return true;
    case 'failure': return state.status === 'error';
    case 'approved': return state.output?.human?.decision === 'approved';
    case 'disagreement': return state.output?.disagreement === true;
    default: return state.status === 'completed';
  }
}

function projection(source, target, edge, state, task) {
  if (!target.scopes.includes(source.visibility) || !state.output || edge.data === 'none') return null;
  const { proposal: picks, confidence, disagreement, evidence, human } = state.output;
  const canReadSource = source.scopes.every(scope => target.scopes.includes(scope));
  if (edge.data === 'evidence') return evidence ? Object.fromEntries(
    Object.entries(evidence).filter(([scope]) => target.scopes.includes(scope))) : null;
  if (!picks) return null;
  let visible = picks;
  if (!canReadSource) {
    const slugs = new Set(Object.values(facts(task)).filter(Array.isArray).flat().filter(row => row?.id).map(row => row.id));
    visible = picks.filter(item => slugs.has(item) || /^[a-d]:(supported|contradiction|omission|insufficient)$/.test(item));
  }
  const material = { proposal: visible, confidence };
  if (edge.data === 'proposal' || edge.data === 'summary' || !canReadSource) return material;
  return { ...material, ...(disagreement === undefined ? {} : { disagreement }), ...(human ? { human } : {}) };
}

const cleanProposal = output => output?.proposal === undefined ? null : proposal({
  proposal: output.proposal, confidence: output.confidence,
});

function choose(proposals, weights) {
  const tally = new Map();
  for (const [i, p] of proposals.entries()) {
    const key = digest(p.proposal);
    const row = tally.get(key) ?? { answer: p, count: 0 };
    row.count += weights[i];
    tally.set(key, row);
  }
  const winner = [...tally.values()].sort((a, b) => b.count - a.count)[0];
  return winner ? { ...winner.answer, disagreement: tally.size > 1 } : failure('no-proposal');
}

function localResult(node, request, task, operations) {
  const replies = request.messages.filter(message => message.value?.proposal);
  const inputs = replies.map(message => cleanProposal(message.value));
  const last = inputs.at(-1);
  if (node.kind === 'decision') {
    if (node.offerSources) {
      const offered = node.choices.flatMap(key => {
        const reply = replies.find(message => message.from === node.offerSources[key]);
        return reply ? [{ key, confidence: reply.value.confidence }] : [];
      });
      if (node.action === 'offers') offered.sort((a, b) => b.confidence - a.confidence);
      return offered.length ? { choice: { operation: choiceOperation(node.action), key: offered[0].key } } : failure('no-eligible-offer');
    }
    const preferred = node.action === 'route' ? (task.factors.parallel ? 'group' : 'solo') :
      (task.factors.conflict || task.factors.recovery ? 'review' : 'keep');
    const key = node.action === 'retire' ? node.choices.find(bundle => request.state.enabled.includes(bundle)) :
      node.choices.includes(preferred) ? preferred : node.choices[0];
    return key ? { choice: { operation: choiceOperation(node.action), key } } : failure('bundle-inactive');
  }
  if (node.kind === 'human') {
    const decision = request.simulatedHuman === 'decline' ? 'declined' : 'approved';
    return { ...(last ?? {}), human: { simulated: true, mode: node.action, decision } };
  }
  if (node.kind === 'tool') {
    if (node.action === 'facts') return { evidence: request.facts };
    if (!last) return failure('missing-tool-argument');
    if (node.action === 'check-format') return last;
    if (task.stratum !== 'instruction' || !grade(task, last).success) return failure('reservation-infeasible');
    const operationId = request.operationId.split('/')[0] + '/reservation';
    if (operations.has(operationId)) return { ...operations.get(operationId), deduplicated: true };
    const result = { ...last, operation: { id: operationId, itinerary: last.proposal } };
    operations.set(operationId, result);
    return result;
  }
  if (node.action === 'first') return inputs[0] ?? failure('no-proposal');
  if (node.action === 'answer') {
    if (!last) return failure('no-proposal');
    if (task.stratum !== 'instruction' || !grade(task, last).success) return last;
    const operationId = request.operationId.split('/')[0] + '/reservation';
    const operation = { id: operationId, itinerary: last.proposal };
    const prior = operations.get(operationId);
    if (prior && digest(prior.operation) !== digest(operation)) return failure('reservation-conflict');
    const result = { ...last, operation };
    if (!prior) operations.set(operationId, result);
    return prior ? { ...result, deduplicated: true } : result;
  }
  return choose(inputs, replies.map(message => node.action === 'weighted' ? message.weight : 1));
}

export async function executeGraph(inputSpec, trial, driver, { epoch = null, journal = () => {} } = {}) {
  const spec = validateSpec(unseal(inputSpec));
  const manifest = unseal(trial);
  if (manifest.architectureSha256 !== inputSpec.sha256 || manifest.taskSha256 !== manifest.task.sha256) throw new Error('Unbound trial');
  const task = unseal(manifest.task);
  const state = new Map(spec.nodes.map(node => [node.id, { status: 'pending', visit: 0, attempt: 0, depth: 0, span: 0 }]));
  const nodes = new Map(spec.nodes.map(n => [n.id, n]));
  const incoming = new Map(spec.nodes.map(node => [node.id, spec.edges.filter(e => e.to === node.id && e.from !== node.id)]));
  const active = new Map(), board = new Map(), operations = new Map(), histories = new Map(), enabled = new Set();
  const events = [], observations = [], actual = [];
  let clock = 0, callCount = 0, requestCeilingUsed = 0, messageCount = 0, nodeCount = 0, boardVersion = 0, responsibility = null;
  let stop = null, recovered = false, finishTime = null, work = 0;
  const emit = (type, fields) => {
    const event = { seq: events.length + 1, t: clock, type, ...fields };
    journal(event);
    events.push(event);
  };
  const transition = (name, status, reason) => {
    state.get(name).status = status;
    emit(status, { node: name, reason });
  };
  const cancel = (name, reason) => {
    const entry = state.get(name);
    if (terminal.has(entry.status)) return;
    transition(name, 'cancelled', reason);
    for (const handle of active.values()) if (handle.node.id === name) handle.abort.abort();
  };

  function schedule(node, entry, parents) {
    const loop = entry.status === 'repeat';
    const retry = entry.status === 'retry';
    if (++nodeCount > spec.limits.nodes || (billable(node) && ++callCount > spec.limits.calls)) {
      stop = 'execution-limit';
      return;
    }
    if (billable(node)) requestCeilingUsed += node.tools.includes('facts') ? 2 : 1;
    if (!retry) entry.visit++;
    entry.attempt = retry ? entry.attempt + 1 : 1;
    const priorDepth = Math.max(0, ...parents.map(e => state.get(e.from).depth));
    entry.depth = loop ? entry.depth + 1 : retry ? entry.depth : priorDepth + 1;
    if (entry.depth > spec.limits.depth) { stop = 'depth-limit'; return; }
    const messages = [];
    for (const edge of parents) {
      const source = nodes.get(edge.from);
      const value = projection(source, node, edge, state.get(edge.from), task);
      actual.push({ from: edge.from, to: node.id, channel: edge.channel, data: edge.data, control: edge.control });
      if (value) messages.push({ from: edge.from, channel: edge.channel, value, weight: source.weight });
      if (edge.control !== 'none') {
        const before = responsibility;
        if (edge.control === 'handoff' || edge.control === 'return') responsibility = node.role;
        if (edge.control === 'invoke' && !responsibility) responsibility = source.role;
        emit('control', { operation: edge.control, caller: source.role, recipient: node.role, before, after: responsibility });
      }
    }
    if ((loop || retry) && entry.output?.proposal) messages.push({ from: node.id, channel: 'direct', value: cleanProposal(entry.output), weight: node.weight });
    const history = node.history === 'private' ? [node.role] : node.history === 'team' ? [...histories.keys()] : [];
    const projectedHistory = history.flatMap(role => (histories.get(role) ?? [])
      .filter(record => record.scopes.every(scope => node.scopes.includes(scope))).map(record => record.output));
    const visibleBoard = node.board === 'none' ? [] : [...board].filter(([, value]) =>
      value.scopes.every(scope => node.scopes.includes(scope))).map(([key, value]) => ({ key, ...value }));
    messageCount += messages.length + projectedHistory.length + visibleBoard.length;
    if (messageCount > spec.limits.messages) { stop = 'message-limit'; return; }
    if (!responsibility && node.kind === 'agent') responsibility = node.role;
    const id = [manifest.id, node.id, entry.visit, entry.attempt].join('/');
    const context = node.kind === 'decision' || node.kind === 'agent' || node.kind === 'tool';
    const showFacts = node.kind === 'tool' || !node.tools.includes('facts') || !task.tools.includes('facts');
    const request = {
      id, nodeId: node.id, visit: entry.visit, attempt: entry.attempt, operationId: [manifest.id, node.id, entry.visit].join('/'),
      facts: !context ? {} : Object.fromEntries(node.scopes.filter(scope => showFacts || scope === 'public').map(scope => [scope, task.state[scope]])),
      tools: node.tools.filter(name => task.tools.includes(name)), skills: node.skills, prompt: node.prompt,
      role: node.role, messages, history: projectedHistory, board: visibleBoard, baseVersion: boardVersion,
      state: { owner: responsibility, active: [...active.values()].filter(h => state.get(h.node.id).status === 'running').map(h => h.node.id),
        enabled: [...enabled].sort(), boardVersion },
      remaining: { nodes: spec.limits.nodes - nodeCount, messages: spec.limits.messages - messageCount,
        calls: spec.limits.calls - callCount, depth: spec.limits.depth - entry.depth, time: spec.limits.time - clock,
        costMicrousd: Math.max(0, manifest.episodeCapMicrousd - requestCeilingUsed * manifest.requestCapMicrousd) },
      ...(manifest.simulatedHuman ? { simulatedHuman: manifest.simulatedHuman } : {}),
    };
    entry.status = 'running';
    entry.started = clock;
    entry.span = Math.max(loop || retry ? entry.span : 0, ...parents.map(edge => state.get(edge.from).span));
    emit('start', { node: node.id, request, billable: billable(node) });
    const abort = new AbortController();
    const compute = () => node.kind === 'tool' && !request.tools.includes(node.action) ? failure('tool-denied') :
      localResult(node, request, task, operations);
    active.set(id, { id, node, request, abort, handle: driver.start({ node, request, task, manifest, clock, signal: abort.signal, billable: billable(node), compute }) });
    if (node.cancelLate) for (const edge of incoming.get(node.id)) {
      if (!parents.includes(edge)) cancel(edge.from, node.action === 'queue-claim' ? 'assignment-claimed' : 'quorum');
    }
  }

  function ready() {
    let updated = false;
    for (const node of spec.nodes) {
      const entry = state.get(node.id);
      if (!['pending', 'repeat', 'retry'].includes(entry.status)) continue;
      const edges = incoming.get(node.id);
      const settled = edges.every(edge => terminal.has(state.get(edge.from).status));
      if (node.gate && !enabled.has(node.gate)) {
        if (settled) { transition(node.id, 'skipped', 'inactive-bundle'); updated = true; }
        continue;
      }
      const matched = edges.filter(edge => matches(edge, state.get(edge.from)));
      const required = node.join === 'subset' ? matched.filter(e => node.required.includes(e.from)) : matched;
      const go = !edges.length || node.join === 'all' && matched.length === edges.length ||
        node.join === 'any' && matched.length >= 1 || node.join === 'quorum' && matched.length >= node.quorum ||
        node.join === 'subset' && required.length === node.required.length;
      if (!go) {
        if (settled) { transition(node.id, 'skipped', 'dependency'); updated = true; }
        continue;
      }
      const running = [...active.values()].filter(h => state.get(h.node.id).status === 'running').length;
      if (running >= spec.limits.concurrent) continue;
      schedule(node, entry, required);
      if (stop) return false;
      updated = true;
    }
    return updated;
  }

  while (true) {
    if (!stop && clock >= spec.limits.time && finishTime === null) stop = 'time-limit';
    if (stop) for (const node of spec.nodes) cancel(node.id, stop);
    else while (ready()) { /* Start all eligible nodes in graph order at this tick. */ }
    if (stop && [...state.values()].some(entry => !terminal.has(entry.status))) continue;
    if (terminal.has(state.get(spec.final).status) && finishTime === null) finishTime = clock;
    if (!active.size) break;
    const observation = await driver.next(active, clock, stop || finishTime !== null ? null : spec.limits.time);
    if (!Number.isSafeInteger(observation.t) || observation.t < clock) throw new Error('Invalid completion clock');
    clock = observation.t;
    observations.push(observation);
    if (observation.deadline) { stop = 'time-limit'; continue; }
    const execution = active.get(observation.id);
    if (!execution) throw new Error('Unknown or duplicate completion');
    active.delete(observation.id);
    const { node, request } = execution;
    const entry = state.get(node.id);
    const elapsed = clock - entry.started;
    work += elapsed;
    if (entry.status === 'cancelled') {
      emit('late', { node: node.id, id: observation.id, result: observation.result });
      continue;
    }
    let output = observation.result;
    if (billable(node) && node.kind === 'agent' && !output?.error) {
      try { output = { ...proposal(output.answer), ...(output.continue === true ? { continue: true } : {}) }; }
      catch { output = failure('invalid-reply'); }
    }
    if (!output || typeof output !== 'object') output = failure('invalid-result');
    if (node.kind === 'decision' && !output.error) {
      if (!validChoice(node, output.choice)) output = failure('unregistered-patch');
      else if (node.action === 'retire' && !enabled.has(output.choice.key)) output = failure('bundle-inactive');
      else {
        const before = [...enabled].sort();
        const { key } = output.choice;
        const retire = node.action === 'retire';
        if (retire) enabled.delete(key);
        else enabled.add(key);
        emit('decision', { node: node.id, operation: output.choice.operation, key, before,
          after: [...enabled].sort(), remaining: request.remaining, members: spec.bundles[key] });
        if (retire) for (const member of spec.bundles[key]) cancel(member, 'team-dissolved');
      }
    }
    if (output.error) {
      emit('failure', { node: node.id, id: request.id, reason: output.error, uncertain: Boolean(output.uncertain) });
      if (node.retry && entry.attempt === 1 && !output.uncertain && output.retryable !== false) {
        entry.span += elapsed;
        entry.status = 'retry';
        continue;
      }
      transition(node.id, 'error', output.error);
      if (node.id === spec.final) stop = output.error;
      continue;
    }
    if (entry.attempt > 1) recovered = true;
    if (output.continue && entry.visit >= node.repeat) {
      transition(node.id, 'error', 'round-limit');
      stop = 'round-limit';
      continue;
    }
    entry.output = output;
    entry.span += elapsed;
    if (output.operation) emit(output.deduplicated ? 'operation-reused' : 'operation', { node: node.id, ...output.operation });
    if (output.human) emit('human', { node: node.id, ...output.human });
    if (node.board === 'write' && output.proposal) {
      const before = boardVersion;
      const conflict = before !== request.baseVersion;
      // Retain every proposal by author and keep the first successful shared revision.
      const key = conflict ? 'alternative-' + node.id : 'current';
      board.set(key, { revision: ++boardVersion, author: node.id, scopes: node.scopes, answer: cleanProposal(output) });
      emit('board', { node: node.id, base: request.baseVersion, before, after: boardVersion, conflict, key });
    }
    if (node.kind === 'agent') {
      const records = histories.get(node.role) ?? [];
      records.push({ scopes: node.scopes, output: cleanProposal(output) });
      histories.set(node.role, records);
    }
    emit(output.continue ? 'round' : 'finish', { node: node.id, id: request.id, result: output });
    entry.status = output.continue ? 'repeat' : 'completed';
  }
  driver.end?.();
  const final = state.get(spec.final);
  const answer = final.status === 'completed' ? cleanProposal(final.output) : null;
  const result = { status: answer ? 'completed' : 'error', reason: answer ? 'final-artifact' : stop ?? 'unreachable-final',
    recovered, answer, grade: grade(task, answer), latency: finishTime ?? clock, criticalPath: final.span,
    work, owner: responsibility, board: [...board], state: [...state].map(([id, entry]) => ({ id, status: entry.status })),
    calls: callCount, messages: messageCount, operations: [...operations.values()] };
  return seal({ version: 'ExecutionTrace/v1', trialSha256: trial.sha256, id: manifest.id, clock: driver.clock,
    epoch, events, observations, actual, shapeSha256: digest(actual.map(({ from, to, ...edge }) =>
      ({ from: nodes.get(from).action, to: nodes.get(to).action, ...edge }))), result });
}

export function logicalDriver(script) {
  return { clock: 'logical-ms',
    start(context) {
      return { t: context.clock + script.duration(context), resolve: () => script.result(context) };
    },
    async next(active, clock, deadline) {
      const item = [...active.values()].sort((a, b) => a.handle.t - b.handle.t)[0];
      if (deadline !== null && item.handle.t > deadline) return { deadline: true, t: deadline };
      return { id: item.id, t: item.handle.t, result: await item.handle.resolve() };
    },
  };
}

export function realtimeDriver(run) {
  const started = performance.now();
  let available = [], notify;
  return { clock: 'wall-ms',
    start(context) {
      void Promise.resolve().then(() => context.billable ? run(context) : context.compute())
        .catch(error => {
          // SDKs wrap transport failures in APIConnectionError. Losing the
          // underlying uncertainty here can cause a second billable dispatch.
          for (let cause = error, depth = 0; cause && depth < 8; cause = cause.cause, depth++) {
            if (cause.benchmarkReason) return {
              ...failure(cause.benchmarkReason, Boolean(cause.uncertain)),
              ...(cause.retryable === false ? { retryable: false } : {}),
            };
          }
          return failure('adapter-error', context.billable);
        })
        .then(result => {
          available.push({ id: context.request.id, t: Math.floor(performance.now() - started), result });
          notify?.();
        });
    },
    async next(active, clock, deadline) {
      let alarm;
      if (!available.length) await new Promise(resolve => {
        notify = resolve;
        if (deadline !== null) alarm = setTimeout(resolve, Math.max(0, deadline - (performance.now() - started)));
      });
      clearTimeout(alarm);
      notify = undefined;
      if (!available.length || deadline !== null && available[0].t > deadline) return { deadline: true, t: deadline };
      const next = available.shift();
      return { ...next, t: Math.max(clock, next.t) };
    },
  };
}

export async function replayGraph(spec, trial, trace) {
  const { observations, clock, epoch } = unseal(trace);
  let i = 0;
  const replayed = await executeGraph(spec, trial, { clock, start: ({ compute }) => ({ compute }),
    next: async (active, logicalClock, deadline) => {
      const item = observations[i++];
      if (!item || (item.deadline ? item.t !== deadline : !active.has(item.id))) throw new Error('Replay cannot consume observation');
      // Reconstruct local effects and avoid treating archived tool results as authority.
      if (!item.deadline) {
        const handle = active.get(item.id);
        if (!billable(handle.node) && !item.result?.error && !handle.abort.signal.aborted) {
          const local = handle.handle?.compute?.();
          if (local && digest(local) !== digest(item.result)) throw new Error('Local observation differs');
        }
      }
      return item;
    },
    end: () => { if (i !== observations.length) throw new Error('Unused replay observations'); },
  }, { epoch });
  if (replayed.sha256 !== trace.sha256) throw new Error('Graph replay differs from archived trace');
  return replayed;
}
