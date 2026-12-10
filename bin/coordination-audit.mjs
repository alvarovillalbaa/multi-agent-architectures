import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { registry, structuralKey } from '../src/graph-catalog.mjs';
import { digest, seal } from '../src/graph-contract.mjs';
import { makeCorpus, strata } from '../src/graph-corpus.mjs';
import { executeGraph, replayGraph } from '../src/graph-engine.mjs';
import { fixtureDriver } from '../src/graph-fixtures.mjs';
import { coordinationPatterns, coveredAliases } from '../src/coordination-patterns.mjs';
import { coordinationProtocols, executeProtocol } from '../src/coordination-protocols.mjs';

const [action, out] = process.argv.slice(2);
if (!out || !['run', 'verify'].includes(action)) throw new Error('Usage: node bin/coordination-audit.mjs run|verify <archive-directory>');

function witnessDriver(pattern) {
  const driver = fixtureDriver(pattern.fixture ?? 'perfect');
  return { ...driver, start(context) {
    const handle = driver.start(context);
    const { id } = context.node;
    return {
      t: pattern.duration?.[id] === undefined ? handle.t : context.clock + pattern.duration[id],
      resolve: async () => {
        if (context.request.attempt <= (pattern.faults?.[id] ?? 0)) return { error: 'injected-known-failure' };
        if (pattern.incorrect?.includes(id)) return { answer: { proposal: ['invalid'], confidence: 0.1 } };
        const output = await handle.resolve();
        if (id === pattern.marker) return { ...output, answer: { ...output.answer, proposal: [...output.answer.proposal, 'PRIVATE-MARKER'] } };
        return output;
      },
    };
  } };
}

const tasks = strata.flatMap(stratum => makeCorpus().tasks.filter(task => task.stratum === stratum && task.split === 'holdout').slice(8, 10));
assert.equal(tasks.length, 6);
const nativeSpecs = coordinationPatterns.map(({ witness, graph, ...row }) => {
  const agents = new Set(graph.nodes.filter(node => node.kind === 'agent').map(node => node.role));
  assert(agents.size >= 2, row.id);
  return { ...row, agents: agents.size, mechanismSha256: structuralKey({ ...graph, limits: coordinationPatterns[0].graph.limits }), graph: seal(graph) };
});
assert.equal(new Set(nativeSpecs.map(item => item.mechanismSha256)).size, nativeSpecs.length, 'Duplicate normalized graph mechanism');
const protocolSpecs = coordinationProtocols.map(({ run, witness, ...row }) => row);
const ids = [...nativeSpecs, ...protocolSpecs].map(row => row.id);
assert.equal(new Set(ids).size, ids.length);
assert(ids.length >= 50);
assert(Object.entries(coveredAliases).every(([alias, target]) => !ids.includes(alias) && ids.includes(target)));
const controls = Object.values(registry).filter(item => !ids.includes(item.id) && !Object.hasOwn(coveredAliases, item.id));
assert(controls.every(item => new Set(item.nodes.filter(node => node.kind === 'agent').map(node => node.role)).size < 2));

const experimentFiles = ['bin/coordination-audit.mjs', 'src/coordination-patterns.mjs', 'src/coordination-protocols.mjs',
  'src/graph-catalog.mjs', 'src/graph-contract.mjs', 'src/graph-engine.mjs', 'src/graph-corpus.mjs', 'src/graph-fixtures.mjs', 'package-lock.json'];
const sources = Object.fromEntries(await Promise.all(experimentFiles.map(async path => [path,
  createHash('sha256').update(await readFile(new URL('../' + path, import.meta.url))).digest('hex')])));
const manifest = seal({ version: 'CoordinationMechanismManifest/v1', sources, native: nativeSpecs, protocols: protocolSpecs,
  aliases: coveredAliases, controls: controls.map(item => item.id), tasks, evidence: 'synthetic local fixtures and bounded protocol simulations' });
if (action === 'run') await mkdir(out, { mode: 0o700 });
const save = async (path, data) => {
  const encoded = Buffer.isBuffer(data) ? data : Buffer.from(JSON.stringify(data, null, 2) + '\n');
  if (action === 'verify') assert(encoded.equals(await readFile(join(out, path))), `Archive mismatch: ${path}`);
  else await writeFile(join(out, path), encoded, { mode: 0o600, flag: 'wx' });
};
await save('manifest.json', manifest);

const archived = [];
const rows = [];
for (const [index, pattern] of coordinationPatterns.entries()) {
  const { graph } = nativeSpecs[index];
  const witnessTask = tasks.find(task => task.stratum === (pattern.stratum ?? 'instruction'));
  const applicable = tasks.filter(task => !pattern.stratum || task.stratum === pattern.stratum);
  const scenarios = [{ label: 'witness', task: witnessTask, driver: witnessDriver(pattern) },
    ...applicable.map(task => ({ label: 'common-fixture', task, driver: fixtureDriver() }))];
  let probe;
  let completed = 0, success = 0;
  for (const { label, task, driver } of scenarios) {
    const trial = seal({ version: 'TrialManifest/v1', id: digest([graph.sha256, task.sha256, label]), level: 'full', repetition: 0,
      task, taskSha256: task.sha256, architectureSha256: graph.sha256, simulatedHuman: 'approve', episodeCapMicrousd: 0, requestCapMicrousd: 0 });
    const trace = await executeGraph(graph, trial, driver);
    await replayGraph(graph, trial, trace);
    archived.push({ pattern: pattern.id, scenario: label, trial: trial.id, trace });
    if (label === 'witness') {
      assert(pattern.witness(trace), `Missing behavioral witness: ${pattern.id}`);
      probe = trace.sha256;
    } else {
      completed += Number(trace.result.status === 'completed');
      success += Number(trace.result.grade.success);
    }
  }
  rows.push({ id: pattern.id, title: pattern.title, family: pattern.family, implementation: 'native-graph',
    witness: probe, fixtureTrials: applicable.length, completed, success, providerCalls: 0 });
}

for (const pattern of coordinationProtocols) {
  const trials = [false, true].map(perturbation => {
    const trace = executeProtocol(pattern, perturbation);
    assert(new Set(trace.events.map(event => event.by)).size >= 2, `Insufficient participating actors: ${pattern.id}`);
    assert(pattern.witness(trace, perturbation), `Missing protocol witness: ${pattern.id} (${perturbation})`);
    assert.deepEqual(executeProtocol(pattern, perturbation), trace, `Protocol replay differs: ${pattern.id}`);
    archived.push({ pattern: pattern.id, scenario: perturbation ? 'perturbed' : 'nominal', trace });
    return trace.sha256;
  });
  rows.push({ id: pattern.id, title: pattern.title, family: pattern.family, implementation: 'protocol-simulation',
    nominalWitness: trials[0], perturbedWitness: trials[1], providerCalls: 0 });
}
const compressed = gzipSync(archived.map(row => JSON.stringify(row) + '\n').join(''));
await save('traces.jsonl.gz', compressed);
const report = seal({ version: 'CoordinationMechanismAudit/v1', manifest: manifest.sha256, patterns: rows.length,
  nativeGraphs: nativeSpecs.length, protocolSimulations: protocolSpecs.length, fixtureComparisons: rows.reduce((sum, row) => sum + (row.fixtureTrials ?? 0), 0),
  nativeWitnesses: nativeSpecs.length, protocolScenarios: protocolSpecs.length * 2, offlineEpisodes: archived.length,
  providerCalls: 0, archiveSha256: createHash('sha256').update(compressed).digest('hex'), rows });
await save('report.json', report);
console.log(JSON.stringify({ operation: action, patterns: report.patterns, nativeGraphs: report.nativeGraphs,
  protocolSimulations: report.protocolSimulations, offlineEpisodes: report.offlineEpisodes, report: report.sha256 }));
