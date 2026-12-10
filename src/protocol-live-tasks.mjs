import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { agreeByzantine, fixtureMembers } from './byzantine-agreement.mjs';
import { DurableWorkflow, signWorkflowCommand } from './durable-coordination.mjs';
import { exhaustiveOptimum, scoreAssignment, solveDpop } from './distributed-optimization.mjs';
import { seal } from './graph-contract.mjs';
import { coordinationProtocols, executeProtocol } from './coordination-protocols.mjs';

const ids = ['a', 'b', 'c'];
const edges = [['a', 'b'], ['a', 'c'], ['b', 'c']];
const workflowActors = ['requester', 'risk', 'operations'];
const consensusActors = ['replica-a', 'replica-b', 'replica-c', 'replica-d'];

export function bridgeTasks() {
  return ['constraints', 'consensus', 'workflow'].flatMap(family => Array.from({ length: 8 }, (_, index) => {
    const identity = { id: `${family}-study-${index + 1}`, family, index };
    if (family === 'constraints') {
      const instance = { agents: ids.map((id, i) => ({ id, utility: [i - index % 4, 3 + (index + i * 3) % 7] })),
        constraints: edges.map(([a, b], i) => ({ a, b, utility: [[0, 1 + (index + i) % 2],
          [2 + (index * 2 + i) % 3, (index + i) % 3 === 0 ? null : -6 + i]] })) };
      const facts = `Each site a, b, and c chooses tier 0 or 1. Maximize the sum of all site utilities and all named coordination utilities. An X disallows the joint assignment. The sites are ` +
        instance.agents.map(agent => `site ${agent.id} earns ${agent.utility[0]} on tier 0 and ${agent.utility[1]} on tier 1`).join('; ') +
        '. The following pair utilities correspond to tiers (0,0), (0,1), (1,0), and (1,1) of the stated sites, in that order. ' +
        instance.constraints.map(factor => `${factor.a} then ${factor.b} has ${factor.utility.flat().map(n => n ?? 'X').join(', ')}`).join('; ') + '.';
      return seal({ ...identity, instance, facts, expected: exhaustiveOptimum(instance).utility });
    }
    if (family === 'consensus') {
      const original = 500 + index * 13;
      const scan = original + (index % 2 ? 0 : index % 3 + 1);
      const evidence = `Original independently signed catalog reports ${original} crates. A corroborated count says ${scan} crates. The rule is release only if the two counts match exactly, otherwise hold.`;
      return seal({ ...identity, facts: evidence, adversary: ['equivocate', 'forge', 'late', 'repeat-signer'][index % 4], expected: original === scan ? 'release' : 'hold' });
    }
    const risk = { auditRecorded: index % 4 !== 0, incidentOpen: index % 4 === 1 };
    const operations = { availableStaff: 4 + index, minimumStaff: index % 4 === 2 ? 7 + index : 4 + index };
    const riskRule = `The risk role approves only when an audit is recorded and no incident is open. The record says audit recorded: ${risk.auditRecorded}, incident open: ${risk.incidentOpen}.`;
    const opsRule = `Operations approves only if available staff meet or exceed the minimum. The record says available staff: ${operations.availableStaff}, minimum staff: ${operations.minimumStaff}.`;
    return seal({ ...identity, riskRule, opsRule, expected: risk.auditRecorded && !risk.incidentOpen && operations.availableStaff >= operations.minimumStaff });
  }));
}

const witnessed = (trace, event) => trace.events.some(row => row.type === event);
const labels = {
  'topic-pubsub': ['A facts event goes to the analyst and to any other active facts subscriber. Report delivery to reviewer.',
    'Reviewer is an active facts subscriber.', 'Reviewer paused the facts subscription.', 'offline subscriber',
    trace => trace.result.recipients.includes('reviewer') ? 'deliver-reviewer' : 'skip-reviewer'],
  'durable-mailbox': ['The mailbox applies each job id once. Report whether a delivery is suppressed.',
    'Message ids delivered were 1, 2.', 'Message ids delivered were 1, 1, 2.', 'duplicate delivery', trace => witnessed(trace, 'suppress-retry') ? 'suppressed' : 'all-unique'],
  'tuple-space': ['The worker takes the quote tuple, removing it. Report whether any taker sees no quote.',
    'Only one worker asks to take the quote.', 'Two workers ask to take the same quote.', 'competing takers', trace => trace.result.seen.includes(null) ? 'empty-take' : 'all-served'],
  'bounded-gossip': ['The update can advance one of the three links per round. Traffic goes a to b to c to d. There are exactly three rounds. Report whether d knows it.',
    'All links deliver.', 'The b-to-c link loses its packet in round 2, then recovers.', 'link loss in round 2', trace => trace.result.reached.includes('d') ? 'full-reach' : 'partial-reach'],
  'token-ring-exclusion': ['The token passes a to b to c. Report whether c enters the critical section.',
    'Transfers succeed.', 'The transfer from b to c is lost.', 'lost token transfer to c', trace => trace.result.holders.includes('c') ? 'c-entered' : 'c-blocked'],
  'term-fenced-election': ['Report whether all three voters chose the same candidate for the current term. A stale command does not count as a vote.',
    'Voters a, b and c select b.', 'Voters a and b select b. Voter c selects a.', 'split vote', trace => new Set(trace.events.filter(row => row.type === 'vote-in-term').map(row => row.candidate)).size === 1 ? 'unanimous' : 'split'],
  'replicated-commit': ['A three-replica log requires at least two acknowledgements including the leader. Report the commit status.',
    'Both followers acknowledged.', 'Neither follower acknowledged. The leader acknowledged.', 'missing follower acknowledgements', trace => trace.result.committed ? 'committed' : 'uncommitted'],
  'two-phase-commit': ['Apply the transaction only if both participants prepare. Otherwise release tentative work. Report the outcome.',
    'Inventory and finance prepare.', 'Inventory prepares. Finance votes to abort.', 'abort vote from finance', trace => trace.result.commit ? 'commit' : 'abort'],
  'compensating-saga': ['Inventory, booking and payment are sequential effects. When payment fails, undo prior effects in reverse order. Report whether effects are retained.',
    'All three effects succeed.', 'Inventory and booking succeed. Payment fails.', 'payment failure', trace => trace.result.undone.length ? 'compensated' : 'retained'],
  'expiring-task-lease': ['A result can come only from the current holder and epoch before expiry. Report who submits the accepted result.',
    'Worker a submits during its original lease.', 'The original lease expires. Worker b gets the new lease and submits. Worker a submits using the old lease.', 'expired lease reassignment', trace => trace.result.accepted[0] === 'a' ? 'accepted-a' : 'accepted-b'],
  'supervisor-circuit-breaker': ['Two consecutive worker failures open the circuit for one tick before a recovery probe. Report whether a dispatch was skipped.',
    'Worker succeeds every tick.', 'The first two ticks fail, and the worker succeeds when next probed.', 'two consecutive failures', trace => trace.result.skipped ? 'skipped' : 'never-skipped'],
  'checkpoint-standby': ['After a checkpoint, the standby handles the remaining work if the active worker fails. Report who applies the suffix.',
    'The active worker stays healthy.', 'The active worker crashes after the checkpoint.', 'crash after checkpoint', trace => trace.result.owner === 'active' ? 'executed-active' : 'executed-standby'],
  'crdt-replicas': ['Peers merge per-replica counter maxima. Report whether a received more than one update. Count repeated messages as arrivals.',
    'Replica a receives only b’s update.', 'Replica a receives b’s update, then its prior update, then a repeat of b’s update.', 'reordered or repeated updates', trace => trace.events.filter(row => row.type === 'merge-counter' && row.by === 'a').length > 1 ? 'multiple-arrivals' : 'single-arrival'],
  'coalition-formation': ['Eligible two-agent coalitions have values ab=7, ac=5 and bc=4. Select the highest eligible value. Report the pair.',
    'All three agents are available.', 'Agent a is unavailable. Agents b and c are available.', 'agent a unavailable', trace => trace.result.members.join('')],
  'bilateral-negotiation': ['The buyer and seller negotiate in integer increments. An agreement is possible only if the buyer maximum is at least the seller minimum. Report whether they agree.',
    'The buyer can pay up to 8. The seller requires at least 7.', 'The buyer can pay up to 6. The seller requires at least 7.', 'no overlapping price range', trace => trace.result.agreement === null ? 'no-deal' : 'deal'],
  'contract-net': ['Bid a is cheaper than bid b. Offer to the cheapest bidder, then to the next if that bidder declines. Report the owner.',
    'Bidder a accepts an award.', 'Bidder a declines waitlisted work. Bidder b accepts.', 'first award declined', trace => `winner-${trace.result.owner}`],
  'double-auction': ['Highest bid is 8. Clear a trade only against an ask of at most 8. Report if a trade clears.',
    'Asks of 6 and 9 are active.', 'Ask of 6 was withdrawn. The remaining ask is 9.', 'affordable ask withdrawn', trace => trace.result.paired.length ? 'trade' : 'no-trade'],
  'stigmergic-routing': ['Workers follow the strongest available trail and reinforce it. The left trail is stronger initially. Report which trail is followed.',
    'Both trails are open.', 'The left path is closed, right remains open.', 'left path closed', trace => trace.result.moves[0]],
  'federated-statistics': ['Each reachable shard sends its count and sum. Report whether the aggregate uses both shards.',
    'Left and right shards respond.', 'Left responds. Right times out.', 'right shard unavailable', trace => trace.result.count === 6 ? 'both-shards' : 'left-only'],
  'event-projection': ['A projector applies each offset at most once. Report whether it discards a delivered offset.',
    'Offsets arrive as 1, 2, 3.', 'Offsets arrive as 1, 2, 2, 3.', 'duplicate offset', trace => witnessed(trace, 'discard-applied-offset') ? 'discarded-duplicate' : 'all-applied'],
  'work-stealing': ['Worker b steals the tail of worker a’s queue only if b’s own queue is empty. Report if b steals.',
    'Worker a has jobs. Worker b has no job.', 'Worker a has jobs. Worker b already has its own job.', 'worker b already has work', trace => witnessed(trace, 'steal-tail') ? 'stole' : 'used-local-queue'],
};

function catalogOutcome(pattern, perturbation) {
  const definition = coordinationProtocols.find(row => row.id === pattern);
  const trace = executeProtocol(definition, perturbation);
  if (!definition.witness(trace, perturbation)) throw new Error('Protocol witness failed');
  return { trace, observed: labels[pattern][4](trace) };
}

export function catalogBridgeTasks() {
  if (Object.keys(labels).length !== coordinationProtocols.length) throw new Error('Missing protocol live fixture');
  return coordinationProtocols.flatMap(({ id: pattern }) => {
    const [rule, nominal, perturbation, condition] = labels[pattern];
    const options = [false, true].map(flag => catalogOutcome(pattern, flag).observed);
    if (new Set(options).size !== 2) throw new Error('Protocol outcomes must distinguish the two fixtures');
    return [false, true].map((flag, index) => seal({ id: `${pattern}-model-${index + 1}`, family: 'catalog', pattern,
      facts: `${rule} Case facts: ${index ? perturbation : nominal}`, condition, options, expected: options[index] }));
  });
}

export function bridgePrompts(task, arm) {
  if (task.family === 'catalog') return [['solver', `${task.facts} ${arm === 'direct' ?
    `Return one token in proposal naming the resulting state, either ${task.options.join(' or ')}.` :
    `Classify the reported condition, ${task.condition}. Return one token in proposal, fault-present if this condition is observed, or nominal if it is absent.`}`]];
  if (task.family === 'constraints') return [['solver', `${task.facts} ${arm === 'direct' ?
    'Return exactly three tokens in proposal, a:0 or a:1, b:0 or b:1, and c:0 or c:1, to represent the chosen assignment.' :
    'Extract the utility data without solving. Return six tokens in proposal, three unary rows as a:u0,u1 b:u0,u1 c:u0,u1 and three pair rows as ab:u00,u01,u10,u11 ac:u00,u01,u10,u11 bc:u00,u01,u10,u11. Use X for a disallowed cell. No spaces in any token.'}`]];
  if (task.family === 'consensus') {
    const prompt = `${task.facts} Return one token in proposal, release or hold.`;
    return (arm === 'direct' ? ['solver'] : consensusActors.slice(0, 3)).map(actor => [actor, prompt]);
  }
  return arm === 'direct' ? [['solver', `${task.riskRule} ${task.opsRule} The action requires both approvals. Return one proposal token, approve or reject.`]] :
    [['risk', `${task.riskRule} You are the risk reviewer. Return one proposal token, approve or reject.`],
      ['operations', `${task.opsRule} You are the operations reviewer. Return one proposal token, approve or reject.`]];
}

function binaryRows(rows, template) {
  const keys = new Map(template);
  const parsed = new Map();
  for (const token of rows) {
    const match = /^([a-c]{1,2}):(-?[0-9]+|X)(,(-?[0-9]+|X))*$/.exec(token);
    if (!match || !keys.has(match[1]) || parsed.has(match[1])) throw new Error('Invalid factor row');
    const values = token.split(':')[1].split(',').map(value => value === 'X' ? null : Number(value));
    if (values.length !== keys.get(match[1]) || values.some(value => value !== null && (!Number.isInteger(value) || Math.abs(value) > 10000))) throw new Error('Invalid table width or utility');
    parsed.set(match[1], values);
  }
  if (parsed.size !== keys.size) throw new Error('Missing factor row');
  return parsed;
}

function assignment(proposal) {
  if (proposal.length !== 3 || !proposal.every(token => /^[a-c]:[01]$/.test(token))) throw new Error('Invalid assignment');
  return Object.fromEntries(proposal.map(token => [token[0], Number(token[2])]));
}

function extract(proposal) {
  const rows = binaryRows(proposal, [...ids.map(id => [id, 2]), ...edges.map(pair => [pair.join(''), 4])]);
  return { agents: ids.map(id => ({ id, utility: rows.get(id) })), constraints: edges.map(([a, b]) => {
    const flat = rows.get(a + b);
    return { a, b, utility: [flat.slice(0, 2), flat.slice(2)] };
  }) };
}

function choose(proposal, options) {
  return proposal?.length === 1 && options.includes(proposal[0]) ? proposal[0] : null;
}

async function workflowOutcome(task, proposals) {
  const members = fixtureMembers(workflowActors, 'test-only-live-bridge');
  const participants = workflowActors.map(actor => ({ actor, role: actor, publicKey: members.get(actor).publicKey
    .export({ format: 'der', type: 'spki' }).toString('base64url') }));
  const directory = await mkdtemp(join(tmpdir(), 'protocol-model-workflow-'));
  let actorStore;
  let tick = 1;
  const reopen = () => {
    actorStore?.close();
    actorStore = new DurableWorkflow(join(directory, 'workflow.sqlite'), { clock: () => tick++ });
  };
  function apply(actor, base, action) {
    const command = signWorkflowCommand({ workflow: task.id, actor, nonce: `${actor}-command`, base, action }, members.get(actor).privateKey);
    actorStore.apply(command);
  }
  try {
    reopen();
    actorStore.create({ workflow: task.id, deadline: 40, effect: 'allocate-fixture', participants });
    apply('requester', 0, 'submit');
    for (const [actor, decision] of Object.entries(proposals)) {
      reopen();
      const snapshot = actorStore.snapshot(task.id);
      if (snapshot.state.status === 'pending') apply(actor, snapshot.state.version, decision);
    }
    reopen();
    const snapshot = actorStore.snapshot(task.id);
    const lease = actorStore.claimEffect(task.id, 'lab-worker', 8);
    if (lease) { actorStore.deliverEffect(lease); actorStore.acknowledgeEffect(lease); }
    return { snapshot, effects: actorStore.effects(task.id) };
  } finally { actorStore?.close(); await rm(directory, { force: true, recursive: true }); }
}

export async function bridgeResult(task, arm, replies) {
  if (!['direct', 'protocol'].includes(arm) || replies.map(row => row.actor).join() !== bridgePrompts(task, arm).map(([actor]) => actor).join()) {
    return { status: 'invalid-model-output', correct: false };
  }
  const answer = replies.find(row => row.actor === 'solver')?.proposal;
  if (task.family === 'catalog') {
    if (arm === 'direct') {
      const observed = choose(answer, task.options);
      return { status: observed ? 'completed' : 'invalid-model-output', observed, correct: observed === task.expected };
    }
    const condition = choose(answer, ['fault-present', 'nominal']);
    if (!condition) return { status: 'invalid-model-output', correct: false };
    const { trace, observed } = catalogOutcome(task.pattern, condition === 'fault-present');
    return { status: 'completed', condition, observed, correct: observed === task.expected, trace };
  }
  if (task.family === 'constraints') {
    if (!answer) return { status: 'invalid-model-output', correct: false };
    try {
      const interpreted = arm === 'direct' ? null : extract(answer);
      const trace = interpreted ? solveDpop(interpreted) : null;
      const selected = interpreted ? trace.result.assignment : assignment(answer);
      const utility = selected ? scoreAssignment(task.instance, selected) : null;
      return { status: utility === null ? 'infeasible' : 'completed', correct: utility === task.expected, utility,
        regret: utility === null ? null : task.expected - utility, ...(trace ? { interpreted, trace } : {}) };
    } catch { return { status: 'invalid-model-output', correct: false }; }
  }
  if (task.family === 'consensus') {
    const options = ['release', 'hold'];
    if (arm === 'direct') {
      const decision = choose(answer, options);
      return { status: decision ? 'completed' : 'invalid-model-output', decision, correct: decision === task.expected };
    }
    const proposals = Object.fromEntries(replies.map(row => [row.actor, choose(row.proposal, options) ?? 'abstain']));
    const members = fixtureMembers(consensusActors, 'test-only-live-agreement');
    const trace = agreeByzantine({ members, proposals, faults: ['replica-d'], faultBound: 1, epoch: task.id, adversary: task.adversary });
    const decision = trace.decisions[0].value;
    return { status: options.includes(decision) && trace.consistent ? 'completed' : 'invalid-model-output', decision,
      correct: trace.consistent && decision === task.expected, abstentions: Object.values(proposals).filter(value => value === 'abstain').length, trace };
  }
  const options = ['approve', 'reject'];
  if (arm === 'direct') {
    const decision = choose(answer, options);
    return { status: decision ? 'completed' : 'invalid-model-output', decision, correct: !!decision && (decision === 'approve') === task.expected };
  }
  const dispositions = Object.fromEntries(replies.map(row => [row.actor, choose(row.proposal, options)]));
  if (Object.values(dispositions).includes(null)) return { status: 'invalid-model-output', correct: false };
  const flow = await workflowOutcome(task, dispositions);
  const admitted = flow.effects.delivered.length === 1;
  return { status: 'completed', admitted, correct: admitted === task.expected, flow };
}
