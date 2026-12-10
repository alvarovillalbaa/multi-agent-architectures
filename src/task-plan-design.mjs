import { validateSpec } from './graph-contract.mjs';
import { graphPhaseFrom } from './task-plan.mjs';

const all = ['public', 'left', 'right'];
const limits = { nodes: 48, messages: 200, depth: 24, time: 75000, concurrent: 4, calls: 16 };
const actor = id => ({ id, kind: 'agent', action: 'solve', role: id, scopes: all, tools: [], skills: [], prompt: 'uniform' });
const artifact = { ...actor('result'), kind: 'artifact', action: 'answer' };

export function taskGraph(id, nodes, edges, fields = {}) {
  return validateSpec({ version: 'ArchitectureSpec/v1', id, family: 'composed-workflow',
    nodes: [...nodes, artifact], edges, final: 'result', limits, ...fields });
}

export function layoutGraph(widths, { projection = 'none', id = 'layout-' + widths.join('') } = {}) {
  if (!widths.length || widths.some(width => !Number.isInteger(width) || width < 1 || width > 6) || widths.reduce((a, b) => a + b, 0) > 12) {
    throw new Error('Invalid bounded stage layout');
  }
  let next = 0;
  const stages = widths.map(width => Array.from({ length: width }, () => 'worker-' + ++next));
  const workers = stages.flat();
  const dependencies = stages.slice(1).flatMap((stage, index) => stage.flatMap(to => stages[index].map(from => ({ from, to, data: projection }))));
  return taskGraph(id, [...workers.map(actor), { ...actor('synthesis'), action: 'synthesize' }],
    [...dependencies, ...workers.map(from => ({ from, to: 'synthesis' })), { from: 'synthesis', to: 'result' }],
    { family: 'stage-layout', limits: { ...limits, concurrent: Math.max(...widths) } });
}

/** Small textual wire format for the model. The same task-plan compiler handles the resulting graph. */
export function fromModelActions(proposal, id, fields = {}) {
  if (!Array.isArray(proposal) || proposal.length > 12) throw new Error('Invalid model task list');
  const nodes = [], edges = [], dependencies = new Set(), briefs = new Map();
  for (const token of proposal) {
    if (typeof token !== 'string' || token.length > 80) throw new Error('Invalid model task entry');
    const task = /^task:([a-z][a-z0-9-]{0,20}):(solve|review|synthesize|consult)$/.exec(token);
    const edge = /^needs:([a-z][a-z0-9-]{0,20})>([a-z][a-z0-9-]{0,20})$/.exec(token);
    const brief = /^brief:([a-z][a-z0-9-]{0,20}):([^\r\n]{1,65})$/.exec(token);
    if (task) {
      if (task[1] === 'result') throw new Error('Reserved artifact identifier');
      nodes.push({ ...actor(task[1]), action: task[2], ...(fields.publicOnly ? { scopes: ['public'] } : {}) });
    } else if (edge) {
      if (edge[1] === edge[2] || dependencies.has(token)) throw new Error('Invalid model dependency');
      dependencies.add(token);
      edges.push({ from: edge[1], to: edge[2], data: 'summary' });
    } else if (brief) {
      if (briefs.has(brief[1]) || !brief[2].trim()) throw new Error('Duplicate or empty delegated instructions');
      briefs.set(brief[1], brief[2]);
    } else throw new Error('Unrecognised model task command');
  }
  if (nodes.length < 1 || nodes.length > 4) throw new Error('Model task-count ceiling exceeded');
  if ([...briefs.keys()].some(target => !nodes.some(node => node.id === target)) || (fields.requireBriefs && briefs.size !== nodes.length)) {
    throw new Error('Delegated instructions must refer to declared tasks');
  }
  const tails = nodes.filter(node => !edges.some(edge => edge.from === node.id));
  if (tails.length !== 1) throw new Error('Model task graph requires one terminal worker');
  const graph = taskGraph(id, nodes, [...edges, ...tails.map(node => ({ from: node.id, to: 'result' }))]);
  const { publicOnly, requireBriefs, ...metadata } = fields;
  const authored = graphPhaseFrom(publicOnly ? { ...graph, nodes: graph.nodes.map(node => ({ ...node, scopes: ['public'] })) } : graph, metadata);
  return { ...authored, tasks: authored.tasks.map(node => briefs.has(node.id) ? { ...node, instructions: briefs.get(node.id) } : node) };
}
