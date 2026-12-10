import { digest, seal, validateSpec } from './graph-contract.mjs';
import { strata, taskTools } from './graph-corpus.mjs';

const scopes = ['public', 'left', 'right'];
const edge = (from, to, fields = {}) => ({ from, to, ...fields });
const node = (id, kind, action, fields = {}) => ({ id, kind, action, role: id, scopes, tools: [], skills: [], prompt: 'general', ...fields });
const agent = (id, action = 'solve', fields = {}) => node(id, 'agent', action, fields);
const tool = (id, action, fields = {}) => node(id, 'tool', action, { tools: [action], ...fields });
const verifier = (id, action, fields = {}) => node(id, 'verifier', action, fields);
const decision = (id, action, choices) => node(id, 'decision', action, { choices });
const person = (id, action) => node(id, 'human', action);
const answer = node('answer', 'artifact', 'answer');
const limits = { nodes: 48, messages: 128, depth: 20, time: 60000, concurrent: 4, calls: 8 };
const spec = (id, family, nodes, edges, fields = {}) =>
  validateSpec({ version: 'ArchitectureSpec/v1', id, family, nodes: [...nodes, answer], edges, final: 'answer', limits, ...fields });
const chain = (ids, fields = {}) => ids.slice(1).map((id, i) => edge(ids[i], id, fields));
const fan = (ids, to, fields = {}) => ids.map(id => edge(id, to, fields));
const media = { data: 'summary' };
const left = { scopes: ['public', 'left'], tools: ['facts'], skills: ['schedule'] };
const right = { scopes: ['public', 'right'], tools: ['facts'], skills: ['optimizer', 'labels'] };
const team = { tools: taskTools };

function council(id, board = 'none', data = 'summary') {
  const workers = [agent('left', 'solve', { ...left, board }), agent('right', 'solve', { ...right, board }),
    agent('general', 'solve', { scopes: ['public'] })];
  return spec(id, 'centralized', [...workers, agent('synthesis', 'synthesize', { ...team, board: board === 'none' ? 'none' : 'read' })],
    [...fan(workers.map(n => n.id), 'synthesis', { data, channel: board === 'none' ? 'direct' : 'board' }), edge('synthesis', 'answer')]);
}

function mesh(id, pairs) {
  const first = ['a', 'b', 'c'];
  const rounds = first.map(name => name + '2');
  return spec(id, 'decentralized', [...first.map(name => agent(name, 'solve', { scopes: ['public', name === 'a' ? 'left' : 'right'] })),
    ...rounds.map((name, i) => agent(name, 'review', { ...team, role: first[i], history: 'private' })), verifier('vote', 'majority')],
  [...first.map((name, i) => edge(name, rounds[i], { data: 'history' })),
    ...pairs.map(([from, to]) => edge(from, to + '2', { data: 'summary', channel: 'team' })),
    ...fan(rounds, 'vote'), edge('vote', 'answer')]);
}

function allocation(id, action) {
  const early = action === 'queue-claim';
  return spec(id, 'delegation', [agent('A', 'solve', left), agent('B', 'solve', right), {
    ...decision('assign', action, ['left-work', 'right-work']),
    policy: 'rule', offerSources: { 'left-work': 'A', 'right-work': 'B' },
    join: early ? 'any' : 'all', cancelLate: early,
  }, agent('left-work', 'review', { ...team, role: 'A', gate: 'left-work', history: 'private' }),
  agent('right-work', 'review', { ...team, role: 'B', gate: 'right-work', history: 'private' })],
  [...fan(['A', 'B'], 'assign', { data: 'summary' }), ...['left-work', 'right-work'].map(worker =>
    edge('assign', worker, { data: 'none', control: 'handoff' })),
  ...fan(['left-work', 'right-work'], 'answer', { condition: 'terminal' })],
  { bundles: { 'left-work': ['left-work'], 'right-work': ['right-work'] } });
}

export const registry = Object.fromEntries([
  spec('direct', 'individual', [agent('one')], chain(['one', 'answer'])),
  spec('single-tools', 'individual', [tool('fetch', 'facts', { scopes: ['public'] }), agent('one', 'solve', team)],
    [edge('fetch', 'one', { data: 'evidence' }), edge('one', 'answer')]),
  spec('single-review', 'individual', [agent('first', 'solve', { ...team, role: 'one' }),
    agent('revision', 'review', { ...team, role: 'one', repeat: 2, history: 'private' })],
  [...chain(['first', 'revision', 'answer']), edge('revision', 'revision')]),
  spec('chain', 'chain', [agent('propose', 'solve', left), agent('critique', 'review', right), agent('finalize', 'synthesize', team)],
    [edge('propose', 'critique', { ...media, control: 'handoff' }), edge('propose', 'finalize', media),
      edge('critique', 'finalize', { ...media, control: 'handoff' }), edge('finalize', 'answer')]),
  spec('independent', 'independent', ['a', 'b', 'c'].map(name => agent(name, 'solve', team)).concat(verifier('vote', 'majority')),
    [...fan(['a', 'b', 'c'], 'vote'), edge('vote', 'answer')]),
  council('council'),
  council('whiteboard', 'write'),
  council('whiteboard-summary', 'none'),
  mesh('ring', [['a', 'b'], ['b', 'c'], ['c', 'a']]),
  mesh('mesh', [['a', 'b'], ['a', 'c'], ['b', 'a'], ['b', 'c'], ['c', 'a'], ['c', 'b']]),
  spec('hybrid', 'hybrid', [agent('a', 'solve', left), agent('b', 'solve', right), agent('review', 'review', { ...team, weight: 2 }),
    agent('outside', 'solve', team), verifier('vote', 'weighted')], [...fan(['a', 'b'], 'review', { channel: 'team' }),
    ...fan(['review', 'outside'], 'vote'), edge('vote', 'answer')]),
  spec('tree', 'hierarchy', [agent('parent', 'solve', team), agent('specialist', 'consult', right), agent('leaf', 'consult', left),
    agent('middle', 'review', { ...team, role: 'specialist' }), agent('finish', 'synthesize', { ...team, role: 'parent' })],
  [edge('parent', 'specialist', { ...media, control: 'invoke' }), edge('specialist', 'leaf', { ...media, control: 'invoke' }),
    edge('leaf', 'middle', { ...media, control: 'return' }), edge('middle', 'finish', { ...media, control: 'return' }),
    edge('finish', 'answer')]),
  spec('quorum', 'partial-dag', [agent('a', 'solve', team), agent('b', 'solve', team), agent('c', 'solve', team),
    verifier('vote', 'majority', { join: 'quorum', quorum: 2, cancelLate: true })],
  [...fan(['a', 'b', 'c'], 'vote'), edge('vote', 'answer')]),
  spec('critique-loop', 'feedback', [agent('draft', 'solve', team), agent('critic', 'review', { ...team, repeat: 3 })],
    [...chain(['draft', 'critic', 'answer']), edge('critic', 'critic')]),
  spec('debate', 'debate', [agent('a', 'solve', left), agent('b', 'solve', right), agent('rebuttal', 'review', team), agent('arbitrate', 'synthesize', team)],
    [...fan(['a', 'b'], 'rebuttal', { channel: 'broadcast' }), ...fan(['a', 'b', 'rebuttal'], 'arbitrate'), edge('arbitrate', 'answer')]),
  spec('route', 'router', [decision('choose', 'route', ['solo', 'group']), agent('solo', 'solve', { ...team, gate: 'solo' }),
    agent('a', 'solve', { ...left, gate: 'group' }), agent('b', 'solve', { ...right, gate: 'group' }),
    agent('group', 'synthesize', { ...team, gate: 'group' })],
  [...['solo', 'a', 'b', 'group'].map(name => edge('choose', name, { data: 'none' })),
    ...fan(['a', 'b'], 'group'), ...fan(['solo', 'group'], 'answer', { condition: 'terminal' })],
  { bundles: { solo: ['solo'], group: ['a', 'b', 'group'] } }),
  spec('dynamic', 'adaptive', [agent('initial', 'solve', team), decision('choose', 'patch', ['keep', 'review']),
    agent('revision', 'review', { ...team, gate: 'review' }),
    verifier('carry', 'first', { gate: 'keep' })],
  [edge('initial', 'choose'), ...['carry', 'revision'].flatMap(name => [edge('choose', name, { data: 'none' }), edge('initial', name)]),
    ...fan(['carry', 'revision'], 'answer', { condition: 'terminal' })],
  { bundles: { keep: ['carry'], review: ['revision'] } }),
  spec('team-lifecycle', 'adaptive', [
    { ...decision('form', 'patch', ['team']), policy: 'rule' },
    agent('A', 'solve', { ...team, gate: 'team' }), agent('C', 'review', { ...team, gate: 'team' }),
    { ...decision('retire', 'retire', ['team']), policy: 'rule' },
  ], [edge('form', 'A', { data: 'none' }), edge('form', 'C', { data: 'none' }),
    edge('A', 'retire'), edge('retire', 'answer', { data: 'none' }),
    edge('C', 'answer', { condition: 'terminal', data: 'none' }), edge('A', 'answer')],
  { bundles: { team: ['A', 'C'] } }),
  allocation('offer-assignment', 'offers'),
  allocation('shared-queue', 'queue-claim'),
  spec('human-review', 'hitl', [agent('draft', 'solve', team), person('approve', 'approve'), person('audit', 'review-async')],
    [edge('draft', 'approve'), edge('approve', 'answer', { condition: 'approved' }), edge('draft', 'audit')]),
  spec('human-escalation', 'hitl', [agent('a'), agent('b'), verifier('vote', 'majority'), person('review', 'escalate')],
    [...fan(['a', 'b'], 'vote'), edge('vote', 'review', { condition: 'disagreement' }),
      edge('vote', 'answer'), edge('review', 'answer', { condition: 'terminal' })].map(e =>
    e.from === 'vote' && e.to === 'answer' ? { ...e, condition: 'terminal' } : e)),
  spec('booking', 'tool-action', [agent('draft'), tool('reserve', 'reserve-itinerary'), tool('check', 'check-format')],
    [...chain(['draft', 'reserve', 'answer']), edge('draft', 'check')]),
  spec('partial-join', 'partial-dag', [agent('A'), agent('B'), agent('C'), agent('D', 'review', { join: 'subset', required: ['A', 'B'] }), agent('E')],
    [...fan(['A', 'B', 'C'], 'D'), edge('D', 'E'), ...fan(['C', 'E'], 'answer')]),
  spec('board-race', 'centralized', [agent('A', 'solve', { ...left, board: 'write' }), agent('B', 'solve', { ...right, board: 'write' }),
    agent('C', 'synthesize', { board: 'read' })], [...fan(['A', 'B'], 'C'), edge('C', 'answer')]),
  spec('bounded-failure', 'feedback', [agent('A', 'review', { repeat: 2 })], [edge('A', 'A'), edge('A', 'answer')]),
  spec('recover-tool', 'chain', [tool('read', 'facts', { retry: true }), agent('A', 'solve', team)],
    chain(['read', 'A', 'answer'])),
].map(graph => [graph.id, graph]));
registry['decisions-route'] = validateSpec({ ...registry.route, id: 'decisions-route',
  nodes: registry.route.nodes.map(n => n.kind === 'decision' ? { ...n, policy: 'decisions' } : n) });
registry['rule-route'] = validateSpec({ ...registry.route, id: 'rule-route',
  nodes: registry.route.nodes.map(n => n.kind === 'decision' ? { ...n, policy: 'rule' } : n) });

export const factors = {
  topology: ['direct', 'single-review', 'chain', 'route', 'independent', 'council', 'debate', 'tree', 'partial-join',
    'ring', 'mesh', 'whiteboard', 'critique-loop', 'hybrid', 'dynamic', 'quorum', 'human-review', 'human-escalation',
    'team-lifecycle', 'offer-assignment', 'shared-queue'],
  policy: ['fixed', 'rule', 'model'],
  difficulty: ['simple', 'hard'],
  roles: ['uniform', 'general', 'specialized'],
  tools: ['shared', 'role', 'overlap'],
  skills: ['none', 'shared', 'role'],
  concurrency: [1, 2, 4],
  visibility: ['full', 'partitioned', 'summary'],
  board: ['none', 'read-only', 'versioned'],
  stratum: strata,
};
const priorities = [['topology', 'policy', 'difficulty'], ['roles', 'tools', 'skills'], ['concurrency', 'visibility', 'board']];
const factorNames = Object.keys(factors);
const pairs = factorNames.flatMap((name, i) => factorNames.slice(i + 1).map(other => [name, other]));
const interactions = [...pairs, ...priorities];
const key = (dimensions, row) => dimensions.map(name => name + '=' + row[name]).join('|');

function invalidCombination(row) {
  const { topology, policy, board } = row;
  const supported = ['route', 'dynamic', 'team-lifecycle'].includes(topology) ? ['rule', 'model'] :
    ['offer-assignment', 'shared-queue'].includes(topology) ? ['rule'] : ['fixed'];
  if (!supported.includes(policy)) return 'selector mismatch';
  if (topology === 'direct' && board === 'versioned') return 'no writer-consumer path';
  return null;
}

export function instantiate(row) {
  for (const name of factorNames) if (!factors[name].includes(row[name])) throw new Error('Unregistered factor ' + name);
  const graph = registry[row.topology];
  if (invalidCombination(row)) throw new Error('Factor combination is structurally invalid');
  const workers = graph.nodes.filter(n => n.kind === 'agent');
  const mapped = graph.nodes.map(n => {
    if (n.kind === 'decision') return { ...n, policy: row.policy };
    if (n.kind !== 'agent') return n;
    const index = workers.indexOf(n);
    const allocated = (index % 2 ? right : left);
    const visible = row.visibility !== 'full' && workers.length > 1 && n.action === 'solve' ? allocated.scopes : scopes;
    return { ...n, scopes: visible, prompt: row.roles,
      role: graph.id === 'single-review' ? 'one' : n.role,
      tools: row.tools === 'shared' || n.action === 'synthesize' || index === workers.length - 1 ? taskTools :
        row.tools === 'overlap' || index % 2 === 0 ? ['facts'] : [],
      skills: row.skills === 'shared' ? ['schedule', 'optimizer', 'labels'] : row.skills === 'role' ? allocated.skills : [],
      board: row.board === 'read-only' ? 'read' : row.board === 'versioned' ? (n.action === 'solve' ? 'write' : 'read') : 'none' };
  });
  return validateSpec({ ...graph, id: 'spec-' + digest(row).slice(0, 20), nodes: mapped,
    edges: graph.edges.map(e => row.visibility === 'summary' && ['history', 'message'].includes(e.data) ? { ...e, data: 'summary' } : e),
    limits: { ...graph.limits, concurrent: row.concurrency } });
}

export function catalog() {
  const admitted = new Map(), invalid = new Map();
  let population = 0, rejected = 0;
  const counts = {};
  const groups = factorNames.map(name => factors[name]);
  function visit(values) {
    if (values.length < groups.length) {
      for (const value of groups[values.length]) visit([...values, value]);
      return;
    }
    population++;
    const row = Object.fromEntries(factorNames.map((name, i) => [name, values[i]]));
    const reason = invalidCombination(row);
    if (reason) {
      counts[reason] = (counts[reason] ?? 0) + 1;
      rejected++;
      for (const group of interactions) invalid.set(key(group, row), reason);
      return;
    }
    for (const group of interactions) {
      const k = key(group, row);
      if (!admitted.has(k)) admitted.set(k, row);
    }
  }
  visit([]);
  const uncovered = new Set(admitted.keys()), covering = [];
  const pool = [...new Set(admitted.values())].map(row => ({ row, keys: interactions.map(group => key(group, row)) }));
  while (uncovered.size) {
    let best, gain = 0;
    for (const item of pool) {
      const score = item.keys.filter(k => uncovered.has(k)).length;
      if (score > gain) { gain = score; best = item; }
    }
    covering.push(best.row);
    for (const k of best.keys) uncovered.delete(k);
  }
  const materialized = covering.map(row => {
    const graph = instantiate(row);
    return { id: graph.id, sha256: digest(graph), equivalence: structuralKey(graph) };
  });
  return seal({ version: 'FactorCatalog/v1', factors, interactions, population, admitted: population - rejected, rejected,
    counts, covering, materialized, structurallyCovered: [...admitted.keys()].sort(),
    invalidInteractions: [...invalid].filter(([k]) => !admitted.has(k)).map(([interaction, reason]) => ({ interaction, reason })),
    equivalences: { version: 'ArchitectureEquivalences/v1', ids: 'structural signature ignores local node names; equal signatures are equivalence candidates',
      episode: 'matching executed operation shape is recorded separately from matching authored specification' } });
}

export function structuralKey(specification) {
  const graph = validateSpec(specification);
  const colors = new Map(graph.nodes.map(({ id, role, required, offerSources, ...attrs }) => [id, digest({
    ...attrs, required: required.length, final: id === graph.final,
    sameRoleCount: graph.nodes.filter(n => n.role === role).length,
  })]));
  return digest({ limits: graph.limits, nodes: [...colors.values()].sort(), edges: graph.edges.map(({ from, to, ...attrs }) => {
    const target = graph.nodes.find(n => n.id === to);
    return digest({ from: colors.get(from), to: colors.get(to), required: target.required.includes(from),
      ...(target.offerSources ? { offerFor: target.choices.find(option => target.offerSources[option] === from) ?? null } : {}), ...attrs });
  }).sort() });
}

export const explorationArms = ['direct', 'single-tools', 'single-review', 'chain', 'council',
  'whiteboard', 'quorum', 'critique-loop', 'dynamic', 'independent', 'ring', 'hybrid', 'whiteboard-summary', 'rule-route', 'cheap', 'oracle'];
export const ablations = [['whiteboard', 'whiteboard-summary'], ['critique-loop', 'single-tools'], ['council', 'independent']];
