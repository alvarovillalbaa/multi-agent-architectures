import { coordinationPatterns } from './coordination-patterns.mjs';
import { registry } from './graph-catalog.mjs';
import { digest, seal } from './graph-contract.mjs';
import { compilePhase, graphPhaseFrom, requestsFor } from './task-plan.mjs';
import { layoutGraph } from './task-plan-design.mjs';

const publicNodes = (id, roles, links) => {
  const taskIds = ['first', 'second', 'finalize'].slice(0, roles.length);
  const defaults = { scopes: ['public'], tools: [], skills: [], prompt: 'specialized' };
  const vote = !links.length && roles.length > 1;
  return compilePhase(graphPhaseFrom({ version: 'ArchitectureSpec/v1', id, family: 'public-study',
    nodes: [...taskIds.map((name, i) => ({ id: name, kind: 'agent', action: i === 0 || !links.length ? 'solve' :
      i === taskIds.length - 1 ? 'synthesize' : 'review', role: roles[i], ...defaults,
      history: roles.every(role => role === roles[0]) ? 'private' : 'none' })),
    ...(vote ? [{ id: 'vote', kind: 'verifier', action: 'majority', role: 'vote', ...defaults }] : []),
    { id: 'answer', kind: 'artifact', action: 'answer', role: 'answer', ...defaults }],
    edges: [...links.map(([from,to]) => ({ from: taskIds[from], to: taskIds[to] })),
      ...(vote ? [...taskIds.map(from => ({ from, to: 'vote' })), { from: 'vote', to: 'answer' }] :
        [{ from: taskIds.at(-1), to: 'answer' }])],
    final: 'answer', limits: { nodes: 48, messages: 200, depth: 20, time: 60000, concurrent: 6, calls: 18 },
  }));
};

const matched = {
  'direct-long': publicNodes('direct-long', ['solver'], []),
  'solo-three': publicNodes('solo-three', ['solver', 'solver', 'solver'], [[0, 1], [1, 2]]),
  'chain-three': publicNodes('chain-three', ['solver', 'checker', 'editor'], [[0, 1], [1, 2]]),
  'vote-three': publicNodes('vote-three', ['solver', 'solver-2', 'solver-3'], []),
  'synthesis-three': publicNodes('synthesis-three', ['solver', 'solver-2', 'editor'], [[0, 2], [1, 2]]),
};

export const coreGraphs = Object.fromEntries([...Object.entries(matched), ...['direct', 'council', 'dynamic'].map(id =>
  [id, compilePhase(graphPhaseFrom(registry[id]))])]);

export const stageGraphs = Object.fromEntries([[1, 1, 1], [1, 2], [2, 1], [3]].map(widths => {
  const graph = compilePhase(graphPhaseFrom(layoutGraph(widths)));
  return [graph.id, graph];
}));

export const catalog = Object.fromEntries([
  ...coordinationPatterns.map(({ id, graph }) => [id, compilePhase(graphPhaseFrom(graph))]),
  ...['direct', 'single-tools', 'single-review', 'booking', 'bounded-failure', 'recover-tool', 'rule-route', 'decisions-route'].map(id =>
    [id, compilePhase(graphPhaseFrom(registry[id]))]),
]);

export function scopeFor(graph, provider, model) {
  if (graph.nodes.some(node => node.action === 'reserve-itinerary')) return 'requires the itinerary reservation environment';
  if (graph.nodes.some(node => node.policy === 'decisions') && (provider !== 'openai' || model !== 'gpt-6-luna')) {
    return 'requires the separately priced OpenAI Decisions endpoint';
  }
  if (graph.id === 'scoped-broker') return 'requires private evidence with a fixture-specific declassification schema';
  return null;
}

export function pickRows(rows, cohort) {
  const ordered = rows.slice().sort((a, b) => digest(['public-suite-2026-12-04-v1',a.id]).localeCompare(digest(['public-suite-2026-12-04-v1',b.id])));
  const group = suite => ordered.filter(row => row.suite === suite);
  const suites = ['arc', 'arithmetic', 'ordering', 'boxoban'];
  return suites.flatMap(suite => {
    const cases = group(suite);
    if (cohort === 'pilot') return cases.slice(0, 2);
    if (cohort === 'breadth') return cases.slice(2, 4);
    if (cohort === 'main') return cases.slice(4, 12);
    if (cohort === 'width') return cases.slice(4, 7);
    if (cohort === 'coverage') return ['arithmetic','ordering'].includes(suite) ? cases.slice(12, 13) : [];
    if (cohort === 'hard-coverage') return cases.filter(row => ['arc-3dc255db','boxoban-unfiltered-8'].includes(row.id));
    throw new Error('Unknown public benchmark cohort');
  });
}

export function makeTrial(plan, row, graph, task, outputTokens, requestCapMicrousd) {
  const id = digest([plan.cycle, plan.study, plan.provider, plan.model, row.id, graph.sha256, outputTokens]);
  return seal({ version: 'TrialManifest/v1', id, cycle: plan.cycle, phase: plan.phase,
    provider: plan.provider, model: plan.model, ...(plan.gatewayBackend ? { gatewayBackend: plan.gatewayBackend } : {}),
    arm: graph.id, rowId: row.id, task, taskSha256: task.sha256, architectureSha256: graph.sha256,
    outputTokens, episodeCapMicrousd: requestsFor(graph) * requestCapMicrousd, requestCapMicrousd,
    simulatedHuman: 'approve' });
}

function median(values) {
  const sorted = values.slice().sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function summarize(plan, results, receipts) {
  const billed = new Map();
  for (const receipt of receipts) {
    const row = billed.get(receipt.trial) ?? { calls: 0, costMicrousd: 0, pendingMicrousd: 0, outputTokens: 0 };
    row.calls++;
    row.costMicrousd += receipt.actual ?? 0;
    row.pendingMicrousd += receipt.status === 'pending' ? receipt.quote : 0;
    row.outputTokens += receipt.output_tokens ?? 0;
    billed.set(receipt.trial, row);
  }
  const byId = new Map(results.map(result => [result.id, result]));
  const observations = plan.trials.map(trial => {
    const result = byId.get(trial.id);
    return { id: trial.id, row: trial.rowId, arm: trial.arm, suite: plan.rows.find(row => row.id === trial.rowId).suite,
      status: result?.trace.result.status ?? 'unrun', reason: result?.trace.result.reason ?? null,
      success: result?.grade.success ?? null, valid: result?.grade.valid ?? null, traceSha256: result?.trace.sha256 ?? null,
      latencyMs: result?.trace.result.latency ?? null, ...(billed.get(trial.id) ?? { calls: 0, costMicrousd: 0, pendingMicrousd: 0, outputTokens: 0 }) };
  });
  const groups = Object.values(Object.groupBy(observations, row => row.suite + '/' + row.arm)).map(rows => {
    const completed = rows.filter(row => row.status !== 'unrun');
    return { suite: rows[0].suite, arm: rows[0].arm, scheduled: rows.length, completed: completed.length,
      solved: completed.filter(row => row.success).length, formatted: completed.filter(row => row.valid).length,
      runtimeFailures: completed.filter(row => row.status === 'error').length,
      medianMs: completed.length ? median(completed.map(row => row.latencyMs)) : null,
      costMicrousd: completed.reduce((sum,row) => sum + row.costMicrousd, 0) };
  });
  return seal({ version: 'PublicBenchmarkReport/v1', planSha256: plan.sha256, study: plan.study,
    provider: plan.provider, model: plan.model, observations, groups, excluded: plan.excluded });
}
