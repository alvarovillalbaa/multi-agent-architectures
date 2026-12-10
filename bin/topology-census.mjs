import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { digest, seal } from '../src/graph-contract.mjs';
import { registry } from '../src/graph-catalog.mjs';
import { makeCorpus, strata } from '../src/graph-corpus.mjs';
import { executeGraph, replayGraph } from '../src/graph-engine.mjs';
import { fixtureDriver } from '../src/graph-fixtures.mjs';
import { compileTopology, enumerateTopologies, topology } from '../src/topology-space.mjs';

const [command, out] = process.argv.slice(2);
if (!out || !['run', 'verify'].includes(command)) throw new Error('Usage: node bin/topology-census.mjs run|verify <archive-directory>');
const read = file => readFile(join(out, file), 'utf8');
const write = (file, data) => writeFile(join(out, file), data, { flag: 'wx', mode: 0o600 });
const toJson = data => JSON.stringify(data, null, 2) + '\n';

function actorsWithFault(graph, scenario) {
  const driver = fixtureDriver();
  const first = graph.nodes.find(node => node.kind === 'agent')?.id;
  return { ...driver, start(context) {
    const handle = driver.start(context);
    if (scenario !== 'first-agent-fault' || first !== context.node.id || context.request.attempt !== 1) return handle;
    return { t: handle.t, resolve: () => ({ error: 'scenario-agent-unavailable' }) };
  } };
}

function expandedProfiles(shapes) {
  const anchors = [[3, []], [3, [[0, 1], [1, 2]]], [3, [[0, 2], [1, 2]]], [3, [[0, 1], [1, 2], [2, 0]]],
    [4, [[0, 1], [0, 2], [1, 3], [2, 3]]], [4, [[0, 1], [1, 0], [1, 2], [2, 3]]],
    [5, [[0, 1], [0, 2], [1, 3], [2, 3], [3, 4]]]];
  const profiles = {
    serial: { concurrency: 1 }, early: { join: 'any', aggregate: 'first' },
    quorum: { join: 'quorum' }, readIsolation: { visibility: 'partitioned' },
    specialized: { roles: 'specialized', visibility: 'partitioned', tools: 'role', skills: 'role' },
    sharedTools: { tools: 'shared', skills: 'shared' }, board: { memory: 'board' },
    noMessages: { messages: 'none' }, team: { memory: 'team' }, synthesis: { aggregate: 'synthesize' },
  };
  const known = new Set(shapes.map(shape => shape.id));
  return anchors.flatMap(([size, edges]) => {
    const shape = topology(size, edges);
    assert(known.has(shape.id));
    return Object.entries(profiles).map(([name, profile]) => ({ source: `profile-${name}`, shape: shape.id, graph: compileTopology(shape, profile) }));
  });
}

const shapes = enumerateTopologies();
assert.deepEqual([1, 2, 3, 4, 5].map(size => shapes.filter(shape => shape.size === size).length), [1, 3, 16, 218, 302]);
assert.deepEqual([1, 2, 3, 4, 5].map(size => shapes.filter(shape => shape.size === size && !shape.cyclic).length), [1, 2, 6, 31, 302]);
const graphs = [...shapes.map(shape => ({ source: 'enumeration', shape: shape.id, graph: compileTopology(shape) })),
  ...expandedProfiles(shapes), ...Object.values(registry).map(graph => ({ source: 'reference-library', shape: null, graph }))];
const tasks = strata.flatMap(stratum => makeCorpus().tasks.filter(task => task.split === 'holdout' && task.stratum === stratum).slice(1, 5));
const scenarios = ['normal', 'first-agent-fault'];
const files = ['bin/topology-census.mjs', 'src/topology-space.mjs', 'src/graph-contract.mjs', 'src/graph-catalog.mjs',
  'src/graph-corpus.mjs', 'src/graph-engine.mjs', 'src/graph-fixtures.mjs', 'package-lock.json'];
const sources = Object.fromEntries(await Promise.all(files.map(async file => [file,
  createHash('sha256').update(await readFile(new URL('../' + file, import.meta.url))).digest('hex')])));
const manifest = seal({ version: 'TopologyCensus/v1', sources, shapes, tasks, scenarios, designs: graphs.map(record => ({ ...record, graph: seal(record.graph) })) });
if (command === 'run') {
  await mkdir(out, { mode: 0o700 });
  await write('manifest.json', toJson(manifest));
} else assert.equal(await read('manifest.json'), toJson(manifest), 'Census manifest mismatch');

const rows = [];
const metrics = new Map();
for (const design of manifest.designs) {
  const { graph, shape, source } = design;
  for (const task of tasks) for (const scenario of scenarios) {
    const trial = seal({ version: 'TrialManifest/v1', id: digest([graph.sha256, task.sha256, scenario]), repetition: 0,
      level: 'full', task, taskSha256: task.sha256, architectureSha256: graph.sha256, simulatedHuman: 'approve',
      episodeCapMicrousd: 0, requestCapMicrousd: 0 });
    const trace = await executeGraph(graph, trial, actorsWithFault(graph, scenario));
    if (task === tasks[0] && scenario === 'normal') await replayGraph(graph, trial, trace);
    const { status, latency, work, calls, messages, grade } = trace.result;
    const row = { arm: graph.id, shape, source, scenario, task: task.id, stratum: task.stratum,
      status, latency, work, calls, messages, success: grade.success, quality: grade.quality,
      critical: grade.critical, trial: trial.id, traceSha256: trace.sha256, pathSha256: trace.shapeSha256,
      actorFaults: trace.events.filter(event => event.type === 'failure' && event.reason === 'scenario-agent-unavailable').length };
    rows.push(row);
    for (const group of [source, source === 'enumeration' ? `${graph.family}-${graph.nodes.filter(n => n.kind === 'agent').length}` : graph.id]) {
      const key = `${group}/${scenario}`;
      const tally = metrics.get(key) ?? { group, scenario, trials: 0, completed: 0, successes: 0, critical: 0,
        totalQuality: 0, totalLatency: 0, totalWork: 0, totalCalls: 0, totalMessages: 0, actorFaults: 0 };
      tally.trials++;
      tally.completed += Number(status === 'completed');
      tally.successes += Number(row.success);
      tally.critical += Number(row.critical);
      tally.totalQuality += row.quality;
      tally.totalLatency += latency;
      tally.totalWork += work;
      tally.totalCalls += calls;
      tally.totalMessages += messages;
      tally.actorFaults += row.actorFaults;
      metrics.set(key, tally);
    }
  }
}
const results = rows.map(row => JSON.stringify(row)).join('\n') + '\n';
const table = [...metrics.values()].sort((a, b) => a.group.localeCompare(b.group) || a.scenario.localeCompare(b.scenario));
const report = seal({ version: 'TopologyCensusReport/v1', manifest: manifest.sha256, topologies: shapes.length,
  acyclic: shapes.filter(shape => !shape.cyclic).length, cyclic: shapes.filter(shape => shape.cyclic).length,
  designCount: graphs.length, trialCount: rows.length, nativeReplays: graphs.length,
  resultSha256: createHash('sha256').update(results).digest('hex'), table });
if (command === 'run') {
  await write('results.jsonl', results);
  await write('report.json', toJson(report));
} else {
  assert.equal(await read('results.jsonl'), results, 'Census outcomes mismatch');
  assert.equal(await read('report.json'), toJson(report), 'Census report mismatch');
}
console.log(JSON.stringify({ operation: command, manifest: manifest.sha256, report: report.sha256, topologies: report.topologies,
  designs: report.designCount, trials: report.trialCount, nativeReplays: report.nativeReplays }));
