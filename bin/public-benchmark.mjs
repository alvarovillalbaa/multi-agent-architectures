import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { choiceOperation, digest, seal, unseal } from '../src/graph-contract.mjs';
import { executeGraph, logicalDriver, realtimeDriver, replayGraph } from '../src/graph-engine.mjs';
import { Ledger } from '../src/graph-ledger.mjs';
import { inputLimit, inspectProvider, liveRunner, models, quote } from '../src/graph-live.mjs';
import { randomized } from '../src/graph-plan.mjs';
import { benchmarkOracle, benchmarkTask, gradeBenchmark } from '../src/public-benchmarks.mjs';
import { catalog, coreGraphs, makeTrial, pickRows, scopeFor, stageGraphs, summarize } from '../src/public-study.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = async file => JSON.parse(await readFile(file, 'utf8'));
const lines = values => values.map(value => JSON.stringify(value)).join('\n') + (values.length ? '\n' : '');
const readLines = async file => (await readFile(file, 'utf8')).split('\n').filter(Boolean).map(JSON.parse);
const sources = ['fixtures/public-benchmarks-v1.json', 'bin/public-benchmark.mjs', 'src/public-benchmarks.mjs',
  'src/public-study.mjs', 'src/graph-live.mjs', 'src/graph-engine.mjs', 'src/task-plan.mjs'];
const sourceHashes = async (files = sources) => Object.fromEntries(await Promise.all(files.map(async file =>
  [file, createHash('sha256').update(await readFile(join(root, file))).digest('hex')])));
const { values, positionals: [operation] } = parseArgs({ allowPositionals: true, options: {
  out: { type: 'string' }, study: { type: 'string' }, provider: { type: 'string' }, model: { type: 'string' },
  cycle: { type: 'string' }, budget: { type: 'string' }, ledger: { type: 'string' }, jobs: { type: 'string' },
  live: { type: 'boolean' }, headroom: { type: 'boolean' }, inherit: { type: 'string', multiple: true },
} });
const get = key => { assert(values[key], 'Provide --' + key); return values[key]; };
const out = get('out');
const now = () => new Date().toISOString();
const fresh = async (path, data) => {
  try { await writeFile(path, data, { mode: 0o600, flag: 'wx' }); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    assert.equal(await readFile(path, 'utf8'), data, `Archive contents differ for ${path}`);
  }
};
const json = value => JSON.stringify(value, null, 2) + '\n';

async function newPlan() {
  const study = get('study'), provider = get('provider'), cycle = get('cycle');
  assert(['pilot', 'main', 'breadth', 'width', 'challenge', 'coverage', 'hard-coverage', 'decisions', 'decisions-v2'].includes(study));
  assert(['gateway','openai','offline'].includes(provider));
  const model = provider === 'offline' ? 'scripted-oracle/v1' : values.model ?? models[provider][0];
  if (provider !== 'offline') assert(models[provider].includes(model), 'Invalid model for selected provider');
  const cap = provider === 'offline' ? 0 : Number(get('budget'));
  assert(Number.isSafeInteger(cap) && cap <= 30_000_000 && (provider === 'offline' || cap > 0),
    'Use a fixed cap in whole USD millionths');
  const envelope = { total: cap, gateway: provider === 'gateway' ? cap : 0, openai: provider === 'openai' ? cap : 0, offline: 0 };
  const fixture = await read(join(root, sources[0]));
  assert.equal(fixture.version, 'PublicBenchmarkRows/v1');
  const challengePath = 'fixtures/public-challenge-v1.json';
  const challenge = study === 'challenge';
  const priorRows = new Set(challenge ? ['pilot','breadth','main'].flatMap(cohort =>
    pickRows(fixture.rows, cohort).map(row => row.id)) : []);
  const rows = challenge ? [...(await read(join(root, challengePath))).rows,
    ...fixture.rows.filter(row => row.suite === 'boxoban' && !priorRows.has(row.id))] :
    pickRows(fixture.rows, study === 'decisions' ? 'breadth' : study === 'decisions-v2' ? 'width' : study);
  if (challenge) assert(rows.every(row => !priorRows.has(row.id)));
  const decisions = study.startsWith('decisions');
  const selectedGraphs = decisions ? { 'decisions-route': catalog['decisions-route'] } :
    ['breadth','coverage','hard-coverage'].includes(study) ? catalog : study === 'width' ? stageGraphs : challenge ?
    Object.fromEntries(['direct-long','solo-three','vote-three'].map(arm => [arm, coreGraphs[arm]])) : coreGraphs;
  const excluded = Object.entries(selectedGraphs).flatMap(([arm, graph]) => {
    const reason = scopeFor(graph, provider, model);
    return reason ? [{ arm, reason }] : [];
  });
  const graphs = Object.fromEntries(Object.entries(selectedGraphs).filter(([arm]) => !excluded.some(item => item.arm === arm)));
  const base = { version: 'PublicBenchmarkPlan/v1', study, provider, model, cycle,
    phase: study === 'main' || challenge ? 'confirmation' : study === 'coverage' || decisions ? 'calibration' : 'exploration',
    ...(provider === 'gateway' ? { gatewayBackend: 'google' } : {}),
    envelope, graphs, excluded, rows, sources: await sourceHashes(challenge ? [...sources, challengePath] : sources),
    ...(values.headroom ? { headroom: true } : {}) };
  const scheduled = randomized(rows, ['public', study, 'rows']).flatMap(row => randomized(Object.values(graphs), ['public', study, row.id])
    .map(graph => {
      const difficult = row.suite === 'arc' || row.suite === 'boxoban';
      const outputTokens = values.headroom && difficult ? (graph.id === 'direct-long' ? 12288 : 4096) :
        graph.id === 'direct-long' ? 3072 : study === 'breadth' ? 1536 : 1024;
      const cap = provider === 'offline' ? 0 : quote(provider, model, inputLimit, outputTokens, true);
      return makeTrial(base, row, graph, benchmarkTask(row), outputTokens, cap);
    }));
  const inherited = {};
  for (const dir of values.inherit ?? []) {
    const prior = await read(join(dir, 'plan.json'));
    unseal(prior);
    const results = await readLines(join(dir, 'runs.jsonl'));
    const receipts = await readLines(join(dir, 'receipts.jsonl'));
    const report = await verify(prior, results, receipts);
    assert.deepEqual(report, await read(join(dir, 'report.json')));
    const expected = new Map(prior.trials.map(trial => [trial.id, trial.sha256]));
    for (const trial of scheduled) {
      if (expected.get(trial.id) === trial.sha256 && results.some(result => result.id === trial.id)) {
        inherited[trial.id] = { planSha256: prior.sha256, reportSha256: report.sha256 };
      }
    }
  }
  const trials = scheduled.filter(trial => !Object.hasOwn(inherited, trial.id));
  assert(trials.length);
  return seal({ ...base, trials, ...(Object.keys(inherited).length ? { inherited } : {}) });
}

function actorContext(context) {
  const { node, request, task } = context;
  const question = request.facts.public.question;
  const instructions = node.kind === 'decision' ? '' : ' Use proposal exactly as specified below. Earlier proposals may be wrong. Check them against the problem before reusing them.';
  const readable = { public: { question: question + instructions } };
  return { ...context, request: { ...request, facts: readable }, task: { ...task, state: { public: task.state.public, left: {}, right: {} } } };
}

const scripted = row => logicalDriver({ duration: () => 1,
  result: context => {
    if (!context.billable) return context.compute();
    const { node } = context;
    if (node.kind === 'decision') return { choice: { operation: choiceOperation(node.action), key: node.choices[0] } };
    const oracle = row.suite === 'boxoban' ? { proposal: ['moves:URDL'], confidence: 1 } : benchmarkOracle(row);
    return { answer: oracle };
  } });

async function measured(plan, trial, ledger) {
  const row = plan.rows.find(row => row.id === trial.rowId);
  const graph = plan.graphs[trial.arm];
  const pending = new Set();
  const driver = ledger ? realtimeDriver(context => {
    const response = modelCall(actorContext(context));
    pending.add(response);
    void response.then(() => pending.delete(response), () => pending.delete(response));
    return response;
  }) : scripted(row);
  const modelCall = ledger ? liveRunner(ledger, trial) : null;
  const trace = await executeGraph(graph, trial, driver, ledger ? { journal: event => ledger.append(trial.id, event) } : {});
  await Promise.allSettled([...pending]);
  return { id: trial.id, trace, grade: gradeBenchmark(row, trace.result.answer) };
}

async function verify(plan, results, receipts) {
  const scheduled = new Map(plan.trials.map(trial => [trial.id, trial]));
  assert.equal(new Set(results.map(result => result.id)).size, results.length);
  assert.equal(new Set(receipts.map(receipt => receipt.id)).size, receipts.length);
  assert(receipts.every(receipt => scheduled.has(receipt.trial) && receipt.provider === plan.provider));
  for (const result of results) {
    const trial = scheduled.get(result.id);
    assert(trial, 'Unexpected trial in archive');
    const replay = await replayGraph(plan.graphs[trial.arm], trial, result.trace);
    assert.deepEqual(result.grade, gradeBenchmark(plan.rows.find(row => row.id === trial.rowId), replay.result.answer));
  }
  return summarize(plan, results, receipts);
}

async function archive(plan, results, receipts) {
  const report = await verify(plan, results, receipts);
  const dest = results.length === plan.trials.length ? out : join(out, 'partial-' + report.sha256.slice(0, 12));
  await mkdir(dest, { recursive: true, mode: 0o700 });
  await Promise.all([fresh(join(dest, 'plan.json'), json(plan)), fresh(join(dest, 'runs.jsonl'), lines(results)),
    fresh(join(dest, 'receipts.jsonl'), lines(receipts)), fresh(join(dest, 'report.json'), json(report))]);
  console.log(JSON.stringify({ plan: plan.sha256, report: report.sha256, scheduled: plan.trials.length,
    completed: results.length, requests: receipts.length, costMicrousd: receipts.reduce((sum,row) => sum + (row.actual ?? 0), 0),
    pending: receipts.filter(row => row.status === 'pending').length, out: dest }));
}

if (operation === 'design') {
  const plan = await newPlan();
  await mkdir(out, { recursive: true, mode: 0o700 });
  await fresh(join(out, 'plan.json'), json(plan));
  console.log(JSON.stringify({ plan: plan.sha256, tasks: plan.rows.length, arms: Object.keys(plan.graphs).length,
    trialCount: plan.trials.length, capMicrousd: plan.envelope.total, excluded: plan.excluded }));
} else if (operation === 'run' || operation === 'export') {
  const plan = await read(join(out, 'plan.json'));
  unseal(plan);
  if (operation === 'run') assert.deepEqual(await sourceHashes(Object.keys(plan.sources)), plan.sources);
  if (plan.provider === 'offline') {
    assert.equal(operation, 'run');
    const results = [];
    for (const trial of plan.trials) results.push(await measured(plan, trial, null));
    await archive(plan, results, []);
  } else {
    const path = get('ledger');
    assert(isAbsolute(path));
    const ledger = new Ledger(path);
    try {
      ledger.bind(plan.cycle, plan.envelope);
      if (operation === 'run') {
        assert(values.live, 'Paid benchmark requires --live');
        const access = await inspectProvider(plan.provider, plan.model);
        assert(access.accessible, 'The planned personal provider model is unavailable');
        let admission = plan.envelope.total;
        if (plan.provider === 'gateway') {
          const unsettled = ['coordination-benchmark-2026-12-04','arch-plan03-2026-12-03',plan.cycle]
            .reduce((sum, cycle) => sum + ledger.unsettled(cycle, plan.provider), 0);
          const used = ledger.liability(plan.cycle).reduce((sum, item) => sum + item.amount, 0);
          assert(access.balanceMicrousd > unsettled, 'Verified Gateway credit cannot cover unsettled reservations');
          admission = Math.min(admission, used + access.balanceMicrousd - unsettled);
        }
        const prior = new Set(ledger.rows(plan.sha256).map(row => row.id));
        const jobs = Number(values.jobs ?? 6);
        assert(Number.isInteger(jobs) && jobs >= 1 && jobs <= 24);
        const queue = plan.trials.filter(trial => !prior.has(trial.id));
        let next = 0, count = 0;
        const active = new Set();
        const claim = async trial => {
          while (true) {
            try {
              const liability = ledger.liability(plan.cycle).reduce((sum, item) => sum + item.amount, 0);
              if (trial.episodeCapMicrousd + liability > admission) throw new Error('Episode ceiling exceeds remaining funds');
              const accepted = ledger.claim({ id: trial.id, cycle: plan.cycle, phase: plan.phase,
                provider: plan.provider, plan: plan.sha256, cap: trial.episodeCapMicrousd, started: now() });
              if (!accepted) return false;
              const pending = measured(plan, trial, ledger).then(result => ledger.finish(trial.id, result, now()))
                .finally(() => active.delete(pending));
              active.add(pending);
              return pending.then(() => true);
            } catch (error) {
              if (error.message !== 'Episode ceiling exceeds remaining funds') throw error;
              if (!active.size) return false;
              // Concurrent trials may release unused reservations on completion.
              await Promise.race([...active].map(pending => pending.catch(() => {})));
            }
          }
        };
        const run = async () => {
          while (next < queue.length) {
            const trial = queue[next++];
            if (!await claim(trial)) continue;
            if (++count % 12 === 0) console.log(JSON.stringify({ progress: count, remaining: queue.length - next }));
          }
        };
        const workers = await Promise.allSettled(Array.from({ length: jobs }, run));
        for (const worker of workers) if (worker.status === 'rejected') console.error(String(worker.reason));
        await archive(plan, ledger.rows(plan.sha256).filter(row => row.ended).map(row => JSON.parse(row.trace)), ledger.calls(plan.sha256));
        if (workers.some(worker => worker.status === 'rejected')) process.exitCode = 1;
      } else {
        await archive(plan, ledger.rows(plan.sha256).filter(row => row.ended).map(row => JSON.parse(row.trace)), ledger.calls(plan.sha256));
      }
    } finally { ledger.close(); }
  }
} else if (operation === 'replay') {
  const plan = await read(join(out, 'plan.json'));
  unseal(plan);
  const results = await readLines(join(out, 'runs.jsonl'));
  const receipts = await readLines(join(out, 'receipts.jsonl'));
  const report = await verify(plan, results, receipts);
  assert.deepEqual(report, await read(join(out, 'report.json')));
  console.log(JSON.stringify({ replayed: results.length, report: report.sha256 }));
} else throw new Error('Use design, run, export, or replay');
