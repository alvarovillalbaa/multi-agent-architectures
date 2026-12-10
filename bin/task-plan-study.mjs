import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { coordinationPatterns } from '../src/coordination-patterns.mjs';
import { coordinationProtocols, executeProtocol } from '../src/coordination-protocols.mjs';
import { coordinationCorpus } from '../src/coordination-live-corpus.mjs';
import { digest, seal } from '../src/graph-contract.mjs';
import { logicalDriver } from '../src/graph-engine.mjs';
import { fixtureDriver } from '../src/graph-fixtures.mjs';
import { oracle } from '../src/graph-corpus.mjs';
import { compilePhase, createTaskPlan, executeTaskPlan, graphPhaseFrom, taskAuthority } from '../src/task-plan.mjs';
import { fromModelActions, layoutGraph } from '../src/task-plan-design.mjs';

const [action, out] = process.argv.slice(2);
if (!out || !['run', 'verify'].includes(action)) throw new Error('Use run|verify <existing report directory>');
const tasks = coordinationCorpus().tasks.filter(row => row.split === 'development');
const modelTask = tasks.find(row => row.stratum === 'judge');
const authority = taskAuthority({ requestLimit: 160, operators: { protocol: 'v1', 'unforeseen-transform': 'v1' } });
const makeDriver = () => fixtureDriver('perfect');
const traces = [];
const native = [];
for (const { graph } of coordinationPatterns) {
  const section = graphPhaseFrom(graph);
  assert.equal(compilePhase(section).sha256, digest(graph));
  const plan = createTaskPlan({ id: graph.id, phases: [section] }, authority);
  const caseTask = graph.id === 'approved-effect' || graph.id === 'repair-after-rejection' ? tasks[0] : modelTask;
  const execution = await executeTaskPlan(plan, { authority, modelTask: caseTask, makeDriver });
  await executeTaskPlan(plan, { authority, modelTask: caseTask, replay: execution });
  native.push({ arm: graph.id, graphSha256: digest(graph), trace: execution.sha256 });
  traces.push({ scenario: graph.id, plan, execution });
}

const protocols = [];
const definitions = new Map(coordinationProtocols.map(row => [row.id, row]));
function doProtocol({ input }) {
  const selected = definitions.get(input.pattern);
  const result = executeProtocol(selected, input.perturbation);
  assert(selected.witness(result, input.perturbation));
  return result;
}
const operators = new Map([['protocol', { version: 'v1', run: doProtocol, replay: doProtocol }],
  ['unforeseen-transform', { version: 'v1', run: ({ artifacts }) => ({ source: artifacts.exchange.value.sha256 }),
    replay: ({ artifacts }) => ({ source: artifacts.exchange.value.sha256 }) }]]);
const graphConsumer = fromModelActions(['task:consumer:review'], 'finalize');
for (const { id } of coordinationProtocols) {
  const compose = [{ id: 'exchange', kind: 'operation', operator: 'protocol', version: 'v1', outputScopes: ['public'],
    input: { pattern: id, perturbation: true } },
    { id: 'transform', kind: 'operation', operator: 'unforeseen-transform', version: 'v1', outputScopes: ['public'], input: null, references: ['exchange'] },
    { ...graphConsumer, inputs: [{ phase: 'transform', task: 'consumer', projection: 'value' }] }];
  const plan = createTaskPlan({ id, phases: compose }, authority);
  let observed = null;
  const execution = await executeTaskPlan(plan, { authority, modelTask, operators, makeDriver() {
    const driver = fixtureDriver('perfect');
    return { ...driver, start(context) {
      if (context.node.id === 'consumer') observed = context.request.messages.find(message => message.channel === 'checkpoint')?.value;
      return driver.start(context);
    } };
  } });
  assert.equal(observed.source, execution.history[0].artifact.value.sha256);
  await executeTaskPlan(plan, { authority, modelTask, operators, replay: execution });
  protocols.push({ id, execution: execution.sha256 });
  traces.push({ scenario: id, plan, execution });
}

const intro = fromModelActions(['task:draft:solve'], 'intake', { checkpoint: true, publicOnly: true });
const tail = fromModelActions(['task:review:review'], 'pending-review');
const base = createTaskPlan({ id: 'checkpoint-edits', phases: [intro,
  { ...tail, checkpoint: true, inputs: [{ phase: 'intake', task: 'review', projection: 'proposal' }] }] }, authority);
const add = (name, action, dependsOn = []) => ({ op: 'put-task', phase: tail.id,
  task: { ...tail.tasks[0], id: name, role: name, action }, dependsOn: dependsOn.map(from => ({ from, to: name })) });
const proposal = { version: 'TaskPlanPatch/v1', baseSha256: base.sha256, checkpoint: 'intake', operations: [
  add('counterexample', 'solve'), add('arbiter', 'synthesize', ['review', 'counterexample']),
  { op: 'put-task', phase: tail.id, task: tail.tasks.find(task => task.id === tail.output), dependsOn: [{ from: 'arbiter', to: tail.output }] },
] };
const dynamic = await executeTaskPlan(base, { authority, modelTask, makeDriver, propose: ({ checkpoint, artifact }) => {
  if (checkpoint === 'intake') { assert(artifact.proposal); return proposal; }
  return proposal;
} });
assert.equal(dynamic.revisions, 1);
assert(dynamic.history[0].patch.admitted);
assert.equal(dynamic.history[1].patch.admitted, false);
assert(dynamic.history[1].evidence.trace.events.some(event => event.type === 'start' && event.node === 'arbiter'));
await executeTaskPlan(base, { authority, modelTask, replay: dynamic });
traces.push({ scenario: 'true-runtime-edit', plan: base, execution: dynamic });

const denied = [];
const unsafe = new Map([
  ['retroactive', [{ ...proposal.operations[0], phase: intro.id }]],
  ['cycle', [add('review', 'review', ['arbiter']), add('arbiter', 'synthesize', ['review'])]],
  ['unknown', [add('shadow', 'execute-unregistered')]],
]);
for (const [label, operations] of unsafe) {
  const execution = await executeTaskPlan(base, { authority, modelTask, makeDriver,
    propose: ({ checkpoint }) => checkpoint === 'intake' ? { ...proposal, operations } : null });
  assert.equal(execution.revisions, 0);
  assert.equal(execution.history[0].patch.admitted, false);
  assert.equal(execution.final, base.sha256);
  await executeTaskPlan(base, { authority, modelTask, replay: execution });
  denied.push({ label, reason: execution.history[0].patch.reason });
  traces.push({ scenario: label, plan: base, execution });
}

const layouts = [];
for (const widths of [[1, 1, 1], [1, 2], [2, 1], [3]]) {
  const graph = layoutGraph(widths);
  const plan = createTaskPlan({ id: graph.id, phases: [graphPhaseFrom(graph)] }, authority);
  for (const modelTask of tasks) {
    const execution = await executeTaskPlan(plan, { authority, modelTask, makeDriver: () => logicalDriver({
      duration: ({ node }) => ({ 'worker-1': 13, 'worker-2': 4, 'worker-3': 8, synthesis: 5, result: 1 })[node.id],
      result: ({ billable, compute, task }) => billable ? { answer: { proposal: oracle(task), confidence: 1 } } : compute(),
    }) });
    await executeTaskPlan(plan, { authority, modelTask, replay: execution });
    const trace = execution.history[0].evidence.trace;
    assert.equal(trace.result.calls, 4);
    assert.equal(trace.result.grade.success, true);
    layouts.push({ widths, task: modelTask.id, calls: trace.result.calls, latency: trace.result.latency, work: trace.result.work });
    traces.push({ scenario: graph.id, plan, execution });
  }
}
const files = ['bin/task-plan-study.mjs', 'src/task-plan.mjs', 'src/task-plan-design.mjs', 'src/graph-contract.mjs', 'src/graph-engine.mjs',
  'src/coordination-live-corpus.mjs', 'src/coordination-patterns.mjs', 'src/coordination-protocols.mjs', 'src/graph-fixtures.mjs', 'src/graph-corpus.mjs'];
const source = Object.fromEntries(await Promise.all(files.map(async file => [file,
  createHash('sha256').update(await readFile(new URL('../' + file, import.meta.url))).digest('hex')])));
const body = gzipSync(traces.map(row => JSON.stringify(row) + '\n').join(''));
const report = seal({ version: 'TaskPlanArchitectureStudy/v1', source, native, protocols, layouts, denied, validatedEpisodes: traces.length,
  dynamic: { original: base.sha256, adopted: dynamic.final, patches: dynamic.history.map(e => e.patch), run: dynamic.sha256 },
  archiveSha256: createHash('sha256').update(body).digest('hex') });
const json = JSON.stringify(report, null, 2) + '\n';
if (action === 'run') {
  await writeFile(join(out, 'offline-traces.jsonl.gz'), body, { flag: 'wx' });
  await writeFile(join(out, 'offline-report.json'), json, { flag: 'wx' });
} else {
  assert(body.equals(await readFile(join(out, 'offline-traces.jsonl.gz'))));
  assert.equal(await readFile(join(out, 'offline-report.json'), 'utf8'), json);
}
console.log(JSON.stringify({ operation: action, native: native.length, protocols: protocols.length, layouts: layouts.length,
  validatedEpisodes: traces.length, admittedRuntimeEdits: dynamic.revisions, report: report.sha256 }));
