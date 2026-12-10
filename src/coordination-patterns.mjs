import { registry } from './graph-catalog.mjs';
import { validateSpec } from './graph-contract.mjs';

const scopes = ['public', 'left', 'right'];
const make = (id, kind, action, attrs = {}) => ({ id, kind, action, role: id, scopes,
  tools: [], skills: [], prompt: 'general', ...attrs });
const agent = (id, action = 'solve', attrs) => make(id, 'agent', action, attrs);
const local = (id, action, attrs) => make(id, 'verifier', action, attrs);
const human = (id, attrs) => make(id, 'human', 'approve', attrs);
const tool = (id, action) => make(id, 'tool', action, { tools: [action] });
const end = make('answer', 'artifact', 'answer');
const edge = (from, to, attrs = {}) => ({ from, to, ...attrs });
const edges = (parents, to, attrs) => parents.map(from => edge(from, to, attrs));
const chain = (steps, attrs) => steps.slice(1).map((id, i) => edge(steps[i], id, attrs));
const graph = (id, family, nodes, links) => validateSpec({ version: 'ArchitectureSpec/v1', id, family, nodes: [...nodes, end],
  edges: links, final: 'answer', limits: { nodes: 48, messages: 200, depth: 20, time: 60000, concurrent: 6, calls: 18 } });

const event = (trace, type, node) => trace.events.find(item => item.type === type && (!node || item.node === node));
const all = (trace, type) => trace.events.filter(item => item.type === type);
const request = (trace, node) => event(trace, 'start', node)?.request;
const score = trace => trace.result.grade.success;
const reference = (id, title, family, witness, settings) => ({ id, title, family, graph: registry[id], witness, ...settings });
const form = (id, title, family, nodes, links, witness, settings) => ({ id, title, family,
  graph: graph(id, family, nodes, links), witness, ...settings });

export const coordinationPatterns = [
  reference('chain', 'Sequential ownership handoff', 'delegation', t => all(t, 'control').filter(e => e.operation === 'handoff').length === 2),
  reference('council', 'Specialist council with central synthesis', 'aggregation', t => request(t, 'synthesis')?.messages.length === 3),
  reference('tree', 'Nested agents as tools', 'delegation', t => all(t, 'control').map(e => e.operation).join() === 'invoke,invoke,return,return'),
  reference('hybrid', 'Hybrid committee with a weighted independent vote', 'aggregation', t =>
    request(t, 'vote')?.messages.map(m => m.weight).sort().join() === '1,2'),
  reference('partial-join', 'Dependency DAG with a required subset join', 'scheduling', t =>
    event(t, 'start', 'D')?.t < event(t, 'finish', 'C')?.t && event(t, 'start', 'answer')?.t >= event(t, 'finish', 'E')?.t),
  reference('quorum', 'Quorum with late cancellation', 'scheduling', t =>
    !!event(t, 'cancelled', 'c') && !!event(t, 'late', 'c') && request(t, 'vote')?.messages.length === 2, { fixture: 'quorum-late' }),
  reference('debate', 'Debate with rebuttal and arbitration', 'review', t =>
    request(t, 'rebuttal')?.messages.every(m => m.channel === 'broadcast') && request(t, 'arbitrate')?.messages.length === 3),
  reference('ring', 'Fixed-neighbor peer exchange', 'communication', t =>
    ['a2', 'b2', 'c2'].every(id => request(t, id)?.messages.filter(m => m.channel === 'team').length === 1)),
  reference('mesh', 'All-to-all peer exchange', 'communication', t =>
    ['a2', 'b2', 'c2'].every(id => request(t, id)?.messages.filter(m => m.channel === 'team').length === 2)),
  reference('independent', 'Independent ensemble with majority vote', 'aggregation', t =>
    ['a', 'b', 'c'].every(id => request(t, id)?.messages.length === 0) && request(t, 'vote')?.messages.length === 3),
  reference('whiteboard', 'Versioned blackboard with concurrent contributors', 'shared-state', t =>
    all(t, 'board').some(e => e.conflict) && request(t, 'synthesis')?.board.length > 1),
  reference('dynamic', 'Revision activated after the first result', 'adaptation', t =>
    event(t, 'decision')?.operation === 'activate-bundle' && Boolean(event(t, 'start', 'carry')) !== Boolean(event(t, 'start', 'revision'))),
  reference('route', 'Upfront task routing', 'adaptation', t =>
    event(t, 'decision')?.operation === 'select-template' && Boolean(event(t, 'start', 'solo')) !== Boolean(event(t, 'start', 'group'))),
  reference('team-lifecycle', 'Team formation followed by active retirement', 'adaptation', t =>
    all(t, 'decision').map(e => e.operation).join() === 'activate-bundle,retire-bundle'),
  reference('shared-queue', 'First-claim shared queue', 'allocation', t =>
    event(t, 'decision')?.operation === 'claim-task' && all(t, 'cancelled').some(e => e.reason === 'assignment-claimed')),
  reference('human-escalation', 'Human escalation on evaluator disagreement', 'governance', t =>
    event(t, 'human', 'review')?.mode === 'escalate' && event(t, 'human', 'review')?.simulated, { fixture: 'disagreement' }),
  reference('critique-loop', 'External critic with bounded refinement', 'review', t =>
    all(t, 'round').filter(e => e.node === 'critic').length === 2),

  form('message-pipeline', 'Sequential message pipeline', 'scheduling', [agent('analyst'), agent('writer', 'synthesize')],
    chain(['analyst', 'writer', 'answer']), t => request(t, 'writer')?.messages.length === 1 && all(t, 'control').length === 0),
  form('tool-gate-pipeline', 'Tool-mediated pipeline', 'governance', [agent('draft'), tool('format', 'check-format'), agent('publish', 'review')],
    chain(['draft', 'format', 'publish', 'answer']), t => request(t, 'publish')?.messages[0]?.from === 'format'),
  form('dependency-diamond', 'Dependency diamond with a full barrier', 'scheduling',
    [agent('plan'), agent('left'), agent('right'), agent('join', 'synthesize')],
    [edge('plan', 'left'), edge('plan', 'right'), ...edges(['left', 'right'], 'join'), edge('join', 'answer')], t =>
      request(t, 'left')?.messages[0]?.from === 'plan' && request(t, 'right')?.messages[0]?.from === 'plan' && request(t, 'join')?.messages.length === 2),
  form('hierarchical-reduce', 'Hierarchical map and reduce', 'aggregation',
    [...['a', 'b', 'c', 'd'].map(id => agent(id)), ...['leadA', 'leadB', 'chief'].map(id => agent(id, 'synthesize'))],
    [...edges(['a', 'b'], 'leadA'), ...edges(['c', 'd'], 'leadB'), ...edges(['leadA', 'leadB'], 'chief'), edge('chief', 'answer')], t =>
      request(t, 'chief')?.messages.map(m => m.from).join() === 'leadA,leadB' && request(t, 'leadB')?.messages.length === 2),
  form('layered-jury', 'Committee of juries with local votes', 'aggregation',
    [...['a', 'b', 'c', 'd', 'e', 'f'].map(id => agent(id)), ...['juryA', 'juryB', 'jury'].map(id => local(id, 'majority'))],
    [...edges(['a', 'b', 'c'], 'juryA'), ...edges(['d', 'e', 'f'], 'juryB'), ...edges(['juryA', 'juryB'], 'jury'), edge('jury', 'answer')], t =>
      ['juryA', 'juryB'].every(id => request(t, id)?.messages.length === 3) && request(t, 'jury')?.messages.length === 2),
  form('first-success', 'First-success race', 'scheduling', [agent('fast'), agent('slow'), local('pick', 'first', { join: 'any', cancelLate: true })],
    [...edges(['fast', 'slow'], 'pick'), edge('pick', 'answer')], t =>
      !!event(t, 'cancelled', 'slow') && request(t, 'pick')?.messages[0]?.from === 'fast', { duration: { fast: 1, slow: 50 } }),
  form('settle-all', 'All-settled collection after a worker failure', 'resilience',
    [agent('a'), agent('b'), agent('collect', 'synthesize')], [...edges(['a', 'b'], 'collect', { condition: 'terminal' }), edge('collect', 'answer')], t =>
      !!event(t, 'failure', 'a') && request(t, 'collect')?.messages.length === 1 && score(t), { faults: { a: 1 } }),
  form('cold-failover', 'Cold standby on primary failure', 'resilience',
    [agent('primary'), agent('backup'), local('pick', 'first', { join: 'any' })],
    [edge('primary', 'backup', { condition: 'failure', control: 'handoff', data: 'none' }), ...edges(['primary', 'backup'], 'pick'), edge('pick', 'answer')],
    t => event(t, 'start', 'backup')?.t >= event(t, 'failure', 'primary')?.t && score(t), { faults: { primary: 1 } }),
  form('retry-before-fallback', 'Bounded retry before standby takeover', 'resilience',
    [agent('primary', 'solve', { retry: true }), agent('backup'), local('pick', 'first', { join: 'any' })],
    [edge('primary', 'backup', { condition: 'failure' }), ...edges(['primary', 'backup'], 'pick'), edge('pick', 'answer')],
    t => all(t, 'start').filter(e => e.node === 'primary').length === 2 && !!event(t, 'start', 'backup') && score(t), { faults: { primary: 2 } }),
  form('automatic-referee', 'Machine referee on disputed votes', 'review', [agent('a'), agent('b'), local('vote', 'majority'), agent('referee', 'review')],
    [...edges(['a', 'b'], 'vote'), edge('vote', 'referee', { condition: 'disagreement' }), edge('vote', 'answer'),
      edge('referee', 'answer', { condition: 'terminal' })], t =>
      event(t, 'finish', 'vote')?.result.disagreement && !!event(t, 'start', 'referee'), { incorrect: ['b'] }),
  form('blind-review', 'Blind independent review with later reconciliation', 'review', [agent('author'), agent('blind', 'review'), agent('merge', 'synthesize')],
    [edge('author', 'blind', { data: 'none' }), ...edges(['author', 'blind'], 'merge'), edge('merge', 'answer')], t =>
      request(t, 'blind')?.messages.length === 0 && request(t, 'merge')?.messages.length === 2),
  form('post-answer-audit', 'Nonblocking agent audit after answer delivery', 'governance', [agent('draft'), agent('audit', 'review')],
    [edge('draft', 'answer'), edge('draft', 'audit')], t => event(t, 'finish', 'audit')?.t > t.result.latency && score(t), { duration: { audit: 50 } }),
  form('dual-approval', 'Two-signature release gate', 'governance', [agent('draft'), agent('checker', 'review'), human('risk'), human('owner')],
    [edge('draft', 'checker'), edge('checker', 'risk'), edge('checker', 'owner'), ...edges(['risk', 'owner'], 'answer', { condition: 'approved' })], t =>
      all(t, 'human').filter(e => e.decision === 'approved' && e.simulated).length === 2 && score(t)),
  form('approved-effect', 'Human-authorized tool effect', 'governance',
    [agent('draft'), agent('review', 'review'), human('approve'), tool('reserve', 'reserve-itinerary')],
    [...chain(['draft', 'review', 'approve']), edge('approve', 'reserve', { condition: 'approved' }), edge('reserve', 'answer')], t =>
      event(t, 'operation', 'reserve')?.t > event(t, 'human', 'approve')?.t && t.result.operations.length === 1,
    { stratum: 'instruction' }),
  form('handoff-return', 'Specialist handoff returning to original owner', 'delegation',
    [agent('intake'), agent('specialist', 'consult'), agent('close', 'synthesize', { role: 'intake', history: 'private' })],
    [...chain(['intake', 'specialist', 'close'], { control: 'handoff' }), edge('close', 'answer')], t =>
      t.result.owner === 'intake' && request(t, 'close')?.history.length === 1 && all(t, 'control').length === 2),
  form('alternating-refinement', 'Alternating generator and critic rounds', 'review',
    [agent('draft', 'solve', { role: 'author' }), agent('critique', 'review', { role: 'critic' }),
      agent('revise', 'synthesize', { role: 'author', history: 'private' }), agent('check', 'review', { role: 'critic', history: 'private' })],
    chain(['draft', 'critique', 'revise', 'check', 'answer']), t =>
      request(t, 'revise')?.history.length === 1 && request(t, 'check')?.history.length === 1),
  form('race-then-verify', 'Racing proposals followed by an independent verification gate', 'resilience',
    [agent('fast'), agent('slow'), local('pick', 'first', { join: 'any', cancelLate: true }), agent('verifier', 'review')],
    [...edges(['fast', 'slow'], 'pick'), ...chain(['pick', 'verifier', 'answer'])], t =>
      !!event(t, 'cancelled', 'slow') && request(t, 'verifier')?.messages[0]?.from === 'pick', { duration: { fast: 1, slow: 50 } }),
  form('repair-after-rejection', 'Replan after an infeasible action', 'resilience',
    [agent('draft'), tool('check', 'reserve-itinerary'), agent('repair', 'review'), tool('effect', 'reserve-itinerary'),
      local('pick', 'first', { join: 'any' })],
    [edge('draft', 'check'), edge('check', 'repair', { condition: 'failure' }), ...chain(['repair', 'effect', 'pick', 'answer']),
      edge('check', 'pick')], t =>
      event(t, 'failure', 'check')?.reason === 'reservation-infeasible' && !!event(t, 'operation', 'effect') && score(t),
    { stratum: 'instruction', incorrect: ['draft'] }),
  form('team-memory', 'Team memory across waves without direct payloads', 'shared-state',
    [agent('producer'), agent('consumer', 'review', { history: 'team' })],
    [edge('producer', 'consumer', { data: 'none' }), edge('consumer', 'answer')], t =>
      request(t, 'consumer')?.messages.length === 0 && request(t, 'consumer')?.history.length === 1),
  form('scoped-broker', 'Brokered public summary across scope boundaries', 'communication',
    [agent('private', 'solve', { scopes: ['public', 'left'] }), agent('broker', 'review', { scopes: ['public'] })],
    [edge('private', 'broker', { data: 'summary' }), edge('broker', 'answer')], t => {
      const read = request(t, 'broker');
      return read && Object.keys(read.facts).join() === 'public' && read.messages.length === 1 &&
        !read.messages[0].value.proposal.includes('PRIVATE-MARKER') && event(t, 'finish', 'private')?.result.proposal.includes('PRIVATE-MARKER');
    }, { marker: 'private' }),
  form('retain-draft', 'Retain the prior result if a revision fails', 'resilience', [agent('draft'), agent('revision', 'review')],
    [edge('draft', 'revision'), edge('draft', 'answer'), edge('revision', 'answer', { condition: 'terminal' })], t =>
      !!event(t, 'failure', 'revision') && request(t, 'answer')?.messages.map(m => m.from).join() === 'draft' && score(t),
    { faults: { revision: 1 } }),
];

export const coveredAliases = Object.freeze({ 'whiteboard-summary': 'whiteboard', 'board-race': 'whiteboard',
  'rule-route': 'route', 'decisions-route': 'route', 'offer-assignment': 'contract-net' });
