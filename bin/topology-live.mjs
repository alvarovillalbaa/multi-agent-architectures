import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { catalog, registry } from '../src/graph-catalog.mjs';
import { digest, seal, unseal, validateSpec } from '../src/graph-contract.mjs';
import { makeCorpus, strata } from '../src/graph-corpus.mjs';
import { executeGraph, realtimeDriver, replayGraph } from '../src/graph-engine.mjs';
import { Ledger } from '../src/graph-ledger.mjs';
import { inputLimit, inspectProvider, liveRunner, models, quote } from '../src/graph-live.mjs';
import { criterion, makePlan, randomized, validatePlan, verifyCalibration } from '../src/graph-plan.mjs';
import { architectureEnvelope } from '../src/graph-portfolio.mjs';
import { analyze, coverage, formatReport } from '../src/graph-report.mjs';
import { makeChallenge } from '../src/topology-challenge.mjs';
import { admitDesign, compileTopology, designFields, topology } from '../src/topology-space.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const { values, positionals: [operation] } = parseArgs({ allowPositionals: true, options: {
  out: { type: 'string' }, input: { type: 'string' }, designs: { type: 'string' }, portfolio: { type: 'string' },
  baseline: { type: 'string' },
  calibration: { type: 'string' }, ledger: { type: 'string' }, budget: { type: 'string' }, roster: { type: 'string' },
  max: { type: 'string' }, live: { type: 'boolean' },
} });
const need = key => { if (!values[key]) throw new Error('Provide --' + key); return values[key]; };
const parse = async path => JSON.parse(await readFile(path, 'utf8'));
const json = value => JSON.stringify(value, null, 2) + '\n';
const lines = values => values.map(value => JSON.stringify(value) + '\n').join('');
const readLines = async path => (await readFile(path, 'utf8')).split('\n').filter(Boolean).map(JSON.parse);
const write = (path, data) => writeFile(path, data, { mode: 0o600, flag: 'wx' });
async function writeIdentical(path, data) {
  try { await write(path, data); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    assert.equal(await readFile(path, 'utf8'), data, `Existing archive bytes differ in ${path}`);
  }
}
const now = () => new Date().toISOString();
const provider = 'gateway';
const model = models.gateway[0];
const gatewayBackend = 'google';
const corpus = makeCorpus();
const out = need('out');

async function sourceIdentity() {
  const paths = ['package.json', 'package-lock.json', 'bin/graph-bench.mjs', ...(await readdir(join(root, 'src')))
    .filter(name => /^graph-.*\.mjs$/.test(name)).map(name => 'src/' + name)].sort();
  const hashes = await Promise.all(paths.map(async path => [path,
    createHash('sha256').update(await readFile(join(root, path))).digest('hex')]));
  return seal({ commit: null, files: Object.fromEntries(hashes) });
}

const challengeCorpus = makeChallenge();
const diagnosticVersion = 'TopologyChallengeOutputDiagnostic/v1';
const taskSet = plan => plan.version === diagnosticVersion ? challengeCorpus.tasks.filter(task => task.stratum !== 'judge') : challengeCorpus.tasks;
function payableCap(graph, outputTokens) {
  return unseal(graph).nodes.reduce((total, node) => {
    if (node.kind !== 'agent' && !(node.kind === 'decision' && node.policy === 'model')) return total;
    assert(!node.tools.includes('facts') && !node.retry, 'Challenge keeps all evidence inline and allows no retries');
    return total + node.repeat * quote(provider, model, inputLimit, outputTokens, true);
  }, 0);
}

function challengeTrial(plan, task, arm, block) {
  const { outputTokens } = plan.conditions;
  const identity = [plan.cycle, plan.selection.sha256, task.sha256, arm];
  if (plan.version === diagnosticVersion) identity.push(plan.version, outputTokens, plan.baselinePlanSha256);
  return seal({ version: 'TrialManifest/v1', id: digest(identity),
    cycle: plan.cycle, phase: plan.phase, provider, model, gatewayBackend, arm, block, repetition: 0,
    task, taskSha256: task.sha256, architectureSha256: plan.graphs[arm].sha256, outputTokens,
    inputTokens: inputLimit, episodeCapMicrousd: plan.estimate.appliedCaps[arm], requestCapMicrousd: quote(provider, model, inputLimit, outputTokens, true) });
}

function challengeTrials(plan) {
  return randomized(taskSet(plan), 31702).flatMap((task, block) =>
    randomized(plan.arms, task.seed).map(arm => challengeTrial(plan, task, arm, block)));
}

function validateChallenge(plan) {
  unseal(plan);
  const selection = unseal(plan.selection);
  const diagnostic = plan.version === diagnosticVersion;
  assert(diagnostic || plan.version === 'TopologyChallengePlan/v1');
  assert.deepEqual([plan.phase, plan.conditions.outputTokens], diagnostic ? ['exploration', 2048] : ['confirmation', 1024]);
  if (diagnostic) assert(/^[0-9a-f]{64}$/.test(plan.baselinePlanSha256));
  assert.equal(plan.corpusSha256, challengeCorpus.sha256);
  assert.deepEqual(plan.arms, ['direct', 'single-review-inline', selection.finalist]);
  assert.equal(selection.control, 'single-review-inline');
  assert.deepEqual(plan.criterion, criterion);
  assert.deepEqual([plan.provider, plan.model, plan.gatewayBackend], [provider, model, gatewayBackend]);
  for (const arm of plan.arms) {
    const graph = plan.graphs[arm];
    validateSpec(unseal(graph));
    assert.equal(graph.id, arm);
    assert.equal(plan.estimate.appliedCaps[arm], payableCap(graph, plan.conditions.outputTokens));
  }
  assert.deepEqual(plan.trials, challengeTrials(plan));
  assert.equal(plan.estimate.totalCeiling, plan.trials.reduce((sum, trial) => sum + trial.episodeCapMicrousd, 0));
  assert(plan.estimate.totalCeiling <= plan.budgetMicrousd && plan.budgetMicrousd <= plan.envelope.gateway);
}

async function replayTraces(plan, traces) {
  const trials = new Map(plan.trials.map(trial => [trial.id, trial]));
  assert.equal(new Set(traces.map(trace => trace.id)).size, traces.length);
  for (const trace of traces) {
    const trial = trials.get(trace.id);
    assert(trial, 'Trace is outside its sealed plan');
    await replayGraph(plan.graphs[trial.arm], trial, trace);
  }
}

function tabular(rows) {
  const columns = [...new Set(rows.flatMap(row => Object.keys(row)))];
  const cell = value => value == null ? '' : '"' + String(value).replaceAll('"', '""') + '"';
  return [columns.join(','), ...rows.map(row => columns.map(key => cell(row[key])).join(','))].join('\n') + '\n';
}

function verifiedDesign(graph, trace) {
  if (trace.result.status !== 'completed') return { status: trace.result.reason };
  try { return { status: 'admitted', design: admitDesign(trace.result.answer.proposal) }; }
  catch { return { status: 'outside-grammar', proposal: trace.result.answer.proposal, graphSha256: graph.sha256 }; }
}

async function context() {
  const budgetText = need('budget');
  if (!/^\d{1,2}(\.\d{1,6})?$/.test(budgetText)) throw new Error('Use an explicit USD budget with at most six fractional digits');
  const [whole, cents = ''] = budgetText.split('.');
  const budgetMicrousd = Number(whole) * 1_000_000 + Number(cents.padEnd(6, '0'));
  const portfolio = await parse(need('portfolio'));
  const cycle = portfolio.cycle;
  const envelope = architectureEnvelope(portfolio, cycle);
  const calibration = await parse(need('calibration'));
  if (!budgetMicrousd || budgetMicrousd > envelope.gateway) throw new Error('Budget is outside the frozen Gateway envelope');
  return { phase: 'exploration', provider, model, gatewayBackend, cycle, envelope, budgetMicrousd,
    calibration, corpusSha256: corpus.sha256, source: await sourceIdentity() };
}

function verifiedCalibration(ledger, plan) {
  const calibration = verifyCalibration(plan);
  assert(calibration, 'Paid design requires calibration');
  const trials = ledger.rows(calibration.planSha256);
  assert.equal(trials.length, calibration.calibrationTrials);
  assert(trials.every(trial => trial.ended && trial.trace && trial.cycle === plan.cycle));
  assert.equal(digest(ledger.calls(calibration.planSha256)), calibration.receiptSha256);
  assert.equal(digest(trials.map(trial => JSON.parse(trial.trace).sha256)), calibration.traceSha256);
}

if (operation === 'design') {
  if (!values.live) throw new Error('Model design requires --live and an explicit budget');
  const ctx = await context();
  const path = need('ledger');
  if (!isAbsolute(path) || !relative(root, path).startsWith('../')) throw new Error('Use the fixed cycle ledger outside the source tree');
  const briefs = [
    ['instruction', 'Design a small agent graph to solve constrained itineraries with private input shards and a shared revision.'],
    ['goal', 'Design a feedback graph to reconcile conflicting proposals for feasibility and scarce budget. Allow one bounded retry round.'],
    ['judge', 'Design a small independent review graph that remains useful if one worker finishes late.'],
  ].filter(([stratum]) => !values.roster || values.roster === stratum);
  assert(briefs.length, 'Choose instruction, goal, or judge for a one-stratum designer run');
  const graph = seal(registry.direct);
  const outputTokens = 2048;
  const ceiling = quote(provider, model, inputLimit, outputTokens, true);
  const trials = briefs.map(([stratum, objective]) => {
    const example = corpus.tasks.find(task => task.stratum === stratum && task.split === 'development');
    const task = seal({ ...unseal(example), id: `designer-${stratum}`, state: { ...example.state, public: {
      ...example.state.public,
      question: `${objective} Your work product is a topology, not a task answer. Return proposal as an array of key:value strings with one string per field. For example ["n:3","edges:0>2,1>2","memory:board"]. Supply n and edges, use zero-based vertices, keep the total under eight agent stages and prefer 2 or 3 vertices. Optional fields are listed below. Use continue=false.`,
      designFields, scenario: example.state.public.question,
    } } });
    return seal({ ...ctx, version: 'TrialManifest/v1', id: digest([ctx.cycle, 'topology-design-v1', task.sha256, model]),
      task, taskSha256: task.sha256, arm: 'direct', architectureSha256: graph.sha256, outputTokens, inputTokens: inputLimit,
      episodeCapMicrousd: ceiling, requestCapMicrousd: ceiling });
  });
  const totalCeiling = ceiling * trials.length;
  assert(totalCeiling <= ctx.budgetMicrousd, 'The complete design block must fit the explicit budget');
  const plan = seal({ ...ctx, version: 'TopologyDesignerPlan/v1', graph, briefs, trials, totalCeiling });
  const ledger = new Ledger(path);
  try {
    ledger.bind(ctx.cycle, ctx.envelope);
    verifiedCalibration(ledger, plan);
    const access = await inspectProvider(provider, model);
    const allocated = ledger.liability(ctx.cycle).reduce((sum, item) => sum + item.amount, 0);
    assert(access.accessible && access.creditsStatus === 200 && access.balanceMicrousd >= totalCeiling + ledger.unsettled(ctx.cycle, provider) &&
      allocated + totalCeiling <= ctx.envelope.total, 'Designer block needs verified credit and remaining cycle allocation');
    await mkdir(out, { mode: 0o700 });
    await write(join(out, 'plan.json'), json(plan));
    await write(join(out, 'preflight.json'), json(seal({ checked: now(), access, allocated, totalCeiling })));
    for (const trial of trials) {
      assert(ledger.claim({ id: trial.id, cycle: ctx.cycle, phase: ctx.phase, provider, plan: plan.sha256, cap: ceiling, started: now() }));
      const trace = await executeGraph(graph, trial, realtimeDriver(liveRunner(ledger, trial)), { epoch: now(),
        journal: event => ledger.append(trial.id, event) });
      ledger.finish(trial.id, trace, now());
      if (ledger.calls(plan.sha256).some(row => ['provider-overrun', 'unmatched-backend', 'unverified-provider-receipt'].includes(row.note))) break;
    }
    const traces = ledger.rows(plan.sha256).filter(row => row.trace).map(row => JSON.parse(row.trace));
    await write(join(out, 'runs.jsonl'), lines(traces));
    await write(join(out, 'receipts.jsonl'), lines(ledger.calls(plan.sha256)));
    const result = seal({ version: 'TopologyDesignerResults/v1', planSha256: plan.sha256,
      outcomes: traces.map(trace => ({ trial: trace.id, traceSha256: trace.sha256, ...verifiedDesign(graph, trace) })) });
    await write(join(out, 'designs.json'), json(result));
    console.log(JSON.stringify({ plan: plan.sha256, trials: traces.length, outcomes: result.outcomes.map(row => ({ status: row.status,
      ...(row.design ? { topology: row.design.shape.id, graph: row.design.graph.id, profile: row.design.profile } : {}) })) }));
  } finally { ledger.close(); }
} else if (operation === 'recover-design') {
  const plan = await parse(join(out, 'plan.json'));
  unseal(plan);
  assert.equal(plan.version, 'TopologyDesignerPlan/v1');
  // Recover completed agent replies even when the ordinary task scorer stopped export.
  const ledger = new Ledger(need('ledger'));
  try {
    const finished = ledger.rows(plan.sha256).filter(row => row.ended && row.trace).map(row => JSON.parse(row.trace));
    const completed = finished.map(trace => ({ trial: trace.id, traceSha256: trace.sha256, ...verifiedDesign(plan.graph, trace) }));
    for (const trace of finished) await replayGraph(plan.graph, plan.trials.find(trial => trial.id === trace.id), trace);
    const events = ledger.partialEvents(plan.sha256);
    const partial = events.filter(row => row.event.type === 'finish' && row.event.node === plan.graph.final && row.event.result.proposal)
      .map(row => ({ trial: row.trial, eventSha256: digest(row.event), ...verifiedDesign(plan.graph,
        { result: { status: 'completed', answer: row.event.result } }) }));
    await write(join(out, 'runs.jsonl'), lines(finished));
    await write(join(out, 'interrupted.jsonl'), lines(events));
    await write(join(out, 'receipts.jsonl'), lines(ledger.calls(plan.sha256)));
    await write(join(out, 'designs.json'), json(seal({ version: 'TopologyDesignerResults/v1', planSha256: plan.sha256,
      recovered: true, outcomes: [...completed, ...partial] })));
    console.log(JSON.stringify({ completeTraces: finished.length, designsFromJournal: partial.length }));
  } finally { ledger.close(); }
} else if (operation === 'replay-design') {
  const plan = await parse(join(out, 'plan.json'));
  unseal(plan);
  const traces = (await readFile(join(out, 'runs.jsonl'), 'utf8')).split('\n').filter(Boolean).map(JSON.parse);
  const result = await parse(join(out, 'designs.json'));
  unseal(result);
  assert.equal(result.planSha256, plan.sha256);
  const outcomes = [];
  for (const trace of traces) {
    const trial = plan.trials.find(row => row.id === trace.id);
    await replayGraph(plan.graph, trial, trace);
    outcomes.push({ trial: trace.id, traceSha256: trace.sha256, ...verifiedDesign(plan.graph, trace) });
  }
  if (result.recovered) for (const row of (await readFile(join(out, 'interrupted.jsonl'), 'utf8')).split('\n').filter(Boolean).map(JSON.parse)) {
    if (row.event.type === 'finish' && row.event.node === plan.graph.final && row.event.result.proposal) {
      assert(plan.trials.some(trial => trial.id === row.trial));
      outcomes.push({ trial: row.trial, eventSha256: digest(row.event), ...verifiedDesign(plan.graph,
        { result: { status: 'completed', answer: row.event.result } }) });
    }
  }
  assert.deepEqual(result.outcomes, outcomes);
  console.log(JSON.stringify({ replayed: traces.length, plan: plan.sha256, result: result.sha256 }));
} else if (operation === 'challenge-plan') {
  const ctx = await context();
  const input = need('input');
  const prior = await parse(join(input, 'plan.json'));
  validatePlan(prior);
  assert.equal(prior.conditions.variant, 'topology-authored-v1');
  assert.equal(prior.cycle, ctx.cycle);
  const traces = await readLines(join(input, 'runs.jsonl'));
  const receipts = await readLines(join(input, 'receipts.jsonl'));
  await replayTraces(prior, traces);
  const evidence = analyze(prior, traces, receipts);
  assert.deepEqual(evidence, await parse(join(input, 'report.json')));
  const candidates = evidence.arms.filter(row => row.arm.startsWith('topology-') && !row.unmeasured && !row.pendingMicrousd && row.correct > 0);
  const [best] = candidates.sort((a, b) => b.correct - a.correct || a.critical - b.critical || a.costMicrousd - b.costMicrousd || a.p95 - b.p95);
  assert(best, 'No model-authored candidate has usable exploration evidence');
  const selection = seal({ version: 'TopologyChallengeSelection/v1', developmentPlanSha256: prior.sha256,
    developmentReportSha256: digest(evidence), finalist: best.arm, control: 'single-review-inline', bestControl: 'direct',
    ranking: candidates.map(row => ({ arm: row.arm, correct: row.correct, critical: row.critical, costMicrousd: row.costMicrousd })) });
  const arms = ['direct', selection.control, selection.finalist];
  const graphs = Object.fromEntries(arms.map(arm => [arm, prior.graphs[arm]]));
  const outputTokens = 1024;
  const appliedCaps = Object.fromEntries(arms.map(arm => [arm, payableCap(graphs[arm], outputTokens)]));
  const plan = { ...ctx, phase: 'confirmation', version: 'TopologyChallengePlan/v1', arms, graphs, selection,
    corpusSha256: challengeCorpus.sha256, experiment: 'matched-variable-architecture-cost', level: 'full', criterion,
    conditions: { repetitions: 1, trialConcurrency: 1, outputTokens },
    estimate: { appliedCaps, totalCeiling: Object.values(appliedCaps).reduce((sum, cost) => sum + cost, 0) * challengeCorpus.tasks.length } };
  const sealed = seal({ ...plan, trials: challengeTrials(plan) });
  validateChallenge(sealed);
  await write(out, json(sealed));
  console.log(JSON.stringify({ plan: sealed.sha256, finalist: best.arm, trials: sealed.trials.length, ceiling: sealed.estimate.totalCeiling }));
} else if (operation === 'diagnostic-plan') {
  const ctx = await context();
  const input = need('input');
  const baseline = await parse(join(input, 'plan.json'));
  validateChallenge(baseline);
  assert.equal(baseline.version, 'TopologyChallengePlan/v1');
  assert.equal(baseline.cycle, ctx.cycle);
  const traces = await readLines(join(input, 'runs.jsonl'));
  const receipts = await readLines(join(input, 'receipts.jsonl'));
  await replayTraces(baseline, traces);
  assert.deepEqual(analyze(baseline, traces, receipts), await parse(join(input, 'report.json')));
  const outputTokens = 2048;
  const { arms, graphs } = baseline;
  const appliedCaps = Object.fromEntries(arms.map(arm => [arm, payableCap(graphs[arm], outputTokens)]));
  const diagnostic = { ...unseal(baseline), budgetMicrousd: ctx.budgetMicrousd, phase: 'exploration', version: diagnosticVersion,
    baselinePlanSha256: baseline.sha256, experiment: 'matched-output-limit-diagnostic',
    conditions: { ...baseline.conditions, outputTokens },
    estimate: { appliedCaps, totalCeiling: 4 * Object.values(appliedCaps).reduce((sum, cost) => sum + cost, 0) } };
  const plan = seal({ ...diagnostic, trials: challengeTrials(diagnostic) });
  validateChallenge(plan);
  await write(out, json(plan));
  console.log(JSON.stringify({ plan: plan.sha256, baseline: baseline.sha256, trials: plan.trials.length, ceiling: plan.estimate.totalCeiling }));
} else if (operation === 'challenge-run' || operation === 'challenge-resume') {
  const ctx = await context();
  const resume = operation === 'challenge-resume';
  const plan = await parse(resume ? join(out, 'plan.json') : need('input'));
  validateChallenge(plan);
  assert.deepEqual([ctx.cycle, ctx.source.sha256, ctx.budgetMicrousd, ctx.envelope],
    [plan.cycle, plan.source.sha256, plan.budgetMicrousd, plan.envelope]);
  const path = need('ledger');
  assert(isAbsolute(path) && relative(root, path).startsWith('../'), 'Use the fixed cycle ledger outside the source tree');
  const ledger = new Ledger(path);
  try {
    ledger.bind(plan.cycle, plan.envelope);
    // The existing calibration qualifies the same live transport on the original corpus.
    verifiedCalibration(ledger, { ...plan, corpusSha256: corpus.sha256 });
    const development = ledger.rows(plan.selection.developmentPlanSha256);
    assert(development.length && development.every(row => row.ended && row.trace && row.cycle === plan.cycle));
    if (plan.version === diagnosticVersion) {
      const baseline = ledger.rows(plan.baselinePlanSha256);
      assert.equal(baseline.length, 18);
      assert(baseline.every(row => row.ended && row.trace && row.cycle === plan.cycle));
    }
    const saved = new Set(ledger.rows(plan.sha256).map(row => row.id));
    const unclaimed = plan.trials.filter(trial => !saved.has(trial.id));
    if (!resume) {
      assert(values.live && !saved.size, 'First challenge execution requires --live and an unclaimed schedule');
      await mkdir(out, { mode: 0o700 });
      await write(join(out, 'plan.json'), json(plan));
    }
    if (plan.phase === 'confirmation') ledger.confirm(plan.cycle, provider, model, plan.corpusSha256, plan.sha256);
    if (unclaimed.length) {
      assert(values.live, 'Unclaimed challenge trials require --live');
      const access = await inspectProvider(provider, model);
      const liability = ledger.liability(plan.cycle).reduce((sum, item) => sum + item.amount, 0);
      const totalCeiling = unclaimed.reduce((sum, trial) => sum + trial.episodeCapMicrousd, 0);
      assert(access.accessible && access.creditsStatus === 200 && access.balanceMicrousd >= totalCeiling + ledger.unsettled(plan.cycle, provider) &&
        liability + totalCeiling <= plan.envelope.total, 'Challenge block requires verified credit and remaining cycle allocation');
      const preflight = seal({ checked: now(), access, liability, totalCeiling });
      await write(join(out, `preflight-${preflight.sha256.slice(0, 16)}.json`), json(preflight));
    }
    for (const trial of unclaimed) {
      if (!ledger.claim({ id: trial.id, cycle: plan.cycle, phase: plan.phase, provider, plan: plan.sha256,
        cap: trial.episodeCapMicrousd, started: now() })) continue;
      const trace = await executeGraph(plan.graphs[trial.arm], trial, realtimeDriver(liveRunner(ledger, trial)), { epoch: now(),
        journal: event => ledger.append(trial.id, event) });
      ledger.finish(trial.id, trace, now());
      if (ledger.calls(plan.sha256).some(row => ['provider-overrun', 'unmatched-backend', 'unverified-provider-receipt'].includes(row.note))) break;
    }
    const traces = ledger.rows(plan.sha256).filter(row => row.trace).map(row => JSON.parse(row.trace));
    const receipts = ledger.calls(plan.sha256);
    const report = analyze(plan, traces, receipts);
    await writeIdentical(join(out, 'runs.jsonl'), lines(traces));
    await writeIdentical(join(out, 'receipts.jsonl'), lines(receipts));
    await writeIdentical(join(out, 'usage.csv'), tabular(receipts));
    await writeIdentical(join(out, 'coverage.csv'), tabular(coverage(plan, report, catalog())));
    await writeIdentical(join(out, 'report.json'), json(report));
    await writeIdentical(join(out, 'report.md'), formatReport(report, plan));
    console.log(JSON.stringify({ plan: plan.sha256, traces: traces.length, claimed: unclaimed.length, decision: report.decision }));
  } finally { ledger.close(); }
} else if (operation === 'challenge-replay') {
  const plan = await parse(join(out, 'plan.json'));
  validateChallenge(plan);
  const traces = await readLines(join(out, 'runs.jsonl'));
  await replayTraces(plan, traces);
  const report = analyze(plan, traces, await readLines(join(out, 'receipts.jsonl')));
  assert.equal(await readFile(join(out, 'report.json'), 'utf8'), json(report));
  console.log(JSON.stringify({ replayed: traces.length, digest: digest(report) }));
} else if (operation === 'diagnostic-compare') {
  const [baseline, diagnostic] = await Promise.all(['baseline', 'input'].map(async key => {
    const dir = need(key);
    const plan = await parse(join(dir, 'plan.json'));
    validateChallenge(plan);
    const traces = await readLines(join(dir, 'runs.jsonl'));
    await replayTraces(plan, traces);
    const report = analyze(plan, traces, await readLines(join(dir, 'receipts.jsonl')));
    assert.deepEqual(report, await parse(join(dir, 'report.json')));
    return { plan, report };
  }));
  assert.equal(diagnostic.plan.version, diagnosticVersion);
  assert.equal(diagnostic.plan.baselinePlanSha256, baseline.plan.sha256);
  const labels = row => `${row.arm}/${row.task}`;
  const before = new Map(baseline.report.observations.map(row => [labels(row), row]));
  const pairs = diagnostic.report.observations.map(row => {
    const peer = before.get(labels(row));
    assert(peer?.grade && row.grade);
    return { arm: row.arm, task: row.task, stratum: row.stratum, before: peer.grade.success, after: row.grade.success,
      costBeforeMicrousd: peer.costMicrousd, costAfterMicrousd: row.costMicrousd };
  });
  const groups = diagnostic.plan.arms.map(arm => {
    const rows = pairs.filter(row => row.arm === arm);
    return { arm, pairs: rows.length, correctBefore: rows.filter(row => row.before).length,
      correctAfter: rows.filter(row => row.after).length, gains: rows.filter(row => !row.before && row.after).length,
      losses: rows.filter(row => row.before && !row.after).length };
  });
  const comparison = seal({ version: 'TopologyOutputLimitComparison/v1', baselinePlanSha256: baseline.plan.sha256,
    diagnosticPlanSha256: diagnostic.plan.sha256, scope: ['instruction', 'goal'], outputTokens: [1024, 2048],
    interpretation: 'matched rerun on known tasks, descriptive evidence only', groups, pairs });
  await write(out, json(comparison));
  console.log(JSON.stringify({ sha256: comparison.sha256, groups }));
} else if (operation === 'plan') {
  const ctx = await context();
  const maxPerStratum = Number(need('max'));
  const roster = need('roster');
  const extra = {};
  const inline = id => {
    const graph = registry[id];
    const name = `${id}-inline`;
    extra[name] = { ...graph, id: name, nodes: graph.nodes.map(node => ({ ...node, tools: [] })) };
    return name;
  };
  let arms;
  if (['authored', 'depth'].includes(roster)) {
    const designs = await Promise.all(need('designs').split(',').map(parse));
    const admitted = designs.flatMap(receipt => unseal(receipt).outcomes).filter(row => row.status === 'admitted').map(row => row.design);
    const selected = roster === 'depth' ? admitted.filter(value => value.profile.visibility === 'partitioned' && !value.shape.cyclic).slice(0, 1) : admitted;
    for (const design of selected) {
      unseal(design);
      assert.equal(admitDesign(design.proposal).sha256, design.sha256);
      extra[design.graph.id] = unseal(design.graph);
    }
    const nominated = Object.keys(extra).sort();
    assert(nominated.length, 'No model proposal passed the grammar');
    arms = ['direct', inline('single-review'), inline('dynamic'), ...nominated];
  } else if (roster === 'breadth') {
    const families = [compileTopology(topology(2, [])), compileTopology(topology(2, [[0, 1]])),
      compileTopology(topology(2, [[0, 1]]), { memory: 'board', skills: 'role' }),
      compileTopology(topology(2, [[0, 1], [1, 0]]), { memory: 'private' })];
    for (const graph of families) extra[graph.id] = graph;
    arms = ['direct', 'single-review', ...families.map(graph => graph.id)];
  } else if (roster === 'allocations') {
    arms = ['direct', ...['single-review', 'quorum', 'offer-assignment', 'shared-queue', 'human-escalation'].map(inline)];
  } else throw new Error('Use authored, breadth, allocations, or depth');
  const plan = makePlan({ ...ctx, corpus, maxPerStratum, arms, extra, variant: `topology-${roster}-v1`, experiment: 'quality-target' });
  assert(plan.estimate.balanced > 0, 'No complete three-stratum block fits');
  assert.deepEqual([...new Set(plan.trials.map(trial => trial.task.stratum))].sort(), [...strata].sort());
  await write(out, json(plan));
  console.log(JSON.stringify({ plan: plan.sha256, roster, arms, balanced: plan.estimate.balanced, trials: plan.trials.length,
    wholesaleCeiling: plan.estimate.totalCeiling }));
} else throw new Error('Use design, recover-design, replay-design, plan, challenge-plan, diagnostic-plan, diagnostic-compare, challenge-run, challenge-resume, or challenge-replay');
