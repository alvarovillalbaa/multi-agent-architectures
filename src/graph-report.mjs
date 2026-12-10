import { ablations, factors, structuralKey } from './graph-catalog.mjs';
import { digest, unseal } from './graph-contract.mjs';
import { grade, strata } from './graph-corpus.mjs';
import { randomized } from './graph-plan.mjs';

const mean = xs => xs.length ? xs.reduce((sum, value) => sum + value, 0) / xs.length : null;
const quantile = (xs, p) => xs.length ? [...xs].sort((a, b) => a - b)[Math.max(0, Math.ceil(xs.length * p) - 1)] : null;
const groupBy = (xs, key) => Map.groupBy(xs, key);

function counts(arm, observations) {
  const measured = observations.filter(row => row.status !== 'unmeasured');
  const complete = measured.filter(row => row.status === 'completed');
  const correct = complete.filter(row => row.grade.success).length;
  const unknown = observations.reduce((total, row) => total + row.pendingMicrousd, 0);
  const cost = observations.reduce((total, row) => total + row.costMicrousd, 0);
  const judge = measured.flatMap(row => row.grade.rows ?? []);
  const confusion = {};
  for (const { expected, predicted } of judge) {
    confusion[expected] ??= {};
    confusion[expected][predicted] = (confusion[expected][predicted] ?? 0) + 1;
  }
  const outcomes = measured.filter(row => row.grade.confidence !== null && row.grade.confidence !== undefined);
  return {
    arm, scheduled: observations.length, completed: complete.length, recovered: complete.filter(row => row.recovered).length,
    errors: measured.length - complete.length, unmeasured: observations.length - measured.length, correct,
    successRate: measured.length ? correct / measured.length : null, scheduledSuccessRate: observations.length ? correct / observations.length : null,
    quality: mean(measured.map(row => row.grade.quality)),
    critical: measured.filter(row => row.grade.critical).length, costMicrousd: cost, pendingMicrousd: unknown,
    costPerAttempt: unknown || !measured.length ? null : cost / measured.length,
    costPerCorrect: unknown || !correct ? null : cost / correct,
    latencyN: measured.length, p50: quantile(measured.map(row => row.latency), .50),
    p95: quantile(measured.map(row => row.latency), .95),
    criticalPath: mean(measured.map(row => row.criticalPath)), aggregateWork: measured.reduce((sum, row) => sum + row.work, 0),
    ...(judge.length ? { judge: { confusion, byLabel: Object.fromEntries(Object.entries(confusion).map(([label, row]) =>
      [label, { n: Object.values(row).reduce((a, b) => a + b, 0), accuracy: (row[label] ?? 0) / Object.values(row).reduce((a, b) => a + b, 0) }])),
      criticalSensitivity: mean(judge.filter(row => row.critical && row.expected === 'contradiction').map(row => Number(row.predicted === 'contradiction'))),
      brier: mean(outcomes.map(row => (row.grade.confidence - Number(row.grade.success)) ** 2)), confidenceN: outcomes.length } } : {}),
  };
}

function bootstrap(groups, plan, seed) {
  if (!groups.length || groups.some(rows => rows.length < plan.criterion.minimumPairsPerStratum)) return null;
  let state = parseInt(digest(seed).slice(0, 8), 16);
  const samples = [];
  for (let iteration = 0; iteration < plan.criterion.bootstrap; iteration++) {
    const metrics = groups.map(rows => {
      const sample = rows.map(() => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
        return rows[Math.floor(state / 4294967296 * rows.length)];
      });
      return ['success', 'quality', 'cost', 'latency'].map(key =>
        sample.every(row => row[key] !== null) ? mean(sample.map(row => row[key])) : null);
    });
    samples.push(metrics[0].map((_, i) => metrics.every(row => row[i] !== null) ? mean(metrics.map(row => row[i])) : null));
  }
  return Object.fromEntries(['success', 'quality', 'cost', 'latency'].map((key, index) => {
    const bucket = samples.map(sample => sample[index]);
    return [key, bucket.includes(null) ? null : [quantile(bucket, .025), quantile(bucket, .975)]];
  }));
}

function pair(left, right, observations, plan, scope = strata) {
  const rows = [];
  const tasks = groupBy(observations.filter(row => scope.includes(row.stratum) && [left, right].includes(row.arm)), row => row.task);
  let incompleteTasks = 0;
  for (const [task, matches] of tasks) {
    const cells = groupBy(matches, row => row.repetition);
    const pairs = [...cells.values()].flatMap(cell => {
      const a = cell.find(row => row.arm === left), b = cell.find(row => row.arm === right);
      return a && b && a.status !== 'unmeasured' && b.status !== 'unmeasured' ? [[a, b]] : [];
    });
    if (pairs.length !== plan.conditions.repetitions) { incompleteTasks++; continue; }
    const differences = pairs.map(([a, b]) => ({ success: Number(a.grade.success) - Number(b.grade.success),
      quality: a.grade.quality - b.grade.quality,
      cost: a.pendingMicrousd || b.pendingMicrousd ? null : a.costMicrousd - b.costMicrousd,
      latency: a.latency - b.latency }));
    rows.push({ task, stratum: matches[0].stratum, repeats: pairs.length,
      ...Object.fromEntries(['success', 'quality', 'cost', 'latency'].map(key =>
        [key, differences.some(row => row[key] === null) ? null : mean(differences.map(row => row[key]))])) });
  }
  const groups = scope.map(stratum => rows.filter(row => row.stratum === stratum));
  const estimate = Object.fromEntries(['success', 'quality', 'cost', 'latency'].map(key => [key,
    groups.every(group => group.length && group.every(row => row[key] !== null)) ? mean(groups.map(g => mean(g.map(row => row[key])))) : null]));
  return { left, right, scope, tasks: rows.length, incompleteTasks,
    discordant: { leftOnly: rows.filter(row => row.success > 0).length, rightOnly: rows.filter(row => row.success < 0).length },
    estimate, interval95: bootstrap(groups, plan, [left, right, scope]), rows };
}

function pareto(rows) {
  const comparable = rows.filter(row => row.unmeasured === 0 && row.pendingMicrousd === 0 && row.successRate !== null);
  return comparable.filter(row => !comparable.some(other => other.successRate >= row.successRate &&
    other.costMicrousd <= row.costMicrousd && other.p95 <= row.p95 && (other.successRate > row.successRate ||
      other.costMicrousd < row.costMicrousd || other.p95 < row.p95))).map(row => row.arm);
}

function searchComparison(plan, observations) {
  const graphIds = Object.keys(plan.graphs);
  if (plan.phase !== 'exploration' || graphIds.length < 6) return null;
  const ids = randomized(graphIds, 'designer-seed-61');
  const taskRanking = Object.fromEntries(strata.map(stratum => [stratum,
    randomized([...new Set(observations.filter(row => row.stratum === stratum).map(row => row.task))], 9820)]));
  const train = new Set(Object.values(taskRanking).flatMap(rows => rows.slice(0, Math.max(1, Math.floor(rows.length / 2)))));
  const rowsFor = (arm, selection) => observations.filter(row => row.arm === arm && train.has(row.task) === selection && row.status !== 'unmeasured');
  const performance = (arm, selection) => counts(arm, rowsFor(arm, selection));
  const rank = candidates => [...candidates].sort((a, b) => (performance(b, true).successRate ?? -1) -
    (performance(a, true).successRate ?? -1) || a.localeCompare(b));
  const initial = ids.slice(0, 3);
  const mutations = {
    whiteboard: ['whiteboard-summary', 'council'], council: ['whiteboard', 'independent'], 'critique-loop': ['single-review', 'chain'],
    ring: ['hybrid', 'council'], dynamic: ['chain', 'critique-loop'],
  };
  const random = ids.slice(0, 6);
  const guided = [...initial, ...new Set([...(mutations[rank(initial)[0]] ?? []), ...ids.slice(3)])]
    .filter((id, i, all) => all.indexOf(id) === i && graphIds.includes(id)).slice(0, 6);
  const describe = candidates => {
    const champion = rank(candidates)[0];
    const calibration = candidates.flatMap(arm => rowsFor(arm, true));
    return { candidates, champion, designCostMicrousd: calibration.reduce((sum, row) => sum + row.costMicrousd, 0),
      designPendingMicrousd: calibration.reduce((sum, row) => sum + row.pendingMicrousd, 0),
      designTrials: calibration.length, execution: performance(champion, false) };
  };
  return { method: 'development-only retrospective budget-matched workflow search over a fixed candidate pool',
    designTasks: [...train], random: describe(random), performanceGuided: describe(guided) };
}

function nextDecision(plan, metrics, comparisons) {
  if (plan.phase !== 'confirmation' || plan.provider === 'offline') return {
    choice: 'retain-control', evidence: plan.provider === 'offline' ? 'scripted-behavior-only' : 'development-only',
    next: 'new live matched confirmation after calibration and development selection',
  };
  const selected = unseal(plan.selection);
  const match = comparisons.find(row => row.left === selected.finalist && row.right === selected.control && row.scope.length === 3);
  const candidate = metrics.find(row => row.arm === selected.finalist);
  const control = metrics.find(row => row.arm === selected.control);
  const c = plan.criterion;
  const fair = match?.interval95 && match.incompleteTasks === 0 && candidate.pendingMicrousd === 0 && control.pendingMicrousd === 0 &&
    candidate.critical <= control.critical && plan.estimate.appliedCaps[candidate.arm] === plan.estimate.appliedCaps[control.arm];
  if (fair && match.estimate.success >= c.qualityGain && match.interval95.success?.[0] > 0) {
    return { choice: 'adopt', arm: candidate.arm, criterion: 'quality' };
  }
  if (fair && control.costPerCorrect > 0 && candidate.costPerCorrect !== null &&
      candidate.costPerCorrect <= control.costPerCorrect * (1 - c.costReduction) &&
      match.interval95.quality?.[0] > c.qualityMargin && candidate.p95 <= control.p95 * c.p95Ratio) {
    return { choice: 'adopt', arm: candidate.arm, criterion: 'efficiency' };
  }
  if (fair && match.interval95.success?.[1] < 0) return { choice: 'retain-control', evidence: 'equivalent-compute-control-leads' };
  return { choice: 'extend-inconclusive', next: 'fresh holdout', ceilingMicrousd: 15_000_000 };
}

export function analyze(plan, traces, receipts) {
  const byId = new Map(traces.map(row => [row.id, row]));
  const linkedUsage = groupBy(receipts, row => row.trial);
  const observations = plan.trials.map(trial => {
    const trace = byId.get(trial.id);
    const usage = linkedUsage.get(trial.id) ?? [];
    const costMicrousd = usage.reduce((sum, row) => sum + (row.actual ?? 0), 0);
    const pendingMicrousd = usage.filter(row => row.status === 'pending').reduce((sum, row) => sum + row.quote, 0);
    const base = { id: trial.id, arm: trial.arm, task: trial.task.id, stratum: trial.task.stratum,
      block: trial.block, repetition: trial.repetition, provider: plan.provider, model: plan.model, costMicrousd, pendingMicrousd,
      ...(trial.mixedModel ? { mixedModel: trial.mixedModel, mixedActors: trial.mixedActors } : {}) };
    if (!trace) return { ...base, status: 'unmeasured', reason: usage.length ? 'interrupted-dispatch' : 'missing-trace' };
    const { result } = trace;
    return { ...base, status: result.status, reason: result.reason, recovered: result.recovered,
      grade: grade(trial.task, result.answer), latency: result.latency, criticalPath: result.criticalPath,
      work: result.work, calls: result.calls, shape: trace.shapeSha256, traceSha256: trace.sha256 };
  });
  const arms = plan.arms.map(arm => counts(arm, observations.filter(row => row.arm === arm)));
  const byStratum = strata.flatMap(stratum => plan.arms.map(arm =>
    ({ stratum, ...counts(arm, observations.filter(row => row.stratum === stratum && row.arm === arm)) })));
  const comparisons = plan.arms.flatMap((arm, i) => plan.arms.slice(i + 1).flatMap(other => {
    const preferred = plan.selection?.finalist === other ? [other, arm] : [arm, other];
    return [pair(...preferred, observations, plan), ...strata.map(stratum => pair(...preferred, observations, plan, [stratum]))];
  }));
  const referenceSets = Object.fromEntries(strata.map(stratum => [stratum, byStratum.filter(row =>
    row.stratum === stratum && !['oracle', 'cheap'].includes(row.arm) && row.unmeasured === 0)
    .sort((a, b) => b.successRate - a.successRate || a.critical - b.critical || a.costMicrousd - b.costMicrousd || a.p95 - b.p95)
    .slice(0, 1).map(row => row.arm)]));
  const failures = Object.fromEntries([...groupBy(observations.filter(row => !row.grade?.success), row => row.reason)]
    .map(([reason, rows]) => [reason === 'final-artifact' ? 'verified-wrong-answer' : reason, rows.length]));
  const hindsight = [...groupBy(observations.filter(row => !['oracle', 'cheap'].includes(row.arm)), row => row.task)]
    .filter(([, rows]) => rows.some(row => row.grade?.success)).length;
  const byGraph = Object.fromEntries(Object.entries(plan.graphs).map(([id, graph]) => [id, structuralKey(unseal(graph))]));
  const sameExecution = [...groupBy(observations.filter(row => row.shape), row => row.task + ':' + row.shape)]
    .filter(([, rows]) => new Set(rows.map(row => row.arm)).size > 1)
    .map(([key, rows]) => ({ caseAndShape: key, arms: [...new Set(rows.map(row => row.arm))].sort() }));
  return { version: 'ArchitectureReport/v1', planSha256: plan.sha256, phase: plan.phase,
    experiment: plan.experiment, level: plan.level, provider: plan.provider, model: plan.model,
    arms, strata: byStratum, paired: comparisons, pareto: pareto(arms.filter(row => row.arm !== 'oracle')),
    paretoByStratum: Object.fromEntries(strata.map(stratum => [stratum, pareto(byStratum.filter(row => row.stratum === stratum && row.arm !== 'oracle'))])),
    bestByStratum: referenceSets, failures, diagnosticHindsightSuccessfulTasks: hindsight, structuralKeys: byGraph, sameExecution,
    ablations: ablations.map(([a, b]) => ({ arms: [a, b], observed: comparisons.some(row => row.left === a && row.right === b || row.left === b && row.right === a) })),
    search: searchComparison(plan, observations), decision: nextDecision(plan, arms, comparisons), observations };
}

export function coverage(plan, report, design) {
  const rows = design.covering.map(row => ({ kind: 'structural-design', status: 'generated', ...row }));
  for (const [id, graph] of Object.entries(plan.graphs)) {
    for (const stratum of strata) {
      const observed = report.strata.find(row => row.arm === id && row.stratum === stratum);
      rows.push({ kind: plan.provider === 'offline' ? 'fixture-arm' : 'live-arm', topology: id, stratum,
        status: observed.completed ? 'measured' : 'unmeasured', completed: observed.completed,
        scheduled: observed.scheduled, concurrency: graph.limits.concurrent,
        policy: graph.nodes.some(n => n.kind === 'decision') ? 'model' : 'fixed' });
    }
  }
  for (const id of factors.topology.filter(id => !plan.arms.includes(id))) rows.push({ kind: 'campaign', topology: id, status: 'omitted' });
  for (const row of design.invalidInteractions) rows.push({ kind: 'interaction', status: 'invalid', ...row });
  return rows;
}

export function formatReport(report, plan) {
  const money = n => n === null ? 'indefinido' : '$' + (n / 1e6).toFixed(6);
  const percent = n => n === null ? '—' : (n * 100).toFixed(1) + '%';
  return [
    '# Comparación de arquitecturas', '',
    'Fase **' + plan.phase + '**. Protocolo **' + plan.experiment + '**. Modelo **' + plan.model + '**.',
    report.provider === 'offline' ? 'Respuestas preparadas y reloj lógico. El resultado mide el funcionamiento del banco de pruebas.' :
      'Coste estimado a tarifa estándar sin caché a partir del uso comunicado. Las reservas pendientes aparecen por separado.',
    '', '| Brazo | Plan | Completados | Recuperados | Error | Sin medir | Acierto | Críticos | Gasto | Pendiente | Por intento | Por acierto | p50/p95 ms (n) |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
    ...report.arms.map(a => `| ${a.arm} | ${a.scheduled} | ${a.completed} | ${a.recovered} | ${a.errors} | ${a.unmeasured} | ${percent(a.successRate)} | ${a.critical} | ${money(a.costMicrousd)} | ${money(a.pendingMicrousd)} | ${money(a.costPerAttempt)} | ${money(a.costPerCorrect)} | ${a.p50 ?? '—'}/${a.p95 ?? '—'} (${a.latencyN}) |`),
    '', '## Diferencias pareadas', '',
    '| Comparación | Tareas | Discordantes a favor / en contra | Diferencia de acierto | IC 95% |',
    '| --- | ---: | --- | ---: | --- |',
    ...report.paired.filter(row => row.scope.length === 3 &&
      (row.left === plan.criterion.equivalentControl || row.right === plan.criterion.equivalentControl ||
        ['dynamic', plan.selection?.finalist].includes(row.left))).map(row =>
      `| ${row.left} − ${row.right} | ${row.tasks} | ${row.discordant.leftOnly} / ${row.discordant.rightOnly} | ${percent(row.estimate.success)} | ${row.interval95?.success?.map(percent).join(' a ') ?? 'muestra insuficiente'} |`),
    '', 'Frontera observada ' + (report.pareto.join(', ') || 'indeterminada') + '.',
    ...Object.entries(report.bestByStratum).map(([stratum, arms]) => '- ' + stratum + ' · ' + (arms.join(', ') || 'indeterminado')),
    '', 'La comparación por estrato, las ablaciones, los fallos, el camino crítico y las observaciones individuales están en [report.json](report.json).',
    '', '## Decisión', '', report.decision.choice === 'retain-control' ?
      'Conservar el control mientras se obtiene confirmación pareada con respuestas de un proveedor.' :
      report.decision.choice === 'extend-inconclusive' ? 'Comparación inconclusa. Ampliar en una cohorte nueva con hasta $15 para confirmación.' :
      'Adoptar ' + report.decision.arm + ' bajo el criterio sellado ' + report.decision.criterion + '.', '',
  ].join('\n');
}
