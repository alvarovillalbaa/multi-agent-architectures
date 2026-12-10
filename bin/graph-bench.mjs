#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { catalog, instantiate, registry } from '../src/graph-catalog.mjs';
import { digest, seal, unseal, validateSpec } from '../src/graph-contract.mjs';
import { cheapAnswer, grade, makeCorpus, oracle, validateCorpus } from '../src/graph-corpus.mjs';
import { executeGraph, realtimeDriver, replayGraph } from '../src/graph-engine.mjs';
import { fixtureDriver } from '../src/graph-fixtures.mjs';
import { Ledger } from '../src/graph-ledger.mjs';
import { actorModel, inspectProvider, liveRunner, models, quote } from '../src/graph-live.mjs';
import { freezeSelection, makePlan, qualifyCalibration, validatePlan, verifyCalibration } from '../src/graph-plan.mjs';
import { allocatePortfolio, architectureEnvelope, validatePortfolio } from '../src/graph-portfolio.mjs';
import { analyze, coverage, formatReport } from '../src/graph-report.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const operations = {
  design: 'generate the sealed synthetic corpus, graph registry and structural covering array',
  validate: 'validate a graph or sealed campaign file',
  plan: 'seal a balanced schedule for calibration, exploration or confirmation',
  estimate: 'print the per-arm, per-block and campaign ceilings of a sealed plan',
  portfolio: 'allocate confirmed cycle credits into four fixed per-provider envelopes',
  probe: 'check personal provider model access and Gateway credits with metadata GETs',
  qualify: 'derive a provider calibration receipt from completed microcases and settled use',
  run: 'execute the sealed plan offline by default, or use explicit --live and --budget',
  resume: 'continue unclaimed trial IDs in the campaign journal',
  replay: 'reconstruct the report from archived trials, observations and receipts',
  report: 'regenerate a campaign report, or compare --compact and --full target-quality campaigns',
  select: 'freeze finalists and the decision criterion from completed development',
};
const { positionals, values: opts } = parseArgs({ allowPositionals: true, options: {
  out: { type: 'string' }, input: { type: 'string' }, plan: { type: 'string' }, corpus: { type: 'string' },
  phase: { type: 'string' }, cycle: { type: 'string' }, provider: { type: 'string' }, model: { type: 'string' },
  arms: { type: 'string' }, repetitions: { type: 'string' }, max: { type: 'string' }, experiment: { type: 'string' },
  level: { type: 'string' }, variant: { type: 'string' }, selection: { type: 'string' }, graph: { type: 'string' },
  budget: { type: 'string' }, 'gateway-budget': { type: 'string' }, 'openai-budget': { type: 'string' },
  portfolio: { type: 'string' }, 'portfolio-schedule': { type: 'string' },
  'gateway-pending': { type: 'string' }, 'openai-pending': { type: 'string' },
  'gateway-backend': { type: 'string' },
  'mixed-model': { type: 'string' }, 'mixed-actors': { type: 'string' }, 'mixed-calibration': { type: 'string' },
  ledger: { type: 'string' }, compact: { type: 'string' }, full: { type: 'string' }, calibration: { type: 'string' },
  offline: { type: 'boolean' }, live: { type: 'boolean' }, help: { type: 'boolean' },
} });
const [command] = positionals;
const parse = async path => JSON.parse(await readFile(path, 'utf8'));
const json = value => JSON.stringify(value, null, 2) + '\n';
const stdout = value => process.stdout.write(json(value));
const must = (value, option) => { if (!value) throw new Error('Provide --' + option); return value; };
const dollars = value => {
  if (value === undefined) return 0;
  if (!/^\d{1,6}(\.\d{1,6})?$/.test(value)) throw new Error('Use USD decimals with at most six fractional digits');
  const [whole, fraction = ''] = value.split('.');
  return Number(whole) * 1_000_000 + Number(fraction.padEnd(6, '0'));
};
const now = () => new Date().toISOString();
const lines = data => data.map(row => JSON.stringify(row)).join('\n') + (data.length ? '\n' : '');

async function sourceIdentity() {
  const files = ['package.json', 'package-lock.json', 'bin/graph-bench.mjs',
    ...(await readdir(join(root, 'src'))).filter(name => /^graph-.*\.mjs$/.test(name)).map(name => 'src/' + name)].sort();
  return seal({ commit: null, files: Object.fromEntries(await Promise.all(files.map(async file =>
    [file, createHash('sha256').update(await readFile(join(root, file))).digest('hex')]))) });
}

function freeTrace(trial, existing) {
  const answer = { proposal: (trial.arm === 'cheap' ? cheapAnswer : oracle)(trial.task), confidence: 1 };
  const epoch = existing?.epoch ?? null;
  return seal({ version: 'ExecutionTrace/v1', trialSha256: trial.sha256, id: trial.id, clock: 'logical-ms', epoch,
    events: [], observations: [], actual: [], shapeSha256: digest(trial.arm),
    result: { status: 'completed', reason: 'free-control', answer, grade: grade(trial.task, answer),
      recovered: false, latency: 0, criticalPath: 0, work: 0, calls: 0, messages: 0 } });
}

function csv(rows, optionalFields = []) {
  const keys = [...new Set([...optionalFields, ...rows.flatMap(row => Object.keys(row))])];
  const escape = value => value == null ? '' : '"' + String(value).replaceAll('"', '""') + '"';
  return [keys.join(','), ...rows.map(row => keys.map(key => escape(row[key])).join(','))].join('\n') + '\n';
}

async function writeAtomic(path, data) {
  const scratch = path + '.' + process.pid + '.tmp';
  await writeFile(scratch, data, { mode: 0o600, flag: 'wx' });
  await rename(scratch, path);
}

async function exportResults(dir, plan, traces, receipts, interrupted = []) {
  const report = analyze(plan, traces, receipts);
  const design = catalog();
  const fixtureUsage = plan.provider === 'offline' ? traces.flatMap(trace => trace.events.filter(event => event.type === 'start' && event.billable)
    .map(event => ({ id: event.request.id, trial: trace.id, provider: 'offline', node: event.node,
      phase: plan.phase, status: 'prepared-zero-cost', actual: 0 }))) : [];
  const trialLookup = new Map(plan.trials.map(trial => [trial.id, trial]));
  const usageRows = receipts.map(row => ({ ...row, model: actorModel(trialLookup.get(row.trial), row.node.split('/')[1]) }));
  await Promise.all([
    writeAtomic(join(dir, 'runs.jsonl'), lines(traces)),
    writeAtomic(join(dir, 'receipts.jsonl'), lines(receipts)),
    writeAtomic(join(dir, 'interrupted.jsonl'), lines(interrupted)),
    writeAtomic(join(dir, 'usage.csv'), csv([...usageRows, ...fixtureUsage], ['id', 'trial', 'provider', 'phase', 'status', 'actual'])),
    writeAtomic(join(dir, 'coverage.csv'), csv(coverage(plan, report, design))),
    writeAtomic(join(dir, 'report.json'), json(report)),
    writeAtomic(join(dir, 'report.md'), formatReport(report, plan)),
  ]);
  return report;
}

async function execution(command, plan, out) {
  validatePlan(plan);
  if (opts.live && opts.offline) throw new Error('Select one execution mode');
  if (Boolean(opts.live) !== (plan.provider !== 'offline')) throw new Error('Execution mode differs from the sealed plan');
  if ((await sourceIdentity()).sha256 !== plan.source.sha256) throw new Error('Source changed since the campaign was sealed');
  if (!plan.trials.length) throw new Error('No complete three-stratum block fits the sealed budget');
  let ledgerFile = join(out, 'journal.sqlite');
  if (opts.live) {
    if (dollars(opts.budget) !== plan.budgetMicrousd || !plan.budgetMicrousd) throw new Error('Pass the exact positive phase budget with --live');
    const shared = must(opts.ledger, 'ledger');
    const relation = relative(root, shared);
    if (!isAbsolute(shared) || !relation || !relation.startsWith('../')) throw new Error('Use a fixed campaign ledger path outside the source tree');
    ledgerFile = shared;
  }
  if (command === 'run') {
    await mkdir(out, { recursive: false, mode: 0o700 });
    await writeFile(join(out, 'plan.json'), json(plan), { flag: 'wx', mode: 0o600 });
  } else if ((await parse(join(out, 'plan.json'))).sha256 !== plan.sha256) throw new Error('Resume directory belongs to another plan');
  const ledger = new Ledger(ledgerFile);
  let report;
  try {
    ledger.bind(plan.cycle, plan.envelope);
    for (const calibration of [verifyCalibration(plan), verifyCalibration(plan, true)].filter(Boolean)) {
      const prior = ledger.rows(calibration.planSha256);
      if (prior.length !== calibration.calibrationTrials || prior.some(row => !row.ended || row.phase !== 'calibration' ||
          row.cycle !== plan.cycle || row.provider !== plan.provider || !row.trace) ||
          digest(ledger.calls(calibration.planSha256)) !== calibration.receiptSha256 ||
          digest(prior.map(row => JSON.parse(row.trace).sha256)) !== calibration.traceSha256) {
        throw new Error('Calibration evidence is missing from this cycle ledger');
      }
    }
    if (opts.live) {
      const alreadyClaimed = new Set(ledger.rows(plan.sha256).map(row => row.id));
      const remainingCeiling = plan.trials.filter(row => !alreadyClaimed.has(row.id)).reduce((sum, row) => sum + row.episodeCapMicrousd, 0);
      if (remainingCeiling) {
        const [access, alternate] = await Promise.all([inspectProvider(plan.provider, plan.model),
          plan.mixedModel ? inspectProvider(plan.provider, plan.mixedModel) : null]);
        const gateway = plan.provider === 'openai' ? await inspectProvider('gateway', models.gateway[0]) : access;
        const unsettledMicrousd = ledger.unsettled(plan.cycle, plan.provider);
        const probe = seal({ version: 'ArchitecturePreflight/v1', planSha256: plan.sha256, checked: now(), access, gateway,
          remainingCeiling, unsettledMicrousd, ...(alternate ? { alternate } : {}) });
        await writeFile(join(out, 'preflight-' + probe.sha256.slice(0, 16) + '.json'), json(probe), { flag: 'wx', mode: 0o600 });
        if (!access.accessible) throw new Error('Provider metadata preflight failed: ' + JSON.stringify(access));
        if (alternate && !alternate.accessible) throw new Error('Secondary model preflight failed: ' + JSON.stringify(alternate));
        if (plan.provider === 'gateway' && (access.balanceMicrousd === null || remainingCeiling + unsettledMicrousd > access.balanceMicrousd)) {
          throw new Error('Plan ceiling requires verified Gateway credit');
        }
        if (plan.provider === 'openai') {
          if (!Number.isSafeInteger(gateway.balanceMicrousd) || gateway.balanceMicrousd > 0) {
            throw new Error('Gateway-first cycle requires verified exhaustion before direct OpenAI');
          }
        }
      }
    }
    if (opts.live && plan.phase === 'confirmation') {
      const selection = unseal(plan.selection);
      const evidence = ledger.rows(selection.developmentPlanSha256);
      if (!evidence.length || evidence.some(row => !row.ended || row.provider !== plan.provider || row.cycle !== plan.cycle)) {
        throw new Error('Live confirmation requires the frozen development run in the same cycle ledger');
      }
      ledger.confirm(plan.cycle, plan.provider, plan.model, plan.corpusSha256, plan.sha256);
    }
    for (const trial of plan.trials) {
      if (!ledger.claim({ id: trial.id, cycle: trial.cycle, phase: trial.phase, provider: trial.provider,
        plan: plan.sha256, cap: trial.episodeCapMicrousd, started: now() })) continue;
      const graph = plan.graphs[trial.arm];
      let trace;
      if (!graph) trace = freeTrace(trial);
      else if (opts.live) trace = await executeGraph(graph, trial, realtimeDriver(liveRunner(ledger, trial)), {
        epoch: now(), journal: event => ledger.append(trial.id, event),
      });
      else trace = await executeGraph(graph, trial, fixtureDriver(trial.variant));
      ledger.finish(trial.id, trace, now());
      if (opts.live && ledger.calls(plan.sha256).some(call => ['provider-overrun', 'unmatched-backend', 'unverified-provider-receipt'].includes(call.note) ||
        plan.phase === 'calibration' && call.status === 'pending')) break;
    }
  } finally {
    try {
      const traces = ledger.rows(plan.sha256).filter(row => row.trace).map(row => JSON.parse(row.trace));
      report = await exportResults(out, plan, traces, ledger.calls(plan.sha256), ledger.partialEvents(plan.sha256));
    } finally { ledger.close(); }
  }
  stdout({ planSha256: plan.sha256, provider: plan.provider, observationCount: report.observations.length,
    completed: report.observations.filter(row => row.status === 'completed').length, out });
}

async function loadReplay(dir) {
  const readLines = async name => (await readFile(join(dir, name), 'utf8')).split('\n').filter(Boolean).map(JSON.parse);
  const [plan, traces, receipts] = await Promise.all([parse(join(dir, 'plan.json')), readLines('runs.jsonl'), readLines('receipts.jsonl')]);
  validatePlan(plan);
  const trials = new Map(plan.trials.map(trial => [trial.id, trial]));
  const known = new Set(), requestIds = new Set(), responses = new Set(), claims = new Map();
  for (const trace of traces) {
    const trial = trials.get(trace.id);
    if (!trial || trace.trialSha256 !== trial.sha256 || known.has(trace.id)) throw new Error('Trace outside sealed plan');
    known.add(trace.id);
    if (plan.graphs[trial.arm]) await replayGraph(plan.graphs[trial.arm], trial, trace);
    else if (freeTrace(trial, trace).sha256 !== trace.sha256) throw new Error('Tampered free control');
  }
  for (const receipt of receipts) {
    const trial = trials.get(receipt.trial);
    const trace = traces.find(trace => trace.id === receipt.trial);
    const endpoint = receipt.id.startsWith(receipt.node + '/request-decisions-') ? 'decisions' : 'responses';
    const outputCap = endpoint === 'decisions' ? 0 : trial?.outputTokens;
    const start = trace?.events.find(event => event.billable && event.request.id === receipt.node);
    const nodeId = receipt.node.split('/')[1];
    const assigned = trial && plan.graphs[trial.arm]?.nodes.find(node => node.id === nodeId);
    const receiptModel = trial && actorModel(trial, nodeId);
    if (!trial || receipt.provider !== plan.provider || receipt.phase !== plan.phase ||
        !receipt.id.startsWith(receipt.node + '/request-') || !receipt.node.startsWith(trial.id + '/') ||
        !assigned || trace && !start || (endpoint === 'decisions') !== (assigned.policy === 'decisions') || requestIds.has(receipt.id) ||
        !['pending', 'estimated', 'duplicate'].includes(receipt.status) || receipt.input_bound > trial.inputTokens ||
        receipt.output_bound !== outputCap || receipt.quote !== quote(plan.provider, receiptModel, receipt.input_bound, receipt.output_bound, true, endpoint)) {
      throw new Error('Provider receipt outside request contract');
    }
    requestIds.add(receipt.id);
    const claimed = (claims.get(trial.id) ?? 0) + receipt.quote;
    claims.set(trial.id, claimed);
    if (claimed > trial.episodeCapMicrousd) throw new Error('Provider receipts exceed episode budget');
    if (receipt.status === 'pending') {
      if (receipt.actual !== null) throw new Error('Pending receipt has settled cost');
    } else if (receipt.status === 'estimated') {
      if (responses.has(receipt.response_id) || !receipt.response_id ||
          receipt.actual !== quote(plan.provider, receiptModel, receipt.input_tokens, receipt.output_tokens, false, endpoint)) throw new Error('Invalid settled usage');
      responses.add(receipt.response_id);
    } else if (receipt.actual !== 0 || !receipt.response_id) throw new Error('Invalid duplicate receipt');
  }
  return { plan, traces, receipts, report: analyze(plan, traces, receipts) };
}

async function main() {
  if (!command || opts.help || command === 'help') { stdout(operations); return; }
  const out = opts.out && resolve(opts.out);
  switch (command) {
    case 'design': {
      const design = catalog();
      const corpus = makeCorpus();
      if (out) {
        await mkdir(out, { recursive: true, mode: 0o700 });
        await Promise.all([writeAtomic(join(out, 'catalog.json'), json(design)), writeAtomic(join(out, 'corpus.json'), json(corpus)),
          writeAtomic(join(out, 'graphs.json'), json(Object.fromEntries(Object.entries(registry).map(([id, spec]) => [id, seal(spec)])))),
          writeAtomic(join(out, 'structural-specs.jsonl'), lines(design.covering.map(row => seal(instantiate(row)))))]);
      }
      stdout({ catalog: design.sha256, corpus: corpus.sha256, covering: design.covering.length, tasks: corpus.tasks.length });
      break;
    }
    case 'validate': {
      const value = await parse(must(opts.input, 'input'));
      if (value.version === 'ArchitectureCampaign/v1') validatePlan(value);
      else if (value.version === 'Corpus/v1') validateCorpus(value);
      else if (value.version === 'ArchitecturePortfolio/v1') validatePortfolio(value);
      else validateSpec(value.sha256 ? unseal(value) : value);
      stdout({ valid: true, sha256: value.sha256 ?? digest(value) });
      break;
    }
    case 'portfolio': {
      const allocation = allocatePortfolio({ cycle: must(opts.cycle, 'cycle'), schedule: opts['portfolio-schedule'],
        credits: { gateway: dollars(must(opts['gateway-budget'], 'gateway-budget')), openai: dollars(must(opts['openai-budget'], 'openai-budget')) },
        pending: { gateway: dollars(opts['gateway-pending']), openai: dollars(opts['openai-pending']) } });
      if (out) await writeFile(out, json(allocation), { flag: 'wx', mode: 0o600 });
      stdout(allocation);
      break;
    }
    case 'probe': {
      const providers = opts.provider ? [opts.provider] : Object.keys(models);
      stdout(await Promise.all(providers.flatMap(provider => (opts.model ? [opts.model] : models[provider]).map(model => inspectProvider(provider, model)))));
      break;
    }
    case 'plan': {
      const provider = opts.provider ?? 'offline';
      const gateway = dollars(opts['gateway-budget']), openai = dollars(opts['openai-budget']);
      if (opts.portfolio && (opts['gateway-budget'] !== undefined || opts['openai-budget'] !== undefined)) {
        throw new Error('A fixed portfolio and manual provider envelopes cannot be combined');
      }
      const cycle = opts.cycle ?? 'plan03-offline-v1';
      const envelope = opts.portfolio ? architectureEnvelope(await parse(opts.portfolio), cycle) : { total: gateway + openai, gateway, openai, offline: 0 };
      const input = opts.graph ? await parse(opts.graph) : null;
      const extra = input ? validateSpec(input.sha256 ? unseal(input) : input) : null;
      const plan = makePlan({ phase: opts.phase ?? 'exploration', cycle,
        corpus: opts.corpus ? await parse(opts.corpus) : makeCorpus(), source: await sourceIdentity(),
        provider, model: opts.model ?? models[provider]?.[0], budgetMicrousd: dollars(opts.budget),
        envelope, gatewayBackend: opts['gateway-backend'], calibration: opts.calibration ? await parse(opts.calibration) : null,
        arms: opts.arms?.split(',') ?? (extra && opts.experiment !== 'mixed-models' ? [extra.id] : undefined),
        repetitions: opts.repetitions ? Number(opts.repetitions) : 1,
        maxPerStratum: opts.max ? Number(opts.max) : 12, level: opts.level, experiment: opts.experiment,
        variant: opts.variant, selection: opts.selection ? await parse(opts.selection) : null, extra: extra ? { [extra.id]: extra } : {},
        mixedModel: opts['mixed-model'], mixedActors: opts['mixed-actors']?.split(','),
        mixedCalibration: opts['mixed-calibration'] ? await parse(opts['mixed-calibration']) : null });
      if (out) { await writeFile(out, json(plan), { flag: 'wx', mode: 0o600 }); stdout({ sha256: plan.sha256, trials: plan.trials.length, ...plan.estimate }); }
      else stdout(plan);
      break;
    }
    case 'estimate': {
      const plan = await parse(must(opts.plan, 'plan'));
      validatePlan(plan);
      stdout(plan.estimate);
      break;
    }
    case 'run': {
      const plan = await parse(must(opts.plan, 'plan'));
      await execution('run', plan, must(out, 'out'));
      break;
    }
    case 'resume': {
      const dir = must(out, 'out');
      await execution('resume', await parse(join(dir, 'plan.json')), dir);
      break;
    }
    case 'select': {
      const { plan, report } = await loadReplay(must(opts.input, 'input'));
      const selection = freezeSelection(plan, report);
      if (out) await writeFile(out, json(selection), { flag: 'wx', mode: 0o600 });
      stdout(selection);
      break;
    }
    case 'qualify': {
      const { plan, traces, receipts } = await loadReplay(must(opts.input, 'input'));
      const evidence = qualifyCalibration(plan, traces, receipts);
      if (out) await writeFile(out, json(evidence), { flag: 'wx', mode: 0o600 });
      stdout(evidence);
      break;
    }
    case 'report':
    case 'replay': {
      if (command === 'report' && (opts.compact || opts.full)) {
        const [compact, full] = await Promise.all([loadReplay(must(opts.compact, 'compact')), loadReplay(must(opts.full, 'full'))]);
        const a = compact.plan, b = full.plan;
        const assignments = plan => plan.trials.map(row => [row.taskSha256, row.arm, row.repetition]);
        if ([a, b].some(plan => plan.experiment !== 'quality-target') || a.level !== 'compact' || b.level !== 'full' ||
          a.provider !== b.provider || a.model !== b.model || digest(assignments(a)) !== digest(assignments(b))) throw new Error('Quality-target levels are unmatched');
        const rows = a.arms.map(arm => {
          const candidates = [compact, full].map(archive => ({ level: archive.plan.level, ...archive.report.arms.find(row => row.arm === arm) }));
          const eligible = candidates.filter(row => row.successRate >= a.criterion.qualityTarget && !row.pendingMicrousd && !row.unmeasured);
          return { arm, candidates, cheapest: eligible.sort((l, r) => l.costMicrousd - r.costMicrousd || l.p95 - r.p95)[0]?.level ?? null };
        });
        const result = seal({ version: 'QualityTargetComparison/v1', mode: a.provider, target: a.criterion.qualityTarget,
          plans: [a.sha256, b.sha256], rows });
        if (out) await writeFile(out, json(result), { flag: 'wx', mode: 0o600 });
        stdout(result);
      } else {
        const { plan, traces, receipts, report } = await loadReplay(must(opts.input, 'input'));
        if (out && command === 'report') {
          await mkdir(out, { recursive: false, mode: 0o700 });
          await exportResults(out, plan, traces, receipts);
          await writeFile(join(out, 'plan.json'), json(plan), { flag: 'wx', mode: 0o600 });
        } else if (out) await writeFile(out, json(report), { flag: 'wx', mode: 0o600 });
        stdout({ planSha256: plan.sha256, observations: traces.length, reportSha256: digest(report), decision: report.decision });
      }
      break;
    }
    default: throw new Error('Unknown command ' + command);
  }
}

await main().catch(error => { console.error(error.message); process.exitCode = 1; });
