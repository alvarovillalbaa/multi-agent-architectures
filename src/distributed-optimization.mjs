import { z } from 'zod';
import { digest, seal } from './graph-contract.mjs';

const name = z.string().regex(/^[a-z][a-z0-9-]{0,30}$/);
const weight = z.number().int().min(-10000).max(10000).nullable();
const model = z.strictObject({
  agents: z.array(z.strictObject({ id: name, utility: z.array(weight).min(1).max(4) })).min(1).max(9),
  constraints: z.array(z.strictObject({ a: name, b: name, utility: z.array(z.array(weight)) })).max(36),
});

function prepare(input) {
  const instance = model.parse(input);
  const agents = new Map(instance.agents.map(agent => [agent.id, agent]));
  if (agents.size !== instance.agents.length) throw new Error('Agent identifiers must be unique');
  const pairs = new Set();
  const neighbors = new Map([...agents.keys()].map(id => [id, []]));
  for (const factor of instance.constraints) {
    const { a, b, utility } = factor;
    const key = [a, b].sort().join('/');
    if (a === b || pairs.has(key) || !agents.has(a) || !agents.has(b) || utility.length !== agents.get(a).utility.length ||
        utility.some(row => row.length !== agents.get(b).utility.length)) throw new Error('Invalid binary constraint');
    pairs.add(key);
    neighbors.get(a).push(b);
    neighbors.get(b).push(a);
  }
  for (const peers of neighbors.values()) peers.sort();
  return { instance, agents, neighbors };
}

const add = values => values.includes(null) ? null : values.reduce((total, value) => total + value, 0);
const valueOf = (factor, assignment) => factor.utility[assignment.get(factor.a)][assignment.get(factor.b)];

function* domainRows(scope, agents, assignment = new Map(), index = 0) {
  if (index === scope.length) { yield new Map(assignment); return; }
  const id = scope[index];
  for (let value = 0; value < agents.get(id).utility.length; value++) {
    assignment.set(id, value);
    yield* domainRows(scope, agents, assignment, index + 1);
  }
  assignment.delete(id);
}

const keyOf = (scope, assignment) => scope.map(id => assignment.get(id)).join(',');

export function scoreAssignment(input, raw) {
  const { instance, agents } = prepare(input);
  const assignment = new Map(Object.entries(raw));
  if (assignment.size !== agents.size || [...agents].some(([id, agent]) =>
    !Number.isInteger(assignment.get(id)) || assignment.get(id) < 0 || assignment.get(id) >= agent.utility.length)) {
    throw new Error('Assignment does not match the domains');
  }
  return add([...instance.agents.map(agent => agent.utility[assignment.get(agent.id)]),
    ...instance.constraints.map(factor => valueOf(factor, assignment))]);
}

export function exhaustiveOptimum(input) {
  const { instance, agents } = prepare(input);
  let utility = null, assignment = null, examined = 0;
  for (const row of domainRows([...agents.keys()], agents)) {
    examined++;
    const candidate = add([...instance.agents.map(agent => agent.utility[row.get(agent.id)]),
      ...instance.constraints.map(factor => valueOf(factor, row))]);
    if (candidate !== null && (utility === null || candidate > utility)) { utility = candidate; assignment = Object.fromEntries(row); }
  }
  return { utility, assignment, examined };
}

/** Exact DPOP for bounded, binary DCOPs. The driver schedules the agents and records their wire messages. */
export function solveDpop(input, { dropUtilityFrom = null } = {}) {
  const { instance, agents, neighbors } = prepare(input);
  if (dropUtilityFrom !== null && !agents.has(dropUtilityFrom)) throw new Error('Unknown fault-injection agent');
  const parent = new Map(), order = [], depth = new Map();
  function visit(id, to) {
    parent.set(id, to);
    depth.set(id, to === null ? 0 : depth.get(to) + 1);
    order.push(id);
    for (const peer of neighbors.get(id)) if (!parent.has(peer)) visit(peer, id);
  }
  for (const id of [...agents.keys()].sort()) if (!parent.has(id)) visit(id, null);
  const children = new Map(order.map(id => [id, order.filter(peer => parent.get(peer) === id)]));
  const factors = new Map(order.map(id => [id, instance.constraints.filter(({ a, b }) => id === (depth.get(a) > depth.get(b) ? a : b))]));
  const roots = order.filter(id => parent.get(id) === null);
  const packets = new Map(), events = [];
  const emit = (type, fields) => events.push({ seq: events.length + 1, type, ...fields });
  const finish = (status, utility = null, assignment = null) => seal({ version: 'DpopTrace/v1', problemSha256: digest(instance),
    tree: order.map(id => ({ id, parent: parent.get(id) })), events, result: { status, utility, assignment } });

  for (const id of [...order].reverse()) {
    const local = factors.get(id);
    const incoming = children.get(id).map(child => packets.get(child));
    if (incoming.some(packet => !packet)) {
      emit('awaiting-utility', { agent: id, waitingOn: children.get(id).filter(child => !packets.has(child)) });
      continue;
    }
    const separator = [...new Set([...local.flatMap(factor => [factor.a, factor.b]), ...incoming.flatMap(packet => packet.separator)])]
      .filter(peer => peer !== id).sort();
    const utility = new Map(), choices = new Map();
    for (const row of domainRows(separator, agents)) {
      const key = keyOf(separator, row);
      let best = null, choice = null;
      for (let value = 0; value < agents.get(id).utility.length; value++) {
        row.set(id, value);
        const score = add([agents.get(id).utility[value], ...local.map(factor => valueOf(factor, row)),
          ...incoming.map(packet => packet.utility.get(keyOf(packet.separator, row)))]);
        if (score !== null && (best === null || score > best)) { best = score; choice = value; }
      }
      utility.set(key, best);
      choices.set(key, choice);
    }
    const to = parent.get(id);
    if (id === dropUtilityFrom && to !== null) {
      emit('drop-utility', { from: id, to });
      continue;
    }
    if (to !== null) emit('utility', { from: id, to, separator, table: [...utility] });
    packets.set(id, { separator, utility, choices });
  }

  if (roots.some(id => !packets.has(id))) return finish('incomplete');
  const optimum = add(roots.map(id => packets.get(id).utility.get('')));
  if (optimum === null) return finish('infeasible');
  const solution = new Map();
  for (const id of order) {
    const { separator, choices } = packets.get(id);
    const to = parent.get(id);
    const inherited = Object.fromEntries(separator.map(peer => [peer, solution.get(peer)]));
    if (to !== null) emit('value', { from: to, to: id, context: inherited });
    const value = choices.get(keyOf(separator, solution));
    solution.set(id, value);
    emit('select', { agent: id, value });
  }
  return finish('optimal', optimum, Object.fromEntries(solution));
}

/** Bounded synchronous Max-Sum on pairwise factors. Reports ties and infeasibility after local decoding. */
export function solveMaxSum(input, { roundLimit = 12 } = {}) {
  const { instance, agents, neighbors } = prepare(input);
  if (!Number.isInteger(roundLimit) || roundLimit < 1 || roundLimit > 64) throw new Error('Invalid round limit');
  const messages = instance.constraints.flatMap(factor => [
    { from: factor.a, to: factor.b, at: (x, y) => factor.utility[x][y] },
    { from: factor.b, to: factor.a, at: (x, y) => factor.utility[y][x] },
  ]);
  const wire = (from, to) => `${from}/${to}`;
  let current = new Map(messages.map(({ from, to }) => [wire(from, to), agents.get(to).utility.map(() => 0)]));
  const rounds = [];
  let stable = false;
  for (let round = 1; round <= roundLimit; round++) {
    const next = new Map();
    for (const { from, to, at } of messages) {
      const previous = neighbors.get(from).filter(peer => peer !== to).map(peer => current.get(wire(peer, from)));
      const vector = agents.get(to).utility.map((_, y) => {
        const estimates = agents.get(from).utility.map((local, x) => add([local, at(x, y), ...previous.map(msg => msg[x])])).filter(x => x !== null);
        return estimates.length ? Math.max(...estimates) : null;
      });
      const best = Math.max(...vector.filter(x => x !== null));
      next.set(wire(from, to), vector.map(value => value === null ? null : value - best));
    }
    const updates = [...next];
    rounds.push({ round, updates });
    stable = digest(updates) === digest([...current]);
    current = next;
    if (stable) break;
  }
  const ties = [];
  const assignment = Object.fromEntries([...agents].map(([id, agent]) => {
    const incoming = neighbors.get(id).map(peer => current.get(wire(peer, id)));
    const utility = agent.utility.map((local, i) => add([local, ...incoming.map(message => message[i])]));
    const best = Math.max(...utility.filter(value => value !== null));
    const candidates = utility.flatMap((score, i) => score === best ? [i] : []);
    if (candidates.length > 1) ties.push(id);
    return [id, candidates[0] ?? 0];
  }));
  const utility = scoreAssignment(input, assignment);
  return seal({ version: 'MaxSumTrace/v1', problemSha256: digest(instance), rounds,
    result: { stable, utility, feasible: utility !== null, assignment, ties } });
}
