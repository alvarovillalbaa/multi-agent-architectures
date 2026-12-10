import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { gradeOutcome } from '../src/architectures.mjs';
import { campaignCases, casePass, isLegacyInvalidRoute } from '../src/factor-study.mjs';
import { openAiUsageContract, usageQuote } from '../src/openai-usage.mjs';

const hash = value => createHash('sha256').update(value).digest('hex');
const integer = value => Number.isSafeInteger(value) && value >= 0;
const identifier = value => typeof value === 'string' && value.length > 0;
const tokenPair = ({ inputTokens, outputTokens }) => [inputTokens, outputTokens];
const caseKey = ({ taskId, profile }) => JSON.stringify([taskId, profile.architecture, profile.roles, profile.capabilities, profile.expertise]);
const actorKey = ({ runId, actorOrdinal }) => JSON.stringify([runId, actorOrdinal]);
const actorIdentity = ({ runId, taskId, role, stage }, actorOrdinal) =>
  ({ runId, taskId, role, actorOrdinal, ...(stage === undefined ? {} : { stage }) });
const usageEvents = new Set(['provider-reservation', 'provider-usage', 'provider-failure', 'provider-unverified-model', 'eve-reservation', 'eve-model-usage',
  'eve-completed', 'eve-failure', 'eve-unverified-model', 'eve-unverified-capability']);

function unique(rows, key, label) {
  const index = new Map();
  for (const row of rows) {
    const value = key(row);
    if (!identifier(value) || index.has(value)) throw new Error(`Missing or duplicate ${label}`);
    index.set(value, row);
  }
  return index;
}

function requireTokens(receipt) {
  if (!tokenPair(receipt).every(integer)) throw new Error('Receipt lacks valid token counts');
}

function linkedActors(events, byRun, contract) {
  if (contract !== undefined && contract !== 'actor-invocation-v1') throw new Error('Unknown usage trace contract');
  if (!contract && !events.some(event => event.actorTrace)) return null;
  const linked = new Map();
  for (const event of events) {
    if (event.state === 'invoked') {
      const identity = actorIdentity(event, event.ordinal);
      const key = actorKey(identity);
      if (linked.has(key) || byRun.get(event.runId)?.taskId !== event.taskId || !Number.isSafeInteger(event.ordinal)) {
        throw new Error('Usage trace has an invalid actor invocation');
      }
      linked.set(key, { identity, rows: [], reservations: [] });
    } else if (event.state === 'completed' || event.state === 'failed') {
      const identity = actorIdentity(event, event.actorOrdinal);
      const actor = linked.get(actorKey(identity));
      if (!actor || actor.terminal || !isDeepStrictEqual(actor.identity, identity)) throw new Error('Actor result has no matching invocation');
      actor.terminal = event.state;
    } else if (usageEvents.has(event.type)) {
      const actor = event.actorTrace && linked.get(actorKey(event.actorTrace));
      if (!actor || actor.terminal || !isDeepStrictEqual(actor.identity, event.actorTrace)) {
        throw new Error('Usage event has no open actor invocation');
      }
    }
  }
  if ([...linked.values()].some(actor => !actor.terminal && byRun.get(actor.identity.runId)?.status !== 'interrupted')) {
    throw new Error('Usage trace has an unfinished invocation outside an interrupted case');
  }
  return linked;
}

function summarize(rows, costKey) {
  const result = { receipts: rows.length, inputTokens: 0, outputTokens: 0 };
  for (const receipt of rows) {
    result.inputTokens += receipt.inputTokens;
    result.outputTokens += receipt.outputTokens;
  }
  if (costKey) {
    const priced = rows.filter(receipt => integer(receipt[costKey]));
    result.pricedReceipts = priced.length;
    result[costKey] = priced.reduce((total, receipt) => total + receipt[costKey], 0);
  }
  return result;
}

function openAiLedger(events, plan, results) {
  const reservations = new Map();
  const rows = [];
  const unverifiedModelReplies = [];
  const overrunReceipts = [];
  const bounded = plan.openAiUsageContract === openAiUsageContract;
  const quote = bounded ? usageQuote(plan.model) : undefined;
  if (plan.openAiUsageContract !== undefined &&
      (!bounded || !quote || !integer(plan.budgetMicrousd) || plan.usageTraceContract !== 'actor-invocation-v1')) {
    throw new Error('Unknown or invalid OpenAI usage contract');
  }
  let liability = 0;
  for (const event of events) {
    if (event.type === 'provider-reservation') {
      if (!identifier(event.id) || reservations.has(event.id) || event.model !== plan.model || !integer(event.amount)) {
        throw new Error('Invalid OpenAI reservation');
      }
      const { tokenBounds } = event;
      if (bounded && (!tokenBounds || Object.keys(tokenBounds).length !== 2 ||
          !integer(tokenBounds.inputTokens) || tokenBounds.inputTokens < 2048 ||
          !integer(tokenBounds.outputTokens) || tokenBounds.outputTokens < 1 || tokenBounds.outputTokens > 2048 ||
          quote(...tokenPair(tokenBounds)) !== event.amount)) {
        throw new Error('Invalid OpenAI reservation token bounds');
      }
      reservations.set(event.id, { amount: event.amount, settled: false, charged: false,
        actorTrace: event.actorTrace, ...(bounded ? { tokenBounds } : {}) });
      liability += event.amount;
      if (liability > plan.budgetMicrousd) throw new Error('OpenAI reservation exceeds the campaign budget');
    } else if (['provider-usage', 'provider-failure', 'provider-unverified-model'].includes(event.type)) {
      const reservation = reservations.get(event.id);
      if (!reservation || reservation.settled || !isDeepStrictEqual(reservation.actorTrace, event.actorTrace)) {
        throw new Error('OpenAI receipt has no matching reservation');
      }
      reservation.settled = true;
      if (event.type === 'provider-usage') {
        requireTokens(event);
        if (event.model !== plan.model || !integer(event.estimatedMicrousd) ||
            (!bounded && event.estimatedMicrousd > reservation.amount)) {
          throw new Error('OpenAI reported a different model or a charge outside the reservation');
        }
        if (bounded && quote(...tokenPair(event)) !== event.estimatedMicrousd) {
          throw new Error('OpenAI charge does not match its recorded tokens');
        }
        reservation.charged = true;
        liability = liability - reservation.amount + event.estimatedMicrousd;
        if (!integer(liability)) throw new Error('OpenAI liability exceeds the exact accounting range');
        const { tokenBounds } = reservation;
        if (tokenBounds && (event.inputTokens > tokenBounds.inputTokens || event.outputTokens > tokenBounds.outputTokens)) {
          reservation.overrun = true;
          const { responseId, inputTokens, outputTokens, estimatedMicrousd, actorTrace } = event;
          overrunReceipts.push({ responseId, inputTokens, outputTokens, estimatedMicrousd, tokenBounds,
            liabilityMicrousd: liability, ...(actorTrace ? { actorTrace } : {}) });
        }
        rows.push(event);
      } else if (event.type === 'provider-unverified-model') {
        const { reportedModel, responseId, requestId, reportedUsage, actorTrace } = event;
        if ((reportedModel !== null && (!identifier(reportedModel) || reportedModel === plan.model)) ||
            (responseId !== null && !identifier(responseId)) || (requestId !== null && typeof requestId !== 'string') ||
            (reportedUsage !== undefined && (!reportedUsage || !tokenPair(reportedUsage).every(integer)))) {
          throw new Error('Invalid OpenAI unverified model receipt');
        }
        reservation.unverifiedModel = true;
        unverifiedModelReplies.push({ reportedModel, responseId, requestId,
          ...(reportedUsage ? { reportedUsage } : {}), ...(actorTrace ? { actorTrace } : {}) });
      }
    } else continue;
    if ((event.type === 'provider-reservation' || event.type === 'provider-usage') && event.liability !== liability) {
      throw new Error('OpenAI liability journal does not reconcile');
    }
  }
  if ((results && liability !== results.liabilityMicrousd) || (!bounded && liability > plan.budgetMicrousd)) {
    throw new Error('OpenAI final liability does not reconcile');
  }
  const indexed = unique(rows, event => event.responseId, 'OpenAI response ID');
  const unverifiedIds = unique(unverifiedModelReplies.filter(receipt => receipt.responseId !== null),
    event => event.responseId, 'unverified OpenAI response ID');
  if ([...unverifiedIds.keys()].some(id => indexed.has(id))) throw new Error('An unverified response also appears in verified usage');
  const withoutUsage = [...reservations.values()].filter(item => !item.charged);
  return {
    rows,
    unverifiedModelReplies,
    actorReservations: [...reservations.values()].filter(item => item.actorTrace),
    costKey: 'estimatedMicrousd',
    evidence: 'OpenAI transport receipts',
    reservation: {
      requestsReserved: reservations.size, liabilityMicrousd: liability,
      withoutUsage: withoutUsage.length, withoutUsageMicrousd: withoutUsage.reduce((total, item) => total + item.amount, 0),
      ...(overrunReceipts.length ? { overrunReceipts, overBudgetMicrousd: Math.max(0, liability - plan.budgetMicrousd) } : {}),
    },
    forActor(actor) {
      if (!Array.isArray(actor.usage) || !actor.usage.length || actor.requestId !== actor.usage.at(-1).responseId) {
        throw new Error('OpenAI actor has no matching final response ID');
      }
      return actor.usage.map(item => {
        const receipt = indexed.get(item.responseId);
        if (!receipt || !isDeepStrictEqual(tokenPair(receipt), tokenPair(item)) || receipt.requestId !== item.requestId ||
            (receipt.actorTrace && !isDeepStrictEqual(receipt.actorTrace, actorIdentity(actor, actor.actorOrdinal)))) {
          throw new Error('OpenAI actor tokens do not match their transport receipt');
        }
        return receipt;
      });
    },
  };
}

function eveLedger(events, plan, results) {
  let liability = 0;
  const reservations = events.filter(event => event.type === 'eve-reservation');
  const actorReservations = new Map();
  for (const event of reservations) {
    if (!integer(event.reserveMicrousd) || event.model !== plan.model) throw new Error('Invalid Eve reservation');
    liability += event.reserveMicrousd;
    if (event.liability !== liability) throw new Error('Eve reservation journal does not reconcile');
    if (event.actorTrace) {
      const key = actorKey(event.actorTrace);
      if (actorReservations.has(key) || event.role !== event.actorTrace.role) throw new Error('Invalid Eve actor reservation');
      actorReservations.set(key, { actorTrace: event.actorTrace, amount: event.reserveMicrousd, charged: false });
    }
  }
  if ((results && liability !== results.liabilityMicrousd) || liability > plan.budgetMicrousd) {
    throw new Error('Eve final liability does not reconcile');
  }

  const archived = events.filter(event => ['eve-local-usage', 'eve-local-gateway'].includes(event.type));
  const captured = events.filter(event => event.type === 'eve-model-usage');
  const linked = plan.usageTraceContract || actorReservations.size > 0 || captured.length > 0;
  if (linked && archived.length) throw new Error('Eve archive mixes model steps and legacy Gateway receipts');
  const completions = unique(events.filter(event => ['eve-local-completed', 'eve-completed'].includes(event.type)),
    event => event.sessionId, 'Eve completed session ID');
  const sessions = new Map();
  const rows = [];
  const sessionOwners = new Map();
  function bindSession(event) {
    const key = event.actorTrace && actorKey(event.actorTrace);
    const reservation = actorReservations.get(key);
    if (!identifier(event.sessionId) || !reservation ||
        (reservation.sessionId && reservation.sessionId !== event.sessionId) ||
        (sessionOwners.has(event.sessionId) && sessionOwners.get(event.sessionId) !== key)) {
      throw new Error('Eve session has no matching actor reservation');
    }
    sessionOwners.set(event.sessionId, key);
    reservation.sessionId = event.sessionId;
    return reservation;
  }
  for (const event of archived) {
    if (event.httpStatus !== 200 || !identifier(event.sessionId) || (event.model && event.model !== plan.model)) {
      throw new Error('Unsupported archived Gateway usage receipt');
    }
    requireTokens(event);
    if (event.gatewayCostNanoUsd !== undefined && event.gatewayCostNanoUsd !== null && !integer(event.gatewayCostNanoUsd)) {
      throw new Error('Invalid Gateway cost');
    }
    if (!sessions.has(event.sessionId)) sessions.set(event.sessionId, []);
    sessions.get(event.sessionId).push(event);
    rows.push(event);
  }
  if (archived.length) unique(rows, event => event.responseId, 'Gateway response ID');
  else if (linked) {
    unique(captured, event => JSON.stringify([event.sessionId, event.modelRunId]), 'Eve model step');
    for (const event of captured) {
      if (![event.modelRunId, event.modelId, event.turnId].every(identifier)) throw new Error('Invalid Eve model step');
      requireTokens(event);
      bindSession(event).charged = true;
      if (!sessions.has(event.sessionId)) sessions.set(event.sessionId, []);
      sessions.get(event.sessionId).push(event);
      rows.push(event);
    }
    for (const event of completions.values()) bindSession(event);
  } else {
    for (const [sessionId, receipt] of completions) {
      if (receipt.type !== 'eve-completed' || !Array.isArray(receipt.usage)) throw new Error('Eve archive lacks session usage');
      for (const unit of receipt.usage) requireTokens(unit);
      const units = receipt.usage.map(unit => ({ ...unit, sessionId }));
      sessions.set(sessionId, units);
      rows.push(...units);
    }
  }

  return {
    rows,
    actorReservations: [...actorReservations.values()],
    costKey: archived.length ? 'gatewayCostNanoUsd' : null,
    evidence: linked ? 'Eve model-step receipts'
      : archived.length ? 'Gateway transport receipts and Eve session receipts' : 'Eve session receipts',
    reservation: { sessionsReserved: reservations.length, liabilityMicrousd: liability, completedSessionReceipts: completions.size },
    forActor(actor) {
      const receipt = completions.get(actor.requestId);
      const usage = sessions.get(actor.requestId);
      if (!receipt || !usage?.length || !Array.isArray(actor.usage) || !usage.every(unit =>
        (unit.role === undefined || unit.role === actor.role) && (unit.taskId === undefined || unit.taskId === actor.taskId)) ||
        !isDeepStrictEqual(usage.map(tokenPair), actor.usage.map(tokenPair))) {
        throw new Error('Eve actor tokens or session identity do not match their receipt');
      }
      if (receipt.type === 'eve-completed' && (receipt.requestedModel !== plan.model || receipt.evidenceComplete !== true ||
          !isDeepStrictEqual(receipt.selectedModels, [plan.model]) || !isDeepStrictEqual(receipt.usage, actor.usage) ||
          !Array.isArray(receipt.completedModelRuns) || receipt.completedModelRuns.length !== usage.length ||
          new Set(receipt.completedModelRuns).size !== usage.length)) {
        throw new Error('Eve model steps do not match the completed actor');
      }
      if (linked && (!isDeepStrictEqual(receipt.actorTrace, actorIdentity(actor, actor.actorOrdinal)) || !usage.every(unit =>
        unit.turnId === receipt.turnId && unit.modelId === plan.model && receipt.completedModelRuns.includes(unit.modelRunId)))) {
        throw new Error('Eve model steps do not match their actor invocation');
      }
      if (receipt.type === 'eve-local-completed' && (receipt.model !== plan.model || receipt.taskId !== actor.taskId ||
          receipt.role !== actor.role || !isDeepStrictEqual(receipt.responseIds, usage.map(unit => unit.responseId)) ||
          !isDeepStrictEqual(receipt.responseIds, actor.usage.map(unit => unit.responseId)))) {
        throw new Error('Eve local response IDs do not match the completed actor');
      }
      return usage;
    },
  };
}

function retainedCases(plan, events, replay) {
  const starts = unique(events.filter(event => event.type === 'run-started'), caseKey, 'partial case start');
  const results = unique(events.filter(event => event.type === 'run-result'), event => event.runId, 'partial case result');
  const schedule = campaignCases(plan.tasks, plan.profiles);
  const mismatch = () => { throw new Error('The journal case identities do not match the verified partial replay'); };
  if (schedule.length !== replay.observations.length) mismatch();
  const runs = schedule.map(({ task, profile }, index) => {
    const slot = { taskId: task.id, profile };
    const key = caseKey(slot);
    const checked = replay.observations[index];
    if (caseKey(checked) !== key) mismatch();
    const start = starts.get(key);
    if (!start) {
      if (checked.status !== 'not_started' || checked.grade !== undefined) mismatch();
      return { ...slot, status: 'not_started' };
    }
    if (!identifier(start.runId)) mismatch();
    starts.delete(key);
    const result = results.get(start.runId);
    if (!result) {
      if (checked.status !== 'interrupted' || checked.grade !== undefined) mismatch();
      return { ...slot, runId: start.runId, status: 'interrupted' };
    }
    results.delete(start.runId);
    if (caseKey(result) !== key || !['scored', 'infrastructure_error'].includes(result.status) ||
        result.status !== checked.status || !isDeepStrictEqual(result.grade, checked.grade)) mismatch();
    return result;
  });
  if (starts.size || results.size || replay.partial.interrupted !== runs.filter(run => run.status === 'interrupted').length ||
      replay.partial.notStarted !== runs.filter(run => run.status === 'not_started').length) mismatch();
  return runs;
}

export async function auditUsage(directory, { allowPartial = false } = {}) {
  const [planBytes, resultBytes, eventBytes, replayBytes] = await Promise.all(
    ['plan.json', 'results.json', 'events.jsonl', 'replay.json'].map(name => readFile(join(directory, name)).catch(error => {
      if (name === 'results.json' && allowPartial && error.code === 'ENOENT') return null;
      throw error;
    })),
  );
  const { sha256, ...plan } = JSON.parse(planBytes);
  const partial = resultBytes === null;
  const results = partial ? null : JSON.parse(resultBytes);
  const replay = JSON.parse(replayBytes);
  const journalEnd = partial ? eventBytes.lastIndexOf(10) + 1 : eventBytes.length;
  const evidenceMatches = partial
    ? replay.resultsSha256 === undefined && replay.partial?.ignoredTrailingBytes === eventBytes.length - journalEnd
    : replay.partial === undefined && results.planSha256 === sha256 && replay.resultsSha256 === hash(resultBytes);
  if (!['openai', 'eve'].includes(plan.runtime) || sha256 !== hash(JSON.stringify(plan)) || sha256 !== replay.planSha256 ||
      !evidenceMatches || replay.eventsSha256 !== hash(eventBytes)) {
    throw new Error('Usage requires the exact plan, results, and journal from a verified factor replay');
  }
  if (partial && (plan.runTraceContract !== 'run-id-v1' || plan.actorTraceContract !== 'actor-assignment-v1' ||
      plan.usageTraceContract !== 'actor-invocation-v1' || !integer(plan.budgetMicrousd))) {
    throw new Error('Partial usage requires the current case, actor, and usage trace contracts');
  }
  const events = new TextDecoder('utf-8', { fatal: true }).decode(eventBytes.subarray(0, journalEnd))
    .trim().split('\n').filter(Boolean).map(JSON.parse);
  const runs = partial ? retainedCases(plan, events, replay) : results.runs;
  const unresolvedTasks = new Map();
  const knownRuns = runs.filter(run => {
    if (identifier(run.runId)) return true;
    if (partial && run.status === 'not_started') return false;
    if (plan.runTraceContract || run.status !== 'infrastructure_error') throw new Error('Case lacks its run ID');
    unresolvedTasks.set(run.taskId, (unresolvedTasks.get(run.taskId) ?? 0) + 1);
    return false;
  });
  const byRun = unique(knownRuns, run => run.runId, 'case run ID');
  const byCase = unique(runs, caseKey, 'result case');
  const observed = unique(replay.observations, caseKey, 'replay case');
  if (byCase.size !== observed.size) throw new Error('The result and replay case counts differ');
  const linked = linkedActors(events, byRun, plan.usageTraceContract);
  const ledger = plan.runtime === 'openai' ? openAiLedger(events, plan, results) : eveLedger(events, plan, results);
  const actors = new Map();
  const claimed = new Set(), caseRows = new Set(), orphanRuns = new Map(), unlinkedActors = [];
  for (const event of events.filter(event => event.state === 'completed')) {
    const run = byRun.get(event.runId);
    const { taskId, runId, ...completion } = event;
    if (!identifier(runId) || !Number.isSafeInteger(event.ordinal) ||
        (run ? taskId !== run.taskId : !unresolvedTasks.has(taskId))) throw new Error('Actor completion has no recorded task');
    if (Array.isArray(run?.trace) && !isDeepStrictEqual(run.trace.find(step => step.ordinal === event.ordinal), completion)) {
      throw new Error('Actor completion differs from the result trace');
    }
    const rows = ledger.forActor(event);
    for (const row of rows) {
      if (claimed.has(row)) throw new Error('A usage receipt belongs to more than one actor');
      claimed.add(row);
    }
    const actor = { role: event.role, ordinal: event.ordinal, usage: summarize(rows, ledger.costKey) };
    if (run) {
      for (const row of rows) caseRows.add(row);
      if (!actors.has(runId)) actors.set(runId, []);
      actors.get(runId).push(actor);
    } else {
      if (!orphanRuns.has(runId)) {
        const remaining = unresolvedTasks.get(taskId);
        if (remaining < 1) throw new Error('Too many unlinked actor runs for the task');
        unresolvedTasks.set(taskId, remaining - 1);
        orphanRuns.set(runId, taskId);
      }
      if (orphanRuns.get(runId) !== taskId) throw new Error('Unlinked actor run changed task');
      unlinkedActors.push({ taskId, runId, ...actor });
    }
  }

  const usageByRun = new Map();
  if (linked) {
    for (const reservation of ledger.actorReservations) {
      const actor = linked.get(actorKey(reservation.actorTrace));
      if (reservation.unverifiedModel && actor.terminal === 'completed') {
        throw new Error('An unverified model reply belongs to a completed actor');
      }
      if (reservation.overrun && actor.terminal === 'completed') {
        throw new Error('An OpenAI usage overrun belongs to a completed actor');
      }
      actor.reservations.push(reservation);
    }
    for (const row of ledger.rows) {
      if (!row.actorTrace) throw new Error('Usage receipt lacks its actor invocation');
      linked.get(actorKey(row.actorTrace)).rows.push(row);
      caseRows.add(row);
    }
    for (const actor of linked.values()) {
      const { runId } = actor.identity;
      if (!usageByRun.has(runId)) usageByRun.set(runId, []);
      usageByRun.get(runId).push(actor);
    }
  }

  const tasks = new Map(plan.tasks.map(task => [task.id, task]));
  const cases = runs.map(run => {
    const checked = observed.get(caseKey(run));
    if (!checked) throw new Error('Case missing from the replay');
    casePass(run, { allowPending: partial });
    const failure = { failureReason: 'invalid_route' };
    const expected = isLegacyInvalidRoute(plan.version, run)
      ? { status: 'scored', ...failure, grade: gradeOutcome(tasks.get(run.taskId), failure) } : run;
    if (checked.status !== expected.status || checked.failureReason !== expected.failureReason ||
        !isDeepStrictEqual(checked.grade, expected.grade)) throw new Error(`Case outcome does not match the replay for ${run.taskId}`);
    const passed = casePass(checked, { allowPending: partial });
    const completed = actors.get(run.runId) ?? [];
    if (Array.isArray(run.trace) && run.trace.filter(step => step.state === 'completed').length !== completed.length) {
      throw new Error('Archived result has an unrecorded actor completion');
    }
    const invocationUsage = (usageByRun.get(run.runId) ?? []).map(({ identity, terminal, rows, reservations }) => ({
      role: identity.role, actorOrdinal: identity.actorOrdinal, ...(identity.stage === undefined ? {} : { stage: identity.stage }),
      state: terminal ?? 'interrupted', usage: summarize(rows, ledger.costKey),
      reservedMicrousd: reservations.reduce((total, item) => total + item.amount, 0),
      reservedWithoutUsageMicrousd: reservations.filter(item => !item.charged).reduce((total, item) => total + item.amount, 0),
    }));
    return { taskId: run.taskId, runId: run.runId ?? null, profile: run.profile, replayStatus: checked.status,
      ...(passed === undefined ? {} : { passed }), completedActors: completed,
      ...(linked ? { invocationUsage } : {}) };
  });
  const unmatched = ledger.rows.filter(row => !caseRows.has(row));
  const withoutActor = ledger.rows.filter(row => !claimed.has(row));
  return {
    schema: partial ? 'architecture-partial-usage-audit-v1' : 'architecture-usage-audit-v1',
    planSha256: sha256, model: plan.model, runtime: plan.runtime, ...(partial ? { partial: replay.partial } : {}),
    evidence: ledger.evidence, reservation: ledger.reservation, replaySha256: hash(replayBytes),
    ...(ledger.unverifiedModelReplies?.length ? { unverifiedModelReplies: ledger.unverifiedModelReplies } : {}),
    transportUsage: summarize(ledger.rows, ledger.costKey), attributedUsage: summarize([...caseRows], ledger.costKey),
    unattributedUsage: summarize(unmatched, ledger.costKey), usageWithoutCompletedActor: summarize(withoutActor, ledger.costKey),
    reusedGatewayReceipts: ledger.rows.filter(row => row.reused === true).length,
    completedActors: [...actors.values()].reduce((total, list) => total + list.length, unlinkedActors.length),
    unlinkedActors, cases,
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const allowPartial = args[0] === '--partial';
  if (allowPartial) args.shift();
  const [directory, ...extra] = args;
  if (!directory || extra.length) throw new Error('Pass one verified factor archive directory');
  console.log(JSON.stringify(await auditUsage(directory, { allowPartial }), null, 2));
}
