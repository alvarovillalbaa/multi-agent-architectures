import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, statfs, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { coordinationPatterns } from '../src/coordination-patterns.mjs';
import { coordinationCorpus } from '../src/coordination-live-corpus.mjs';
import { registry } from '../src/graph-catalog.mjs';
import { digest, seal, unseal, validateSpec } from '../src/graph-contract.mjs';
import { executeGraph, realtimeDriver, replayGraph } from '../src/graph-engine.mjs';
import { Ledger } from '../src/graph-ledger.mjs';
import { inputLimit, inspectProvider, liveRunner, models, quote } from '../src/graph-live.mjs';
import { criterion, randomized, verifyCalibration } from '../src/graph-plan.mjs';
import { analyze, formatReport } from '../src/graph-report.mjs';
import { compilePhase, graphPhaseFrom } from '../src/task-plan.mjs';
import { layoutGraph } from '../src/task-plan-design.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const { values, positionals: [operation] } = parseArgs({ allowPositionals: true, options: {
  out: { type: 'string' }, input: { type: 'string' }, calibration: { type: 'string' }, 'calibration-plan': { type: 'string' },
  ledger: { type: 'string' }, budget: { type: 'string' }, 'admission-budget': { type: 'string' }, live: { type: 'boolean' },
} });
const need = key => { if (!values[key]) throw new Error('Provide --' + key); return values[key]; };
const out = need('out');
const read = async path => JSON.parse(await readFile(path, 'utf8'));
const readLines = async path => (await readFile(path, 'utf8')).split('\n').filter(Boolean).map(JSON.parse);
const json = value => JSON.stringify(value, null, 2) + '\n';
const lines = values => values.map(value => JSON.stringify(value) + '\n').join('');
const now = () => new Date().toISOString();
const write = async (path, data) => {
  try { await writeFile(path, data, { mode: 0o600, flag: 'wx' }); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    assert.equal(await readFile(path, 'utf8'), data, `Archive already exists with different bytes at ${path}`);
  }
};
const provider = 'gateway';
const model = models.gateway[0];
const gatewayBackend = 'google';
const maxOutput = 2048;
const jobs = 4;
const corpus = coordinationCorpus();
const controls = ['direct', 'single-tools', 'single-review'];
const price = quote(provider, model, inputLimit, maxOutput, true);
const limits = Object.fromEntries(coordinationPatterns.filter(pattern => pattern.stratum).map(pattern => [pattern.id, pattern.stratum]));

function payableCap(graph) {
  return unseal(graph).nodes.reduce((total, node) => {
    if (node.kind !== 'agent' && !(node.kind === 'decision' && node.policy === 'model')) return total;
    return total + node.repeat * (node.retry ? 2 : 1) * (node.tools.includes('facts') ? 2 : 1) * price;
  }, 0);
}

function schedule(plan) {
  const tasks = randomized(corpus.tasks.filter(task => task.split === (plan.phase === 'confirmation' ? 'holdout' : 'development')),
    [`coordination-${plan.phase}`, 68120]);
  return tasks.flatMap((task, block) => {
    const arms = plan.arms.filter(arm => !limits[arm] || limits[arm] === task.stratum);
    // Interleave labelled controls with candidates. Bundles cap simultaneous liabilities, not correctness comparisons.
    return randomized(arms, [task.seed, block]).map((arm, position) => seal({ version: 'TrialManifest/v1',
      id: digest([plan.cycle, plan.phase, task.sha256, plan.graphs[arm].sha256]), cycle: plan.cycle, phase: plan.phase,
      provider, model, gatewayBackend, arm, block, position, repetition: 0, task, taskSha256: task.sha256,
      architectureSha256: plan.graphs[arm].sha256, outputTokens: maxOutput, inputTokens: inputLimit,
      episodeCapMicrousd: plan.estimate.appliedCaps[arm], requestCapMicrousd: price, simulatedHuman: 'approve' }));
  });
}

function check(plan) {
  unseal(plan);
  assert.equal(plan.version, 'CoordinationProviderStudy/v1');
  assert.deepEqual([plan.provider, plan.model, plan.gatewayBackend, plan.conditions.jobs],
    [provider, model, gatewayBackend, plan.study === 'stage-width' ? 2 : jobs]);
  assert.equal(plan.corpusSha256, corpus.sha256);
  assert.deepEqual(plan.criterion, criterion);
  assert(['exploration', 'confirmation'].includes(plan.phase));
  assert(Number.isSafeInteger(plan.phaseBudgetMicrousd) && plan.phaseBudgetMicrousd > 0 && plan.phaseBudgetMicrousd <= plan.envelope.gateway);
  if (plan.phase === 'confirmation') {
    unseal(plan.selection);
    assert(plan.selection.finalist && plan.arms.includes(plan.selection.finalist) && plan.arms.every(arm => !limits[arm]));
  }
  assert.equal(new Set(plan.arms).size, plan.arms.length);
  for (const arm of plan.arms) {
    const graph = plan.graphs[arm];
    validateSpec(unseal(graph));
    assert.equal(arm, graph.id);
    assert.equal(plan.estimate.appliedCaps[arm], payableCap(graph));
  }
  assert.deepEqual(plan.trials, schedule(plan));
}

async function reconstruction(plan, traces, receipts) {
  const trials = new Map(plan.trials.map(trial => [trial.id, trial]));
  assert.equal(new Set(traces.map(trace => trace.id)).size, traces.length);
  for (const trace of traces) {
    const trial = trials.get(trace.id);
    assert(trial, 'Unknown trace identity');
    await replayGraph(plan.graphs[trial.arm], trial, trace);
  }
  const dispatch = new Set();
  for (const receipt of receipts) {
    assert(trials.has(receipt.trial) && !dispatch.has(receipt.id));
    dispatch.add(receipt.id);
  }
  return analyze(plan, traces, receipts);
}

async function calibrationMatches(plan, ledger) {
  for (const [path, expected] of Object.entries(plan.source.files)) {
    assert.equal(createHash('sha256').update(await readFile(join(root, path))).digest('hex'), expected, path);
  }
  const receipt = verifyCalibration({ ...plan, corpusSha256: plan.calibration.corpusSha256 });
  const trials = ledger.rows(receipt.planSha256);
  assert.equal(trials.length, receipt.calibrationTrials);
  assert(trials.every(trial => trial.ended && trial.trace && trial.cycle === plan.cycle));
  assert.equal(digest(ledger.calls(receipt.planSha256)), receipt.receiptSha256);
  assert.equal(digest(trials.map(trial => JSON.parse(trial.trace).sha256)), receipt.traceSha256);
}

function dollars(value) {
  assert(/^\d{1,2}(\.\d{1,6})?$/.test(value), 'Use USD with at most six fractional digits');
  const [whole, cents = ''] = value.split('.');
  return Number(whole) * 1_000_000 + Number(cents.padEnd(6, '0'));
}

if (operation === 'breadth-plan' || operation === 'confirmation-plan' || operation === 'layout-plan') {
  const cal = await read(need('calibration-plan'));
  const calibration = await read(need('calibration'));
  unseal(cal);
  unseal(calibration);
  assert.equal(cal.sha256, calibration.planSha256);
  assert.equal(cal.envelope.gateway, 8_000_000);
  const confirmation = operation === 'confirmation-plan';
  const layout = operation === 'layout-plan';
  const phase = confirmation ? 'confirmation' : 'exploration';
  let arms, graphs, selection = null;
  if (confirmation) {
    const input = need('input');
    const prior = await read(join(input, 'plan.json'));
    check(prior);
    assert.equal(prior.phase, 'exploration');
    const traces = await readLines(join(input, 'runs.jsonl'));
    const receipts = await readLines(join(input, 'receipts.jsonl'));
    const report = await reconstruction(prior, traces, receipts);
    assert.deepEqual(report, await read(join(input, 'report.json')));
    const completeBlocks = [...Map.groupBy(report.observations, row => row.block)].filter(([, rows]) =>
      rows.every(row => row.status !== 'unmeasured')).map(([block]) => block);
    const matched = report.observations.filter(row => completeBlocks.includes(row.block));
    assert.deepEqual([...new Set(matched.map(row => row.stratum))].sort(), ['goal', 'instruction', 'judge'], 'Selection must include a complete block in each stratum');
    const byId = new Map(traces.map(trace => [trace.id, trace]));
    const distinctActors = row => {
      const agents = new Map(prior.graphs[row.arm].nodes.filter(node => node.kind === 'agent').map(node => [node.id, node.role]));
      return new Set(byId.get(row.id).events.flatMap(event => event.type === 'start' && agents.has(event.node) ? [agents.get(event.node)] : [])).size;
    };
    // Family-specific arms stay in the breadth report. Confirmation uses a single candidate on all three strata.
    const ranking = [...Map.groupBy(matched, row => row.arm)].filter(([arm, rows]) =>
      ![...controls, ...Object.keys(limits)].includes(arm) && rows.every(row => !row.pendingMicrousd)).map(([arm, rows]) => ({ arm,
      correct: rows.filter(row => row.grade.success).length, critical: rows.filter(row => row.grade.critical).length,
      costMicrousd: rows.reduce((sum, row) => sum + row.costMicrousd, 0), worstMs: Math.max(...rows.map(row => row.latency)),
      activeTrials: rows.filter(row => distinctActors(row) >= 2).length, trials: rows.length,
    })).sort((a, b) => b.correct - a.correct || a.critical - b.critical || a.costMicrousd - b.costMicrousd || a.worstMs - b.worstMs || a.arm.localeCompare(b.arm));
    const finalist = ranking.find(row => row.activeTrials === row.trials);
    const standby = ranking.find(row => ['cold-failover', 'retry-before-fallback'].includes(row.arm) && row.activeTrials < row.trials);
    assert(finalist, 'No fully measured active multi-agent candidate is eligible for confirmation');
    selection = seal({ version: 'CoordinationSelection/v1', finalist: finalist.arm, standby: standby?.arm ?? null, bestControl: 'direct', control: 'single-review',
      developmentPlanSha256: prior.sha256, developmentReportSha256: digest(report),
      completeBlocks, ranking });
    arms = ['direct', 'single-review', selection.finalist, ...(selection.standby ? [selection.standby] : [])];
    graphs = Object.fromEntries(arms.map(arm => [arm, prior.graphs[arm]]));
  } else if (layout) {
    const stages = [[1, 1, 1], [1, 2], [2, 1], [3]].map(widths => compilePhase(graphPhaseFrom(layoutGraph(widths))));
    graphs = Object.fromEntries(stages.map(graph => [graph.id, graph]));
    arms = Object.keys(graphs);
  } else {
    graphs = Object.fromEntries([...controls.map(id => [id, seal(registry[id])]), ...coordinationPatterns.map(pattern => [pattern.id, seal(pattern.graph)])]);
    arms = Object.keys(graphs);
  }
  const plan = { version: 'CoordinationProviderStudy/v1', provider, model, gatewayBackend, phase, cycle: cal.cycle, source: cal.source,
    calibration, envelope: cal.envelope, corpusSha256: corpus.sha256, arms, graphs, selection, criterion,
    phaseBudgetMicrousd: dollars(need('budget')), experiment: 'matched-variable-architecture-cost', level: 'full',
    conditions: { repetitions: 1, jobs: layout ? 2 : jobs, outputTokens: maxOutput },
    ...(layout ? { study: 'stage-width' } : {}),
    estimate: { appliedCaps: Object.fromEntries(arms.map(arm => [arm, payableCap(graphs[arm])])) } };
  const sealed = seal({ ...plan, trials: schedule(plan) });
  check(sealed);
  await write(out, json(sealed));
  console.log(JSON.stringify({ plan: sealed.sha256, arms: arms.length, trials: sealed.trials.length, phase, finalist: selection?.finalist }));
} else if (operation === 'run') {
  const plan = await read(need('input'));
  check(plan);
  assert.equal(dollars(need('budget')), plan.phaseBudgetMicrousd);
  const admissionBudget = values['admission-budget'] ? dollars(values['admission-budget']) : plan.phaseBudgetMicrousd;
  const batchSize = plan.conditions.jobs;
  assert(admissionBudget >= plan.phaseBudgetMicrousd && admissionBudget <= plan.envelope.gateway, 'Dispatch admission is outside the authorised envelope');
  const path = need('ledger');
  assert(isAbsolute(path) && relative(root, path).startsWith('../'), 'Use the shared ledger outside the source directory');
  const ledger = new Ledger(path);
  try {
    ledger.bind(plan.cycle, plan.envelope);
    await calibrationMatches(plan, ledger);
    await mkdir(out, { recursive: true, mode: 0o700 });
    await write(join(out, 'plan.json'), json(plan));
    if (plan.phase === 'confirmation') {
      const development = ledger.rows(plan.selection.developmentPlanSha256);
      assert(development.length && development.every(row => row.ended && row.trace && row.cycle === plan.cycle));
      ledger.confirm(plan.cycle, provider, model, plan.corpusSha256, plan.sha256);
    }
    const claimed = new Set(ledger.rows(plan.sha256).map(row => row.id));
    const queued = plan.trials.filter(trial => !claimed.has(trial.id));
    let stop = null;
    if (queued.length) {
      assert(values.live, 'Paid dispatch requires --live');
      const access = await inspectProvider(provider, model);
      const otherUnsettled = ledger.unsettled('arch-plan03-2026-12-03', provider);
      assert(access.accessible && access.creditsStatus === 200 && access.balanceMicrousd >=
        plan.envelope.gateway - ledger.liability(plan.cycle).reduce((sum, item) => sum + item.amount, 0) + ledger.unsettled(plan.cycle, provider) + otherUnsettled,
        'Available provider credit cannot cover the remaining envelope and unsettled reservations');
      const disk = await statfs(path);
      const preflight = seal({ checked: now(), access, queued: queued.length, otherUnsettled, admissionBudget,
        writableBytes: disk.bavail * disk.bsize });
      await write(join(out, `preflight-${preflight.sha256.slice(0, 16)}.json`), json(preflight));
    }
    const isFatal = receipt => ['provider-overrun', 'unmatched-backend', 'unverified-provider-receipt'].includes(receipt.note);
    async function run(trial) {
      if (!ledger.claim({ id: trial.id, cycle: trial.cycle, phase: trial.phase, provider, plan: plan.sha256,
        cap: trial.episodeCapMicrousd, started: now() })) return;
      const trace = await executeGraph(plan.graphs[trial.arm], trial, realtimeDriver(liveRunner(ledger, trial)), { epoch: now(),
        journal: event => ledger.append(trial.id, event) });
      ledger.finish(trial.id, trace, now());
    }
    const blocks = Map.groupBy(queued, trial => trial.block);
    for (const [block, trials] of blocks) {
      if (ledger.calls(plan.sha256).some(isFatal)) { stop = 'provider-receipt'; break; }
      const inFlightCap = trials.map(trial => trial.episodeCapMicrousd).sort((a, b) => b - a).slice(0, batchSize).reduce((a, b) => a + b, 0);
      const exposure = ledger.liability(plan.cycle);
      const used = exposure.reduce((sum, row) => sum + row.amount, 0);
      const phaseUsed = exposure.filter(item => item.phase === plan.phase).reduce((sum, item) => sum + item.amount, 0);
      if (used + inFlightCap > plan.envelope.total || phaseUsed + inFlightCap > admissionBudget) { stop = 'block-budget'; break; }
      for (let offset = 0; offset < trials.length; offset += batchSize) {
        if (ledger.calls(plan.sha256).some(isFatal)) { stop = 'provider-receipt'; break; }
        const disk = await statfs(path);
        if (disk.bavail * disk.bsize < 32 * 1024 * 1024) { stop = 'storage'; break; }
        const batch = trials.slice(offset, offset + batchSize);
        const current = ledger.liability(plan.cycle);
        const caps = batch.reduce((sum, trial) => sum + trial.episodeCapMicrousd, 0);
        if (caps + current.reduce((sum, row) => sum + row.amount, 0) > plan.envelope.total ||
            caps + current.filter(row => row.phase === plan.phase).reduce((sum, row) => sum + row.amount, 0) > admissionBudget) {
          stop = 'batch-budget'; break;
        }
        const finished = await Promise.allSettled(batch.map(run));
        for (const result of finished) if (result.status === 'rejected') throw result.reason;
      }
      console.log(JSON.stringify({ block, observed: ledger.rows(plan.sha256).filter(row => row.trace).length, stop }));
      if (stop) break;
    }
    const traces = ledger.rows(plan.sha256).filter(row => row.trace).map(row => JSON.parse(row.trace));
    const receipts = ledger.calls(plan.sha256);
    const report = await reconstruction(plan, traces, receipts);
    const summary = seal({ planned: plan.trials.length, traces: traces.length, pending: receipts.filter(row => row.status === 'pending').length,
      interrupted: ledger.partialEvents(plan.sha256).length, stop, liability: ledger.liability(plan.cycle) });
    const saved = traces.length === plan.trials.length ? out : join(out, `snapshot-${summary.sha256.slice(0, 16)}`);
    await mkdir(saved, { recursive: true, mode: 0o700 });
    await write(join(saved, 'plan.json'), json(plan));
    await write(join(saved, 'runs.jsonl'), lines(traces));
    await write(join(saved, 'receipts.jsonl'), lines(receipts));
    await write(join(saved, 'report.json'), json(report));
    await write(join(saved, 'report.md'), formatReport(report, plan));
    await write(join(saved, 'summary.json'), json(summary));
    console.log(JSON.stringify({ archive: saved, ...summary }));
  } finally { ledger.close(); }
} else if (operation === 'replay') {
  const plan = await read(join(out, 'plan.json'));
  check(plan);
  const report = await reconstruction(plan, await readLines(join(out, 'runs.jsonl')), await readLines(join(out, 'receipts.jsonl')));
  assert.equal(await readFile(join(out, 'report.json'), 'utf8'), json(report));
  console.log(JSON.stringify({ trials: report.observations.length, report: digest(report) }));
} else throw new Error('Use breadth-plan, confirmation-plan, layout-plan, run, or replay');
