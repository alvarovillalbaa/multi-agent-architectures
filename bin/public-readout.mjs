import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { digest, seal, unseal } from '../src/graph-contract.mjs';
import { scorePublicAnswer } from '../src/public-score-v2.mjs';

const paths = process.argv.slice(2);
assert(paths.length, 'Pass one or more replayed public benchmark archive directories');
const read = async file => JSON.parse(await readFile(file, 'utf8'));
const data = [];
for (const path of paths) {
  const plan = await read(join(path, 'plan.json'));
  const report = await read(join(path, 'report.json'));
  unseal(plan);
  unseal(report);
  assert.equal(report.planSha256, plan.sha256);
  const raw = await readFile(join(path, 'runs.jsonl'), 'utf8');
  const traces = new Map(raw.split('\n').filter(Boolean).map(JSON.parse).map(result => [result.id,result.trace]));
  const byId = new Map(plan.rows.map(row => [row.id, row]));
  const observations = report.observations.filter(item => item.status !== 'unrun').map(observation => {
    const trace = traces.get(observation.id);
    unseal(trace);
    assert.equal(trace.sha256, observation.traceSha256);
    const updated = scorePublicAnswer(byId.get(observation.row), trace.result.answer);
    return { ...observation, scoreV1: observation.success, success: updated.success, valid: updated.valid };
  });
  data.push({ report: report.sha256, plan: plan.sha256, observations });
}
const all = data.flatMap(entry => entry.observations);
assert.equal(new Set(all.map(row => row.id)).size, all.length, 'A trial appeared in more than one archive');
const sums = Object.values(Object.groupBy(all, row => row.suite + '/' + row.arm)).map(rows => {
  const sorted = rows.map(row => row.latencyMs).sort((a,b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const p50 = sorted.length % 2 ? sorted[middle] : (sorted[middle-1] + sorted[middle]) / 2;
  return { suite: rows[0].suite, arm: rows[0].arm, trials: rows.length, solved: rows.filter(row => row.success).length,
    solvedV1: rows.filter(row => row.scoreV1).length, formatted: rows.filter(row => row.valid).length,
    failedRuntime: rows.filter(row => row.status === 'error').length, medianMs: p50,
    calls: rows.reduce((sum,row) => sum + row.calls, 0), outputTokens: rows.reduce((sum,row) => sum + row.outputTokens, 0),
    costMicrousd: rows.reduce((sum,row) => sum + row.costMicrousd, 0),
    pendingMicrousd: rows.reduce((sum,row) => sum + row.pendingMicrousd, 0) };
});

function signTest(wins, losses) {
  const n = wins + losses;
  if (!n) return 1;
  let total = 0, permutations = 1;
  for (let k = 0; k <= Math.min(wins,losses); k++) {
    total += permutations;
    permutations *= (n - k) / (k + 1);
  }
  return Math.min(1, 2 * total / 2 ** n);
}
const comparisons = sums.filter(row => row.arm !== 'direct-long').flatMap(row => {
  const baseline = all.filter(test => test.suite === row.suite && test.arm === 'direct-long');
  if (!baseline.length) return [];
  const arms = all.filter(item => item.suite === row.suite && item.arm === row.arm);
  const paired = baseline.flatMap(control => {
    const experiment = arms.find(candidate => candidate.row === control.row);
    return experiment ? [{ row: control.row, direct: control.success, experiment: experiment.success }] : [];
  });
  const wins = paired.filter(item => item.experiment && !item.direct).length;
  const losses = paired.filter(item => !item.experiment && item.direct).length;
  return [{ suite: row.suite, arm: row.arm, reference: 'direct-long', matched: paired.length, wins, losses,
    gatedDelta: paired.length ? (wins - losses) / paired.length : null, exactTwoSidedP: signTest(wins,losses), paired }];
});
console.log(JSON.stringify(seal({ version: 'PublicBenchmarkReadout/v2',
  source: data.map(({ report, plan }) => ({ report, plan })), observationSha256: digest(all), groups: sums, comparisons }), null, 2));
