import { z } from 'zod';
import { digest, seal, validateSpec } from './graph-contract.mjs';

const options = {
  roles: ['uniform', 'specialized'], visibility: ['full', 'partitioned'],
  tools: ['none', 'shared', 'role'], skills: ['none', 'shared', 'role'],
  memory: ['none', 'private', 'team', 'board'], messages: ['proposal', 'summary', 'none'],
  join: ['all', 'any', 'quorum'], aggregate: ['majority', 'first', 'synthesize'],
};
const defaults = { roles: 'uniform', visibility: 'full', tools: 'none', skills: 'none', memory: 'none',
  messages: 'proposal', join: 'all', aggregate: 'majority', concurrency: 4, rounds: 2 };
const profileSchema = z.strictObject({ ...Object.fromEntries(Object.entries(options)
  .map(([key, values]) => [key, z.enum(values).default(defaults[key])])),
  concurrency: z.number().int().min(1).max(5).default(defaults.concurrency),
  rounds: z.number().int().min(2).max(3).default(defaults.rounds),
});

function pairs(size, forwardOnly = false) {
  return Array.from({ length: size }, (_, from) => Array.from({ length: size }, (_, to) => [from, to]))
    .flat().filter(([from, to]) => forwardOnly ? from < to : from !== to);
}

function permutations(list) {
  if (!list.length) return [[]];
  return list.flatMap(value => permutations(list.filter(item => item !== value)).map(tail => [value, ...tail]));
}

const encoders = Array.from({ length: 5 }, (_, i) => {
  const size = i + 1;
  const edges = pairs(size);
  const bits = new Map(edges.map(([from, to], j) => [from * size + to, 1 << j]));
  const relabel = permutations(Array.from({ length: size }, (_, j) => j))
    .map(order => edges.map(([from, to]) => bits.get(order[from] * size + order[to])));
  return { edges, bits, relabel };
});

function maskOf(size, edges) {
  const { bits } = encoders[size - 1];
  return edges.reduce((mask, [from, to]) => mask | bits.get(from * size + to), 0);
}

function canonicalMask(size, mask) {
  let minimum = mask;
  for (const permutation of encoders[size - 1].relabel) {
    let mapped = 0;
    for (const [index, bit] of permutation.entries()) if (mask & (1 << index)) mapped |= bit;
    minimum = Math.min(minimum, mapped);
  }
  return minimum;
}

function cycleExists(size, edges) {
  const pending = new Set(Array.from({ length: size }, (_, i) => i));
  while (pending.size) {
    const root = [...pending].find(to => !edges.some(([from, target]) => target === to && pending.has(from)));
    if (root === undefined) return true;
    pending.delete(root);
  }
  return false;
}

export function topology(size, edges) {
  if (!Number.isInteger(size) || size < 1 || size > 5 || !Array.isArray(edges) ||
      edges.some(edge => !Array.isArray(edge) || edge.length !== 2 || edge[0] === edge[1] ||
        edge.some(i => !Number.isInteger(i) || i < 0 || i >= size)) ||
      new Set(edges.map(edge => edge.join(','))).size !== edges.length) throw new Error('Invalid loopless topology');
  const mask = canonicalMask(size, maskOf(size, edges));
  const canonicalEdges = encoders[size - 1].edges.filter((_, i) => mask & (1 << i));
  return { id: `topology-${size}-${mask.toString(16)}`, size, edges: canonicalEdges,
    cyclic: cycleExists(size, canonicalEdges) };
}

export function enumerateTopologies() {
  const universe = new Map();
  for (let size = 1; size <= 5; size++) {
    // Every DAG has a topological ordering. At smaller sizes include every loopless directed graph.
    const available = pairs(size, size === 5);
    for (let mask = 0; mask < 2 ** available.length; mask++) {
      const shape = topology(size, available.filter((_, i) => mask & (1 << i)));
      universe.set(shape.id, shape);
    }
  }
  return [...universe.values()].sort((a, b) => a.size - b.size || a.id.localeCompare(b.id));
}

const publicScopes = ['public', 'left', 'right'];
const expertise = ['schedule', 'optimizer', 'labels'];
const node = (id, kind, action, fields = {}) => ({ id, kind, action, role: id, scopes: publicScopes,
  tools: [], skills: [], prompt: 'general', ...fields });

export function compileTopology(shape, settings = {}) {
  const { size, edges } = shape;
  // Use canonical vertex order so equivalent unlabeled designs also receive identical execution IDs.
  const { id, cyclic, edges: links } = topology(size, edges);
  const profile = profileSchema.parse(settings);
  const rounds = cyclic ? profile.rounds : 1;
  const vertices = Array.from({ length: size }, (_, i) => i);
  const name = (i, round) => `agent${i}r${round}`;
  const connection = (from, to) => ({ from, to, condition: 'terminal', data: profile.messages,
    channel: profile.memory === 'board' ? 'board' : 'direct' });
  const dependencies = cyclic ? Array.from({ length: rounds - 1 }, (_, step) => [...links, ...vertices.map(i => [i, i])]
    .map(([from, to]) => connection(name(from, step), name(to, step + 1)))).flat() :
    links.map(([from, to]) => connection(name(from, 0), name(to, 0)));
  const stages = Array.from({ length: rounds }, (_, round) => vertices.map(i => {
    const id = name(i, round);
    const parents = dependencies.filter(edge => edge.to === id).length;
    const join = parents < 2 ? 'all' : profile.join;
    const inputScope = i % 2 ? 'right' : 'left';
    return node(id, 'agent', parents ? 'review' : 'solve', {
      role: `seat${i}`, prompt: profile.roles,
      scopes: profile.visibility === 'partitioned' && parents < 2 ? ['public', inputScope] : publicScopes,
      tools: profile.tools === 'shared' || profile.tools === 'role' && i === 0 ? ['facts'] : [],
      skills: profile.skills === 'shared' ? expertise : profile.skills === 'role' ? [expertise[i % expertise.length]] : [],
      history: ['private', 'team'].includes(profile.memory) ? profile.memory : 'none',
      board: profile.memory === 'board' ? 'write' : 'none', join,
      ...(join === 'quorum' ? { quorum: Math.ceil(parents / 2) } : {}),
    });
  })).flat();
  const sinks = cyclic ? vertices : vertices.filter(i => !links.some(([from]) => from === i));
  const aggregate = sinks.length > 1 || profile.aggregate === 'synthesize';
  const collector = aggregate ? [node('aggregate', profile.aggregate === 'synthesize' ? 'agent' : 'verifier',
    profile.aggregate, { board: profile.memory === 'board' ? 'read' : 'none' })] : [];
  const outputs = sinks.map(i => ({ from: name(i, rounds - 1), to: aggregate ? 'aggregate' : 'answer', condition: 'terminal' }));
  const arm = `${id}-${digest(profile).slice(0, 10)}`;
  return validateSpec({ version: 'ArchitectureSpec/v1', id: arm, family: cyclic ? 'bounded-feedback' : 'dependency-graph',
    nodes: [...stages, ...collector, node('answer', 'artifact', 'answer')],
    edges: [...dependencies, ...outputs, ...(aggregate ? [{ from: 'aggregate', to: 'answer' }] : [])], final: 'answer',
    limits: { nodes: 32, messages: 400, depth: 16, concurrent: profile.concurrency, time: 75000, calls: stages.length + collector.length },
  });
}

export const designFields = {
  n: 'vertex count from 2 to 4', edges: 'comma-separated directed edges such as 0>1,1>2 (empty is allowed)',
  ...Object.fromEntries(Object.entries(options).map(([key, values]) => [key, values.join('|')])),
  rounds: '2|3', concurrency: '1|2|3|4|5',
};

export function admitDesign(proposal) {
  if (!Array.isArray(proposal) || proposal.length > Object.keys(designFields).length) throw new Error('Invalid proposal entry count');
  const entries = new Map();
  for (const item of proposal) {
    if (typeof item !== 'string' || item.length > 80 || !/^[a-z]+:[a-z0-9>,]*$/.test(item)) throw new Error('Invalid proposal entry');
    const [key, value] = item.split(':');
    if (!Object.hasOwn(designFields, key) || entries.has(key)) throw new Error('Unknown or repeated design field');
    entries.set(key, value);
  }
  if (!/^[234]$/.test(entries.get('n') ?? '') || !entries.has('edges') ||
      !/^(?:[0-4]>[0-4](?:,[0-4]>[0-4])*)?$/.test(entries.get('edges'))) throw new Error('Invalid vertex or edge declaration');
  const { n, edges, ...settings } = Object.fromEntries(entries);
  for (const key of ['concurrency', 'rounds']) if (Object.hasOwn(settings, key)) settings[key] = Number(settings[key]);
  const shape = topology(Number(n), edges ? edges.split(',').map(edge => edge.split('>').map(Number)) : []);
  const profile = profileSchema.parse(settings);
  const graph = compileTopology(shape, profile);
  if (graph.nodes.filter(item => item.kind === 'agent').length > 8) throw new Error('Design exceeds eight agent stages');
  return seal({ version: 'ModelArchitectureDesign/v1', proposal, shape, profile, graph: seal(graph) });
}
