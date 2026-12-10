import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import { digest, seal } from '../src/graph-contract.mjs';
import { makeCorpus, strata } from '../src/graph-corpus.mjs';
import { executeGraph } from '../src/graph-engine.mjs';
import { fixtureDriver } from '../src/graph-fixtures.mjs';
import { compileTopology, enumerateTopologies } from '../src/topology-space.mjs';

const [action, directory] = process.argv.slice(2);
if (!directory || !['run', 'verify'].includes(action)) throw new Error('Usage: node bin/topology-five.mjs run|verify <archive-directory>');

const seats = [0, 1, 2, 3, 4];
const edges = seats.flatMap(from => seats.filter(to => to !== from).map(to => [from, to]));
const indices = new Map(edges.map(([from, to], index) => [from * 5 + to, index]));
function permutations(values) {
  return values.length ? values.flatMap(value => permutations(values.filter(other => other !== value)).map(tail => [value, ...tail])) : [[]];
}
function bitMasks(bits) {
  const mapped = new Uint32Array(2 ** bits.length);
  for (let mask = 1; mask < mapped.length; mask++) {
    const least = mask & -mask;
    mapped[mask] = mapped[mask ^ least] | bits[31 - Math.clz32(least)];
  }
  return mapped;
}

const maps = permutations(seats).map(order => {
  const bits = edges.map(([from, to]) => 1 << indices.get(order[from] * 5 + order[to]));
  return [bitMasks(bits.slice(0, 10)), bitMasks(bits.slice(10))];
});
const visited = new Uint8Array(2 ** edges.length);
const representatives = [];
for (let mask = 0; mask < visited.length; mask++) {
  if (visited[mask]) continue;
  // The first unseen mask in an orbit is its canonical representative.
  const low = mask & 1023;
  const high = mask >>> 10;
  for (const [left, right] of maps) visited[left[low] | right[high]] = 1;
  representatives.push({ id: `topology-5-${mask.toString(16)}`, size: 5, edges: edges.filter((_, i) => mask & (1 << i)) });
}
assert.equal(visited.reduce((total, seen) => total + seen, 0), 2 ** 20);
assert.equal(representatives.length, 9608);
const shapes = [...enumerateTopologies().filter(shape => shape.size < 5), ...representatives];
assert.equal(shapes.length, 9846);
const corpus = makeCorpus();
const tasks = strata.flatMap(stratum => corpus.tasks.filter(task => task.split === 'holdout' && task.stratum === stratum).slice(5, 7));
const scenarios = ['normal', 'first-agent-fault'];
const sourceFiles = ['bin/topology-five.mjs', 'src/topology-space.mjs', 'src/graph-contract.mjs', 'src/graph-corpus.mjs',
  'src/graph-fixtures.mjs', 'src/graph-engine.mjs', 'package-lock.json'];
const sources = Object.fromEntries(await Promise.all(sourceFiles.map(async path => [path,
  createHash('sha256').update(await readFile(new URL('../' + path, import.meta.url))).digest('hex')])));
const manifest = seal({ version: 'LooplessDirectedTopologyCensus/v1', sources, shapes, tasks, scenarios });
const path = name => join(directory, name);
const formatted = value => JSON.stringify(value, null, 2) + '\n';
if (action === 'run') {
  await mkdir(directory, { mode: 0o700 });
  await writeFile(path('manifest.json'), formatted(manifest), { flag: 'wx', mode: 0o600 });
} else assert.equal(await readFile(path('manifest.json'), 'utf8'), formatted(manifest));

const tallies = new Map();
const bytesHash = createHash('sha256');
let count = 0;
async function* rows() {
  for (const shape of shapes) {
    const graph = seal(compileTopology(shape));
    const cyclic = graph.family === 'bounded-feedback';
    const actor = graph.nodes.find(node => node.kind === 'agent').id;
    for (const task of tasks) for (const scenario of scenarios) {
      const trial = seal({ version: 'TrialManifest/v1', id: digest([graph.sha256, task.sha256, scenario]), repetition: 0,
        level: 'full', task, taskSha256: task.sha256, architectureSha256: graph.sha256, episodeCapMicrousd: 0, requestCapMicrousd: 0 });
      const driver = fixtureDriver();
      const { start } = driver;
      if (scenario === 'first-agent-fault') driver.start = ctx => {
        const handle = start(ctx);
        return ctx.node.id === actor ? { t: handle.t, resolve: () => ({ error: 'scenario-agent-unavailable' }) } : handle;
      };
      const trace = await executeGraph(graph, trial, driver);
      const { status, grade, calls, latency, messages } = trace.result;
      const row = { topology: shape.id, graphSha256: graph.sha256, task: task.id, stratum: task.stratum, scenario,
        status, success: grade.success, quality: grade.quality, critical: grade.critical, calls, latency, messages,
        traceSha256: trace.sha256 };
      const key = `${shape.size}/${cyclic ? 'cyclic' : 'acyclic'}/${scenario}`;
      const tally = tallies.get(key) ?? { size: shape.size, cyclic, scenario, trials: 0, completed: 0, successes: 0, critical: 0,
        totalCalls: 0, totalLatency: 0, totalMessages: 0 };
      tally.trials++;
      tally.completed += Number(status === 'completed');
      tally.successes += Number(grade.success);
      tally.critical += Number(grade.critical);
      tally.totalCalls += calls;
      tally.totalLatency += latency;
      tally.totalMessages += messages;
      tallies.set(key, tally);
      const line = JSON.stringify(row) + '\n';
      bytesHash.update(line);
      count++;
      yield line;
    }
  }
}

if (action === 'run') {
  await pipeline(rows(), createGzip(), createWriteStream(path('results.jsonl.gz'), { flags: 'wx', mode: 0o600 }));
} else {
  for await (const ignored of rows()) void ignored;
  const archived = createHash('sha256');
  await pipeline(createReadStream(path('results.jsonl.gz')), createGunzip(), async source => {
    for await (const chunk of source) archived.update(chunk);
  });
  assert.equal(archived.digest('hex'), bytesHash.copy().digest('hex'));
}
const report = seal({ version: 'LooplessDirectedTopologyReport/v1', manifest: manifest.sha256, architectures: shapes.length,
  representativeVertexCount: [1, 3, 16, 218, 9608], labeledFiveVertexGraphs: visited.length, trials: count,
  resultsHash: bytesHash.digest('hex'), groups: [...tallies.values()] });
assert.equal(count, shapes.length * tasks.length * scenarios.length);
if (action === 'run') await writeFile(path('report.json'), formatted(report), { flag: 'wx', mode: 0o600 });
else assert.equal(await readFile(path('report.json'), 'utf8'), formatted(report));
console.log(JSON.stringify({ operation: action, topologies: report.architectures, trials: report.trials, report: report.sha256 }));
