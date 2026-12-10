import { seal, unseal, digest, validateSpec } from './graph-contract.mjs';
import { explorationArms, registry } from './graph-catalog.mjs';
import { makeCorpus, scorer, strata, validateCorpus } from './graph-corpus.mjs';
import { cycleCeiling, phaseCeilings } from './graph-ledger.mjs';
import { actorModel, comparedTier, gatewayBackends, inputLimit, models, outputLevels, pricedAt, quote } from './graph-live.mjs';

export const criterion = {
  id: 'paired-promotion/v1', bootstrap: 2000, minimumPairsPerStratum: 8,
  qualityGain: 0.05, costReduction: 0.20, qualityMargin: -0.03, p95Ratio: 1.10,
  qualityTarget: 0.80, primary: 'matched-success', equivalentControl: 'single-review',
};

export function qualifyCalibration(plan, traces, receipts) {
  if (plan.phase !== 'calibration' || plan.provider === 'offline') throw new Error('Qualification requires a paid calibration archive');
  const expected = new Set(plan.trials.map(trial => trial.id));
  const observed = new Map(traces.map(trace => [trace.id, trace]));
  if (observed.size !== expected.size || traces.length !== expected.size || receipts.some(receipt =>
    !expected.has(receipt.trial) || receipt.status === 'pending' || receipt.note)) throw new Error('Calibration coverage or billing is unresolved');
  const cells = strata.map(stratum => {
    const trials = plan.trials.filter(trial => trial.task.stratum === stratum);
    const verified = trials.filter(trial => observed.get(trial.id)?.result.status === 'completed' && receipts.some(receipt =>
      receipt.trial === trial.id && receipt.status === 'estimated' &&
      receipt.backend === (plan.provider === 'gateway' ? plan.gatewayBackend : 'openai')));
    if (!['direct', 'single-tools'].every(arm => verified.some(trial => trial.arm === arm))) {
      throw new Error('Calibration needs verified direct and tool-capable microcases in every stratum');
    }
    return { stratum, completed: verified.map(trial => trial.id), planned: trials.length };
  });
  return seal({ version: 'ArchitectureCalibration/v1', planSha256: plan.sha256, cycle: plan.cycle, provider: plan.provider,
    model: plan.model, backend: plan.gatewayBackend ?? 'openai', sourceSha256: plan.source.sha256, corpusSha256: plan.corpusSha256,
    calibrationTrials: plan.trials.length, cells, receiptSha256: digest(receipts), traceSha256: digest(traces.map(trace => trace.sha256)) });
}

export function verifyCalibration(plan, alternate = false) {
  if (plan.provider === 'offline' || plan.phase === 'calibration') return null;
  if (alternate && !plan.mixedModel) return null;
  const certificate = alternate ? plan.mixedCalibration : plan.calibration;
  const expectedModel = alternate ? plan.mixedModel : plan.model;
  if (!certificate) throw new Error('Paid exploration and confirmation require a qualified calibration for ' + expectedModel);
  const evidence = unseal(certificate);
  if (evidence.version !== 'ArchitectureCalibration/v1' || evidence.cycle !== plan.cycle || evidence.provider !== plan.provider ||
      evidence.model !== expectedModel || evidence.backend !== (plan.gatewayBackend ?? 'openai') ||
      evidence.sourceSha256 !== plan.source.sha256 || evidence.corpusSha256 !== plan.corpusSha256) {
    throw new Error('Calibration differs from campaign source, model, route, wallet or corpus');
  }
  return evidence;
}

const roster = { calibration: ['direct', 'single-tools'],
  exploration: explorationArms, confirmation: [] };
const splitFor = { calibration: 'pilot', exploration: 'development', confirmation: 'holdout' };
const costless = ['cheap', 'oracle'];
const baseline = ['direct', 'single-tools', 'single-review'];

export function randomized(rows, seed) {
  return [...rows].sort((a, b) => digest([seed, a]).localeCompare(digest([seed, b])));
}

function priceBound(graph, provider, model, outputTokens, mixedConfig = {}) {
  if (!graph || provider === 'offline') return 0;
  return graph.nodes.reduce((total, node) => {
    if (node.kind !== 'agent' && (node.kind !== 'decision' || node.policy === 'rule')) return total;
    const separate = node.policy === 'decisions';
    const each = quote(provider, actorModel({ model, ...mixedConfig }, node.id), inputLimit, separate ? 0 : outputTokens, true,
      separate ? 'decisions' : 'responses');
    return total + each * node.repeat * (node.retry ? 2 : 1) * (node.tools.includes('facts') ? 2 : 1);
  }, 0);
}

export function makePlan({ phase, cycle, corpus, source, provider = 'offline', model = 'scripted-fixture/v1',
  envelope = { total: 0, gateway: 0, openai: 0, offline: 0 }, arms, repetitions = 1, selection = null,
  budgetMicrousd = 0, experiment = 'equal-budget', level = 'full', variant = 'default', maxPerStratum = 12,
  gatewayBackend = provider === 'gateway' ? 'google' : undefined, calibration = null, extra = {},
  mixedModel, mixedActors, mixedCalibration = null }) {
  validateCorpus(corpus);
  if (!Object.hasOwn(roster, phase) || !/^[a-zA-Z0-9_-]+$/.test(cycle) ||
      !['equal-budget', 'quality-target', 'mixed-models'].includes(experiment) || !Object.hasOwn(outputLevels, level) ||
      !Number.isSafeInteger(repetitions) || repetitions < 1 || repetitions > 5 ||
      !Number.isSafeInteger(maxPerStratum) || maxPerStratum < 1) throw new Error('Invalid experiment settings');
  if (provider === 'offline') {
    if (model !== 'scripted-fixture/v1' || budgetMicrousd !== 0 || envelope.total !== 0) throw new Error('Offline plan must use the fixture and zero USD');
  } else if (!models[provider]?.includes(model) || !Number.isSafeInteger(budgetMicrousd) ||
      budgetMicrousd <= 0 || budgetMicrousd > phaseCeilings[phase] || budgetMicrousd > envelope[provider] ||
      envelope.total > cycleCeiling) throw new Error('Live plan requires an explicit positive funded phase budget');
  if (provider === 'gateway' ? !gatewayBackends.includes(gatewayBackend) : gatewayBackend !== undefined) throw new Error('Invalid Gateway backend');
  const mixed = experiment === 'mixed-models';
  const mixedConfig = mixed ? { mixedModel: mixedModel ?? (provider === 'offline' ? 'scripted-secondary/v1' : null),
    mixedActors: mixedActors ?? ['choose'] } : {};
  if (!mixed && (mixedModel || mixedActors || mixedCalibration)) throw new Error('Model overrides require their own experiment');
  if (mixed && (phase !== 'exploration' || (provider !== 'offline' && !models[provider].includes(mixedConfig.mixedModel)) ||
      mixedConfig.mixedModel === model || !Array.isArray(mixedConfig.mixedActors) || !mixedConfig.mixedActors.length ||
      new Set(mixedConfig.mixedActors).size !== mixedConfig.mixedActors.length)) throw new Error('Invalid mixed-model experiment');
  if (mixed && provider === 'offline' && mixedConfig.mixedModel !== 'scripted-secondary/v1') throw new Error('Unknown secondary fixture model');
  if (mixed && arms && (arms.length !== 2 || !arms.includes('route') || !arms.includes('route-mixed'))) throw new Error('Mixed study uses the matched routing arms');
  if (mixed) arms = ['route', 'route-mixed'];
  const frozen = selection ? unseal(selection) : null;
  if (phase === 'confirmation' && (!frozen || frozen.version !== 'ArchitectureSelection/v1' ||
      frozen.corpusSha256 !== corpus.sha256 || frozen.provider !== provider || frozen.model !== model || frozen.gatewayBackend !== gatewayBackend ||
      frozen.sourceSha256 !== source.sha256 || frozen.control !== criterion.equivalentControl ||
      digest(frozen.criterion) !== digest(criterion))) throw new Error('Confirmation requires a matching frozen development selection');
  if (phase === 'confirmation' && arms) throw new Error('Confirmation arms are set by the frozen selection');
  if (!arms && phase === 'confirmation') {
    const required = [...new Set([frozen.bestControl, frozen.control, frozen.finalist])];
    const withFixed = [...new Set([...required, frozen.fixed, 'cheap'])];
    const cost = Math.max(...withFixed.map(id => priceBound(registry[id], provider, model, outputLevels[level])));
    arms = provider === 'offline' || (withFixed.filter(id => id !== 'cheap').length * cost * repetitions * strata.length <= budgetMicrousd) ?
      withFixed : [...required, 'cheap'];
  }
  if (!arms && provider !== 'offline' && phase === 'exploration') {
    const defaultArms = [...roster[phase]];
    if (provider === 'openai' && model === 'gpt-6-luna') defaultArms.splice(defaultArms.indexOf('dynamic') + 1, 0, 'decisions-route');
    const spendFits = candidate => {
      const bounds = candidate.filter(id => !costless.includes(id)).map(id => priceBound(registry[id], provider, model, outputLevels[level]));
      const upper = experiment === 'equal-budget' ? bounds.length * Math.max(...bounds) : bounds.reduce((a, b) => a + b, 0);
      return upper * repetitions * strata.length <= budgetMicrousd;
    };
    arms = [...baseline, ...costless];
    for (const id of defaultArms.filter(id => !arms.includes(id))) {
      if (spendFits([...arms, id])) arms.push(id);
    }
  }
  arms ??= roster[phase];
  if (!arms.length || new Set(arms).size !== arms.length) throw new Error('Invalid arm roster');
  const graphs = Object.fromEntries(arms.filter(id => !costless.includes(id)).map(id => {
    const graph = mixed ? extra.route ?? registry.route : extra[id] ?? registry[id];
    if (!graph) throw new Error('Unknown benchmark arm ' + id);
    return [id, seal(validateSpec(graph))];
  }));
  if (mixed && mixedConfig.mixedActors.some(id => !graphs.route.nodes.some(n => n.id === id &&
    (n.kind === 'agent' || n.kind === 'decision' && n.policy !== 'rule')))) throw new Error('Model overrides require billable registered actors');
  const caps = Object.fromEntries(arms.map(id => [id, priceBound(graphs[id], provider, model, outputLevels[level],
    id === 'route-mixed' ? mixedConfig : {})]));
  const episodeCeiling = Math.max(...Object.values(caps));
  const appliedCaps = Object.fromEntries(arms.map(id => [id, costless.includes(id) ? 0 :
    ['equal-budget', 'mixed-models'].includes(experiment) ? episodeCeiling : caps[id]]));
  const blockCost = Object.values(appliedCaps).reduce((total, cap) => total + cap, 0) * repetitions;
  const blockLimit = provider === 'offline' ? maxPerStratum * strata.length : Math.floor(budgetMicrousd / blockCost);
  const groups = strata.map(stratum => corpus.tasks.filter(task => task.split === splitFor[phase] && task.stratum === stratum));
  const balanced = Math.min(maxPerStratum, Math.floor(blockLimit / strata.length), ...groups.map(tasks => tasks.length));
  const tasks = groups.map(rows => randomized(rows, 412 + balanced).slice(0, balanced));
  const ordered = randomized(tasks.flat(), 8041);
  const requestCapMicrousd = provider === 'offline' ? 0 : Math.max(...[model, ...(mixed ? [mixedConfig.mixedModel] : [])]
    .map(name => quote(provider, name, inputLimit, outputLevels[level], true)));
  const planned = ordered.flatMap((task, block) => Array.from({ length: repetitions }, (_, repetition) =>
    randomized(arms, [task.seed, block, repetition, phase]).map(arm => seal({
      version: 'TrialManifest/v1', id: digest([cycle, phase, experiment, level, provider, model, task.sha256, arm, repetition, variant, source.sha256,
        ...(gatewayBackend === undefined ? [] : [gatewayBackend]), ...(idMixed(arm, mixed) ? [mixedConfig] : [])]),
      cycle, phase, experiment, level, block, arm, repetition, provider, model, task, taskSha256: task.sha256,
      architectureSha256: graphs[arm]?.sha256 ?? null, scorer, sourceSha256: source.sha256,
      outputTokens: outputLevels[level], inputTokens: inputLimit, episodeCapMicrousd: appliedCaps[arm],
      requestCapMicrousd, simulatedHuman: 'approve', variant, ...(gatewayBackend === undefined ? {} : { gatewayBackend }),
      ...(idMixed(arm, mixed) ? mixedConfig : {}),
    }))).flat());
  const campaign = { version: 'ArchitectureCampaign/v1', phase, cycle, experiment, level, provider, model,
    source, corpusSha256: corpus.sha256, selection, graphs, arms, trials: planned, criterion,
    ...(gatewayBackend === undefined ? {} : { gatewayBackend }),
    ...(calibration ? { calibration } : {}), ...mixedConfig, ...(mixedCalibration ? { mixedCalibration } : {}),
    envelope, budgetMicrousd, estimate: { blockCost, blockLimit, balanced, episodeCeiling, caps, appliedCaps,
      totalCeiling: planned.reduce((total, trial) => total + trial.episodeCapMicrousd, 0) },
    conditions: { trialConcurrency: 1, actorConcurrency: Math.max(0, ...Object.values(graphs).map(g => g.limits.concurrent)),
      cache: 'no explicit cache; uncached prices used', rate: 'one episode in flight per campaign runner',
      tier: comparedTier, pricedAt, inputLimit, outputTokens: outputLevels[level], blockSeed: 8041, repetitions, variant },
  };
  if (calibration) verifyCalibration(campaign);
  if (mixedCalibration) verifyCalibration(campaign, true);
  return seal(campaign);
}
const idMixed = (arm, mixed) => mixed && arm === 'route-mixed';

export function validatePlan(sealed) {
  const plan = unseal(sealed);
  if (plan.version !== 'ArchitectureCampaign/v1' || digest(plan.criterion) !== digest(criterion)) throw new Error('Invalid campaign');
  const ids = new Set();
  const corpus = makeCorpus();
  const tasks = new Set(corpus.tasks.map(row => row.sha256));
  if (plan.corpusSha256 !== corpus.sha256 || !Object.hasOwn(phaseCeilings, plan.phase) ||
      !Number.isSafeInteger(plan.budgetMicrousd) || plan.budgetMicrousd < 0 || plan.budgetMicrousd > phaseCeilings[plan.phase] ||
      (plan.provider !== 'offline' && (!models[plan.provider]?.includes(plan.model) || plan.budgetMicrousd === 0 ||
        plan.budgetMicrousd > plan.envelope[plan.provider]))) throw new Error('Unapproved corpus, model, phase or budget');
  if (plan.phase === 'confirmation') {
    const frozen = unseal(plan.selection);
    if (frozen.provider !== plan.provider || frozen.model !== plan.model || frozen.gatewayBackend !== plan.gatewayBackend || frozen.sourceSha256 !== plan.source.sha256 ||
        frozen.corpusSha256 !== plan.corpusSha256 || digest(frozen.criterion) !== digest(criterion) ||
        ![frozen.control, frozen.bestControl, frozen.finalist].every(arm => plan.arms.includes(arm))) throw new Error('Confirmation selection differs from the schedule');
  }
  const mixed = plan.experiment === 'mixed-models';
  if (mixed ? plan.phase !== 'exploration' || (plan.provider === 'offline' ? plan.mixedModel !== 'scripted-secondary/v1' :
      !models[plan.provider]?.includes(plan.mixedModel) || plan.model === plan.mixedModel) || !Array.isArray(plan.mixedActors) ||
      !plan.graphs.route || plan.graphs.route.sha256 !== plan.graphs['route-mixed']?.sha256 ||
      !plan.mixedActors.length || new Set(plan.mixedActors).size !== plan.mixedActors.length ||
      plan.mixedActors.some(id => !plan.graphs.route.nodes.some(n => n.id === id &&
        (n.kind === 'agent' || n.kind === 'decision' && n.policy !== 'rule'))) :
      plan.mixedModel !== undefined || plan.mixedActors !== undefined) throw new Error('Invalid mixed-model binding');
  for (const graph of Object.values(plan.graphs)) validateSpec(unseal(graph));
  for (const trial of plan.trials) {
    const row = unseal(trial);
    unseal(trial.task);
    if (row.version !== 'TrialManifest/v1' || row.phase !== plan.phase || row.cycle !== plan.cycle ||
        row.provider !== plan.provider || row.model !== plan.model || row.gatewayBackend !== plan.gatewayBackend ||
        (idMixed(row.arm, mixed) ? row.mixedModel !== plan.mixedModel || digest(row.mixedActors ?? null) !== digest(plan.mixedActors) :
          row.mixedModel !== undefined || row.mixedActors !== undefined) ||
        row.scorer !== scorer || row.task.split !== splitFor[plan.phase] ||
        !tasks.has(row.task.sha256) || row.inputTokens !== inputLimit || row.outputTokens !== outputLevels[plan.level] ||
        row.taskSha256 !== row.task.sha256 || row.sourceSha256 !== plan.source.sha256 || !plan.arms.includes(row.arm) ||
        row.architectureSha256 !== (plan.graphs[row.arm]?.sha256 ?? null) || row.episodeCapMicrousd !== plan.estimate.appliedCaps[row.arm] ||
        ids.has(row.id)) throw new Error('Trial is outside the sealed campaign');
    ids.add(row.id);
  }
  const sum = plan.trials.reduce((total, row) => total + row.episodeCapMicrousd, 0);
  if (sum !== plan.estimate.totalCeiling || sum > plan.budgetMicrousd) throw new Error('Sealed campaign exceeds phase budget');
  return plan;
}

export function freezeSelection(plan, report) {
  if (plan.phase !== 'exploration' || (plan.experiment !== 'equal-budget') ||
      report.planSha256 !== plan.sha256 || report.observations.some(observation => observation.status === 'unmeasured')) {
    throw new Error('Selection requires the completed development comparison');
  }
  const rank = rows => [...rows].sort((a, b) => b.successRate - a.successRate || a.critical - b.critical ||
    (a.costPerCorrect ?? Infinity) - (b.costPerCorrect ?? Infinity) || (a.p95 ?? Infinity) - (b.p95 ?? Infinity) ||
    a.arm.localeCompare(b.arm));
  const teams = report.arms.filter(row => ![...costless, ...baseline].includes(row.arm) && row.completed > 0);
  const finalist = rank(teams)[0]?.arm;
  const fixed = rank(teams.filter(row => !plan.graphs[row.arm]?.nodes.some(node => node.kind === 'decision')))[0]?.arm;
  if (!finalist || !fixed || !plan.arms.includes(criterion.equivalentControl)) throw new Error('Development cannot yield a valid selection');
  const byStratum = Object.fromEntries(strata.map(stratum => [stratum, rank(report.strata.filter(row =>
    row.stratum === stratum && !costless.includes(row.arm))).slice(0, 1).map(row => row.arm)[0]]));
  return seal({ version: 'ArchitectureSelection/v1', sourceSha256: plan.source.sha256, corpusSha256: plan.corpusSha256,
    provider: plan.provider, model: plan.model, developmentPlanSha256: plan.sha256, developmentReportSha256: digest(report),
    ...(plan.gatewayBackend === undefined ? {} : { gatewayBackend: plan.gatewayBackend }),
    control: criterion.equivalentControl, finalist, fixed, bestControl: rank(report.arms.filter(row => baseline.includes(row.arm)))[0].arm,
    byStratum, criterion });
}
