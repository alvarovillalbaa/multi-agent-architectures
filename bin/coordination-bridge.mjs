import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, statfs, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { digest, seal, unseal } from '../src/graph-contract.mjs';
import { Ledger } from '../src/graph-ledger.mjs';
import { inputLimit, inspectProvider, liveRunner, models, quote } from '../src/graph-live.mjs';
import { randomized, verifyCalibration } from '../src/graph-plan.mjs';
import { bridgePrompts, bridgeResult, bridgeTasks, catalogBridgeTasks } from '../src/protocol-live-tasks.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const { values, positionals: [action] } = parseArgs({ allowPositionals: true, options: {
  out: { type: 'string' }, input: { type: 'string' }, 'calibration-plan': { type: 'string' }, calibration: { type: 'string' },
  ledger: { type: 'string' }, budget: { type: 'string' }, variant: { type: 'string' }, live: { type: 'boolean' },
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
    assert.equal(await readFile(path, 'utf8'), data);
  }
};
const provider = 'gateway';
const model = models.gateway[0];
const gatewayBackend = 'google';
const outputTokens = 1536;
const quotePerCall = quote(provider, model, inputLimit, outputTokens, true);
const arms = ['direct', 'protocol'];
const phase = 'exploration';

function dollars(value) {
  assert(/^0\.[0-9]{1,6}$|^[1-8](\.[0-9]{1,6})?$/.test(value), 'Use USD with at most six fractional digits');
  const [whole, cents = ''] = value.split('.');
  return Number(whole) * 1_000_000 + Number(cents.padEnd(6, '0'));
}

function schedule(plan) {
  let tasks = plan.variant === 'core' ? bridgeTasks() : catalogBridgeTasks();
  if (plan.variant === 'gossip-replication') {
    tasks = tasks.filter(task => task.pattern === 'bounded-gossip').map((task, index) => seal({ ...unseal(task),
      id: `gossip-replication-${index + 1}`, facts: 'At the start only a has an update. Each round permits one more hop along a–b–c–d. ' +
        (index ? 'The middle hop is missed in the second round and works again in round three.' : 'The three successive hops all deliver as expected.') +
        ' Stop after three rounds. Report whether d learned the update.' }));
  }
  return randomized(tasks, 11973).flatMap((task, block) => randomized(arms, task.id).map(arm => {
    const prompts = bridgePrompts(task, arm);
    return seal({ version: 'CoordinationProtocolTrial/v1', id: digest([plan.cycle, task.sha256, arm, outputTokens]), cycle: plan.cycle,
      provider, model, gatewayBackend, phase, task, arm, block, prompts, outputTokens, episodeCapMicrousd: prompts.length * quotePerCall });
  }));
}

const sources = ['bin/coordination-bridge.mjs', 'src/protocol-live-tasks.mjs', 'src/distributed-optimization.mjs',
  'src/byzantine-agreement.mjs', 'src/durable-coordination.mjs', 'src/coordination-protocols.mjs'];
async function sourceIdentity() {
  return Object.fromEntries(await Promise.all(sources.map(async path => [path, createHash('sha256').update(await readFile(join(root, path))).digest('hex')])));
}

async function verifyPlan(plan) {
  unseal(plan);
  assert.equal(plan.version, 'CoordinationProtocolLivePlan/v1');
  assert(['core', 'catalog', 'gossip-replication'].includes(plan.variant));
  const installed = await sourceIdentity();
  const replayableExporter = 'da984048759cd76ec8ae5cac5c5625a39b17e4b836c8354aed6a31645adf6525';
  // The earlier exporter compared an SQLite row prototype with decoded JSON. Its execution code and inputs remain sealed.
  if (!values.live && plan.sources['bin/coordination-bridge.mjs'] === replayableExporter) {
    installed['bin/coordination-bridge.mjs'] = replayableExporter;
  }
  assert.deepEqual(plan.sources, installed);
  assert.deepEqual([plan.provider, plan.model, plan.gatewayBackend, plan.phase, plan.envelope.gateway], [provider, model, gatewayBackend, phase, 8_000_000]);
  assert.deepEqual(plan.trials, schedule(plan));
  assert(Number.isSafeInteger(plan.budgetMicrousd) && plan.budgetMicrousd > 0);
}

async function replay(plan, traces, receipts) {
  const rows = new Map(traces.map(trace => [trace.id, trace]));
  assert.equal(rows.size, traces.length);
  const byTrial = Map.groupBy(receipts, row => row.trial);
  const ids = new Set(plan.trials.map(trial => trial.id));
  assert([...rows.keys(), ...byTrial.keys()].every(id => ids.has(id)));
  const observations = [];
  for (const trial of plan.trials) {
    const trace = rows.get(trial.id);
    const billed = byTrial.get(trial.id) ?? [];
    const counters = { calls: billed.length, estimatedMicrousd: billed.reduce((sum, row) => sum + (row.actual ?? 0), 0),
      pendingMicrousd: billed.filter(row => row.status === 'pending').reduce((sum, row) => sum + row.quote, 0) };
    if (trace) {
      unseal(trace);
      assert.equal(trace.trialSha256, trial.sha256);
      assert.deepEqual(trace.replies.map(row => row.actor), trial.prompts.map(([actor]) => actor));
      assert.equal(digest(await bridgeResult(trial.task, trial.arm, trace.replies)), digest(trace.result));
    }
    observations.push({ id: trial.id, task: trial.task.id, family: trial.task.family, ...(trial.task.pattern ? { pattern: trial.task.pattern } : {}), arm: trial.arm,
      status: trace?.result.status ?? 'unmeasured', correct: trace?.result.correct ?? null, observedMs: trace?.observedMs ?? null,
      traceSha256: trace?.sha256 ?? null, ...counters });
  }
  const groups = [...Map.groupBy(observations, row => row.family)].map(([family, rows]) => {
    const pairs = [...Map.groupBy(rows, row => row.task)].flatMap(([task, cases]) => {
      const byArm = new Map(cases.map(item => [item.arm, item]));
      const a = byArm.get('direct'), b = byArm.get('protocol');
      return a.correct === null || b.correct === null ? [] : [{ task, direct: a.correct, protocol: b.correct }];
    });
    return { family, pairs, directCorrect: pairs.filter(row => row.direct).length, protocolCorrect: pairs.filter(row => row.protocol).length,
      protocolOnly: pairs.filter(row => row.protocol && !row.direct).length, directOnly: pairs.filter(row => row.direct && !row.protocol).length };
  });
  return seal({ version: 'CoordinationProtocolLiveReport/v1', planSha256: plan.sha256, observations, groups });
}

async function callModel(ledger, trial, actor, question) {
  const node = { id: actor, kind: 'agent', action: 'solve', scopes: ['public'], prompt: 'uniform' };
  const task = { state: { public: { question } } };
  const request = { id: `${trial.id}/${actor}/1/1`, facts: task.state, messages: [], history: [], board: [],
    prompt: 'uniform', role: actor, tools: [], skills: [], remaining: { calls: 1 } };
  try {
    const { answer } = await liveRunner(ledger, trial)({ node, request, task, signal: AbortSignal.timeout(55_000) });
    return { actor, proposal: answer.proposal, confidence: answer.confidence };
  } catch (error) {
    return { actor, proposal: null, reason: error.benchmarkReason ?? error.cause?.benchmarkReason ?? 'adapter-error' };
  }
}

if (action === 'plan') {
  const calibrationPlan = await read(need('calibration-plan'));
  const calibration = await read(need('calibration'));
  unseal(calibrationPlan);
  unseal(calibration);
  assert.equal(calibration.planSha256, calibrationPlan.sha256);
  const plan = { version: 'CoordinationProtocolLivePlan/v1', provider, model, gatewayBackend, phase, cycle: calibrationPlan.cycle,
    envelope: calibrationPlan.envelope, source: calibrationPlan.source, corpusSha256: calibration.corpusSha256, calibration,
    sources: await sourceIdentity(), budgetMicrousd: dollars(need('budget')), variant: values.variant ?? 'core' };
  const sealed = seal({ ...plan, trials: schedule(plan) });
  await verifyPlan(sealed);
  await write(out, json(sealed));
  console.log(JSON.stringify({ plan: sealed.sha256, trials: sealed.trials.length, calls: sealed.trials.reduce((sum, trial) => sum + trial.prompts.length, 0) }));
} else if (action === 'run') {
  const plan = await read(need('input'));
  await verifyPlan(plan);
  assert.equal(dollars(need('budget')), plan.budgetMicrousd);
  const path = need('ledger');
  assert(isAbsolute(path) && relative(root, path).startsWith('../'), 'Use the shared ledger outside the source directory');
  const ledger = new Ledger(path);
  try {
    ledger.bind(plan.cycle, plan.envelope);
    const admitted = verifyCalibration(plan);
    const calibration = ledger.rows(admitted.planSha256);
    assert.equal(calibration.length, admitted.calibrationTrials);
    assert(calibration.every(row => row.trace && row.ended && row.cycle === plan.cycle));
    assert.equal(digest(calibration.map(row => JSON.parse(row.trace).sha256)), admitted.traceSha256);
    assert.equal(digest(ledger.calls(admitted.planSha256)), admitted.receiptSha256);
    for (const [file, hash] of Object.entries(plan.source.files)) assert.equal(createHash('sha256').update(await readFile(join(root, file))).digest('hex'), hash);
    await mkdir(out, { recursive: true, mode: 0o700 });
    await write(join(out, 'plan.json'), json(plan));
    const claimed = new Set(ledger.rows(plan.sha256).map(row => row.id));
    const queued = plan.trials.filter(trial => !claimed.has(trial.id));
    if (queued.length) {
      assert(values.live, 'Paid dispatch requires --live');
      const access = await inspectProvider(provider, model);
      assert(access.accessible && access.creditsStatus === 200 && access.balanceMicrousd >= plan.budgetMicrousd + ledger.unsettled(plan.cycle, provider) +
        ledger.unsettled('arch-plan03-2026-12-03', provider), 'Insufficient Gateway balance after unsettled reservations');
      const preflight = seal({ checked: now(), access, queued: queued.length });
      await write(join(out, `preflight-${preflight.sha256.slice(0, 16)}.json`), json(preflight));
    }
    let stop = null;
    for (const [block, trials] of Map.groupBy(queued, trial => trial.block)) {
      const receipts = ledger.calls(plan.sha256);
      if (receipts.some(row => ['provider-overrun', 'unmatched-backend', 'unverified-provider-receipt'].includes(row.note))) { stop = 'provider-receipt'; break; }
      const disk = await statfs(path);
      if (disk.bavail * disk.bsize < 32 * 1024 * 1024) { stop = 'storage'; break; }
      const planUsed = receipts.reduce((sum, row) => sum + (row.status === 'pending' ? row.quote : row.actual ?? 0), 0) +
        ledger.rows(plan.sha256).reduce((sum, row) => sum + row.remaining, 0);
      const walletUsed = ledger.liability(plan.cycle).reduce((sum, row) => sum + row.amount, 0);
      const cap = trials.reduce((sum, trial) => sum + trial.episodeCapMicrousd, 0);
      if (cap + planUsed > plan.budgetMicrousd || cap + walletUsed > plan.envelope.total) { stop = 'block-budget'; break; }
      const finished = await Promise.allSettled(trials.map(async trial => {
        if (!ledger.claim({ id: trial.id, cycle: plan.cycle, phase, provider, plan: plan.sha256, cap: trial.episodeCapMicrousd, started: now() })) return;
        const started = Date.now();
        const replies = await Promise.all(trial.prompts.map(([actor, prompt]) => callModel(ledger, trial, actor, prompt)));
        const trace = seal({ version: 'ProtocolLiveTrace/v1', id: trial.id, trialSha256: trial.sha256, replies,
          result: await bridgeResult(trial.task, trial.arm, replies), observedMs: Date.now() - started });
        ledger.append(trial.id, { seq: 1, type: 'model-outcome', trace });
        ledger.finish(trial.id, trace, now());
      }));
      for (const result of finished) if (result.status === 'rejected') throw result.reason;
      if ((block + 1) % 4 === 0) console.log(JSON.stringify({ observed: ledger.rows(plan.sha256).filter(row => row.trace).length }));
    }
    const traces = ledger.rows(plan.sha256).filter(row => row.trace).map(row => JSON.parse(row.trace));
    const receipts = ledger.calls(plan.sha256);
    const report = await replay(plan, traces, receipts);
    const summary = seal({ traces: traces.length, planned: plan.trials.length, stop, liability: ledger.liability(plan.cycle) });
    const saved = traces.length === plan.trials.length ? out : join(out, `snapshot-${summary.sha256.slice(0, 16)}`);
    await mkdir(saved, { recursive: true, mode: 0o700 });
    await write(join(saved, 'plan.json'), json(plan));
    await write(join(saved, 'runs.jsonl'), lines(traces));
    await write(join(saved, 'receipts.jsonl'), lines(receipts));
    await write(join(saved, 'report.json'), json(report));
    await write(join(saved, 'summary.json'), json(summary));
    console.log(JSON.stringify({ archive: saved, ...summary }));
  } finally { ledger.close(); }
} else if (action === 'replay') {
  const plan = await read(join(out, 'plan.json'));
  await verifyPlan(plan);
  const report = await replay(plan, await readLines(join(out, 'runs.jsonl')), await readLines(join(out, 'receipts.jsonl')));
  assert.equal(await readFile(join(out, 'report.json'), 'utf8'), json(report));
  console.log(JSON.stringify({ trials: report.observations.length, report: report.sha256 }));
} else throw new Error('Use plan, run, or replay');
