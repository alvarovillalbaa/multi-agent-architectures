import { createHash } from 'node:crypto';
import { z } from 'zod';

export function canonical(value) {
  if (Array.isArray(value)) return '[' + value.map(canonical).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map(key => JSON.stringify(key) + ':' + canonical(value[key])).join(',') + '}';
  }
  if (value === undefined || (typeof value === 'number' && !Number.isFinite(value))) throw new Error('Value is outside the JSON contract');
  return JSON.stringify(value);
}

export const digest = value => createHash('sha256').update(canonical(value)).digest('hex');
export const seal = value => ({ ...value, sha256: digest(value) });
export function unseal({ sha256, ...value }) {
  if (digest(value) !== sha256) throw new Error('Invalid content seal');
  return value;
}

const id = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/);
const integer = max => z.number().int().min(1).max(max);
const scope = z.enum(['public', 'left', 'right']);
export const tools = ['facts', 'check-format', 'reserve-itinerary'];
export const skills = {
  schedule: 'Filter unavailable options and verify bag, time and transfer constraints.',
  optimizer: 'Compare feasible sets, dependencies and total benefit under the budget.',
  labels: 'Classify each claim against its source and flag safety-critical contradictions.',
};
const node = z.strictObject({
  id, kind: z.enum(['agent', 'tool', 'verifier', 'decision', 'artifact', 'human']),
  action: z.enum(['solve', 'review', 'synthesize', 'consult', 'facts', 'check-format', 'reserve-itinerary',
    'majority', 'weighted', 'first', 'route', 'patch', 'retire', 'offers', 'queue-claim', 'answer', 'approve', 'review-async', 'escalate']),
  role: id,
  scopes: z.array(scope).nonempty().refine(xs => new Set(xs).size === xs.length && xs.includes('public')),
  tools: z.array(z.enum(tools)),
  skills: z.array(z.enum(Object.keys(skills))),
  prompt: z.enum(['uniform', 'general', 'specialized']),
  join: z.enum(['all', 'any', 'quorum', 'subset']).default('all'),
  required: z.array(id).default([]),
  quorum: integer(32).optional(),
  cancelLate: z.boolean().default(false),
  gate: id.optional(),
  choices: z.array(id).default([]),
  offerSources: z.record(id, id).optional(),
  board: z.enum(['none', 'read', 'write']).default('none'),
  history: z.enum(['none', 'private', 'team']).default('none'),
  visibility: scope.default('public'),
  repeat: integer(8).default(1),
  weight: integer(8).default(1),
  retry: z.boolean().default(false),
  policy: z.enum(['model', 'rule', 'decisions']).default('model'),
});
const edge = z.strictObject({
  from: id, to: id,
  condition: z.enum(['success', 'failure', 'terminal', 'approved', 'disagreement']).default('success'),
  data: z.enum(['none', 'proposal', 'summary', 'message', 'evidence', 'history']).default('proposal'),
  control: z.enum(['none', 'handoff', 'invoke', 'return']).default('none'),
  channel: z.enum(['direct', 'broadcast', 'team', 'board']).default('direct'),
});
const architecture = z.strictObject({
  version: z.literal('ArchitectureSpec/v1'), id, family: id,
  nodes: z.array(node).min(1).max(32), edges: z.array(edge).max(200), final: id,
  bundles: z.record(id, z.array(id).nonempty()).default({}),
  limits: z.strictObject({
    nodes: integer(128), messages: integer(400), depth: integer(32), time: integer(300000),
    concurrent: integer(12), calls: z.number().int().min(0).max(100),
  }),
});
const actions = {
  agent: ['solve', 'review', 'synthesize', 'consult'], tool: tools,
  verifier: ['majority', 'weighted', 'first'], decision: ['route', 'patch', 'retire', 'offers', 'queue-claim'],
  artifact: ['answer'], human: ['approve', 'review-async', 'escalate'],
};
export const choiceOperation = action => ({
  route: 'select-template', patch: 'activate-bundle', retire: 'retire-bundle', offers: 'award-offer', 'queue-claim': 'claim-task',
})[action];

export function validateSpec(value) {
  const spec = architecture.parse(value);
  const byId = new Map(spec.nodes.map(n => [n.id, n]));
  if (byId.size !== spec.nodes.length || byId.get(spec.final)?.kind !== 'artifact' || byId.get(spec.final).gate) {
    throw new Error('Spec requires unique IDs and an unconditional final artifact');
  }
  const pairs = new Set();
  for (const e of spec.edges) {
    const key = e.from + '/' + e.to;
    if (!byId.has(e.from) || !byId.has(e.to) || pairs.has(key)) throw new Error('Invalid graph edge ' + key);
    if (e.from === e.to && (byId.get(e.from).repeat < 2 || e.condition !== 'success' || e.control !== 'none')) throw new Error('Unbounded or invalid self-loop');
    pairs.add(key);
  }
  const paths = new Map();
  function depth(name, stack = []) {
    if (stack.includes(name)) throw new Error('Use an explicitly bounded self-loop or unroll a multi-node cycle');
    if (paths.has(name)) return paths.get(name);
    const parents = spec.edges.filter(e => e.to === name && e.from !== name).map(e => depth(e.from, [...stack, name]));
    const result = Math.max(0, ...parents) + byId.get(name).repeat;
    paths.set(name, result);
    return result;
  }
  for (const n of spec.nodes) {
    const parents = spec.edges.filter(e => e.to === n.id && e.from !== n.id).map(e => e.from);
    if (!actions[n.kind].includes(n.action) || (n.repeat > 1 && !pairs.has(n.id + '/' + n.id))) throw new Error('Unregistered node action or repeat');
    if (n.kind === 'tool' && !n.tools.includes(n.action)) throw new Error('Tool absent from the node allocation');
    if (!n.scopes.includes(n.visibility)) throw new Error('Output scope is absent from role allocation');
    if (n.join === 'quorum' && (!n.quorum || n.quorum > parents.length)) throw new Error('Invalid quorum');
    if (n.cancelLate && !['any', 'quorum'].includes(n.join)) throw new Error('Cancellation requires an early join');
    if (n.join === 'subset' && (!n.required.length || new Set(n.required).size !== n.required.length ||
        n.required.some(parent => !parents.includes(parent)))) throw new Error('Invalid required subset');
    if (n.gate && !spec.bundles[n.gate]?.includes(n.id)) throw new Error('Unregistered gated node');
    if (n.kind === 'decision' && (!n.choices.length || new Set(n.choices).size !== n.choices.length ||
      n.choices.some(key => !Object.hasOwn(spec.bundles, key)))) throw new Error('Unregistered decision choice');
    const offers = n.action === 'offers' || n.action === 'queue-claim';
    if (offers && (n.policy !== 'rule' || Object.keys(n.offerSources ?? {}).length !== n.choices.length ||
      n.choices.some(key => !parents.includes(n.offerSources?.[key])) ||
      new Set(Object.values(n.offerSources ?? {})).size !== n.choices.length)) throw new Error('Invalid registered offer sources');
    if (!offers && n.offerSources !== undefined) throw new Error('Offer sources require a task assignment decision');
    const activators = spec.nodes.filter(candidate => candidate.kind === 'decision' && candidate.action !== 'retire' && candidate.choices.includes(n.gate));
    if (n.gate && !activators.some(candidate => parents.includes(candidate.id))) throw new Error('A gated node requires a dependency on its activator');
    depth(n.id);
  }
  for (const [bundle, members] of Object.entries(spec.bundles)) {
    if (members.some(name => byId.get(name)?.gate !== bundle)) throw new Error('Invalid bundle member');
  }
  if (Math.max(...paths.values()) > spec.limits.depth) throw new Error('Graph depth exceeds declared limit');
  return spec;
}

export const maximumCalls = spec => Math.min(spec.limits.calls, spec.nodes.reduce((total, n) =>
  total + (n.kind === 'agent' || n.kind === 'decision' ? n.repeat * (n.retry ? 2 : 1) : 0), 0));

export function proposal(value) {
  return z.strictObject({
    proposal: z.array(z.string().max(80)).max(12),
    confidence: z.number().min(0).max(1),
  }).parse(value);
}
