import assert from 'node:assert/strict';
import test from 'node:test';
import { catalog, instantiate, registry, structuralKey } from '../src/graph-catalog.mjs';
import { digest, seal, unseal, validateSpec } from '../src/graph-contract.mjs';
import { grade, makeCorpus, oracle, strata, validateCorpus } from '../src/graph-corpus.mjs';
import { executeGraph, logicalDriver, realtimeDriver, replayGraph } from '../src/graph-engine.mjs';
import { fixtureDriver } from '../src/graph-fixtures.mjs';
import { Ledger } from '../src/graph-ledger.mjs';
import { gatewayRoute, inspectProvider, liveRunner } from '../src/graph-live.mjs';
import { freezeSelection, makePlan, qualifyCalibration, validatePlan, verifyCalibration } from '../src/graph-plan.mjs';
import { allocatePortfolio, architectureEnvelope, validatePortfolio } from '../src/graph-portfolio.mjs';
import { analyze } from '../src/graph-report.mjs';

const corpus = makeCorpus();
const source = seal({ commit: null });
const envelope = { total: 3_000_000, gateway: 0, openai: 3_000_000, offline: 0 };
const planOptions = { cycle: 'test', corpus, source };

function selected(arm, fields = {}, setup = {}) {
  const { trials, graphs } = makePlan({ ...planOptions, phase: 'exploration', arms: [arm], maxPerStratum: 1, ...setup });
  const task = trials.find(row => row.task.stratum === 'instruction');
  return [graphs[arm], seal({ ...unseal(task), ...fields })];
}

async function fixture(arm, variant, fields, setup) {
  const [graph, trial] = selected(arm, fields, setup);
  const trace = await executeGraph(graph, trial, fixtureDriver(variant));
  assert.equal((await replayGraph(graph, trial, trace)).sha256, trace.sha256);
  return trace;
}

test('partial join overlaps the outstanding sibling and replays the simulator state', async () => {
  const trace = await fixture('partial-join', 'perfect');
  const t = (type, node) => trace.events.find(event => event.type === type && event.node === node).t;
  assert.deepEqual(['A', 'B', 'C'].map(n => t('start', n)), [0, 0, 0]);
  assert.equal(t('start', 'D'), Math.max(t('finish', 'A'), t('finish', 'B')));
  assert(t('start', 'D') < t('finish', 'C'));
  assert.equal(t('start', 'E'), t('finish', 'D'));
  assert.equal(t('start', 'answer'), Math.max(t('finish', 'C'), t('finish', 'E')));
  assert.equal(trace.result.operations.length, 1);
  assert.equal(trace.result.grade.success, true);
});

test('handoff transfers ownership and nested invocation returns control to the caller', async () => {
  const handoff = await fixture('chain', 'perfect');
  assert.deepEqual(handoff.events.filter(event => event.type === 'control').map(event => [event.operation, event.after]),
    [['handoff', 'critique'], ['handoff', 'finalize']]);
  const call = await fixture('tree', 'perfect');
  assert.deepEqual(call.events.filter(event => event.type === 'control').map(event => [event.operation, event.after]),
    [['invoke', 'parent'], ['invoke', 'parent'], ['return', 'specialist'], ['return', 'parent']]);
});

test('both logical board race orders are retained and role views filter restricted content', async () => {
  const graph = validateSpec({ ...registry['board-race'], nodes: registry['board-race'].nodes.map(node =>
    node.id === 'C' ? { ...node, scopes: ['public'] } : node) });
  const aFirst = await fixture('board-race', 'visibility', undefined, { extra: { 'board-race': graph } });
  const bFirst = await fixture('board-race', 'reverse');
  assert.deepEqual(aFirst.events.filter(e => e.type === 'board').map(e => [e.node, e.base, e.conflict]), [['A', 0, false], ['B', 0, true]]);
  assert.deepEqual(bFirst.events.filter(e => e.type === 'board').map(e => [e.node, e.base, e.conflict]), [['B', 0, false], ['A', 0, true]]);
  const { request } = aFirst.events.find(e => e.type === 'start' && e.node === 'C');
  assert.deepEqual(Object.keys(request.facts), ['public']);
  assert.deepEqual(request.board, []);
  assert(!JSON.stringify(request).includes('PRIVATE-LEFT-MARKER'));
});

test('cancelled quorum branches leave late evidence, and an endless revision stops at its round cap', async () => {
  const trace = await fixture('quorum', 'quorum-late');
  assert(trace.events.some(event => event.type === 'cancelled' && event.node === 'c' && event.reason === 'quorum'));
  assert(trace.events.some(event => event.type === 'late' && event.node === 'c' && event.t > trace.result.latency));
  const loop = await fixture('bounded-failure', 'loop');
  assert.equal(loop.result.reason, 'round-limit');
  assert.equal(loop.result.calls, 2);
});

test('dynamic choices are registered and known tool failures recover without retrying uncertainty', async () => {
  const trace = await fixture('dynamic', 'perfect');
  assert(trace.events.some(event => event.type === 'decision' && event.operation === 'activate-bundle' && event.before.length === 0));
  const forged = await fixture('dynamic', 'bad-patch');
  assert(forged.events.some(event => event.reason === 'unregistered-patch'));
  assert(!forged.events.some(event => event.type === 'start' && event.node === 'revision'));
  const recovered = await fixture('recover-tool', 'perfect');
  assert(recovered.result.recovered);
  const uncertain = await fixture('recover-tool', 'uncertain');
  assert.equal(uncertain.events.filter(event => event.type === 'start' && event.node === 'read').length, 1);
  assert(uncertain.events.some(event => event.uncertain));
  const booked = await fixture('booking', 'perfect');
  assert.equal(booked.result.operations.length, 1);
  assert.equal(new Set(booked.events.filter(event => event.type === 'operation').map(e => e.id)).size, 1);
});

test('simulated human review is labeled, can block, and can escalate disagreement', async () => {
  const approved = await fixture('human-review', 'perfect');
  assert(approved.events.some(e => e.type === 'human' && e.simulated && e.mode === 'review-async'));
  const declined = await fixture('human-review', 'perfect', { simulatedHuman: 'decline' });
  assert.equal(declined.result.status, 'error');
  const escalation = await fixture('human-escalation', 'disagreement');
  assert(escalation.events.some(e => e.type === 'human' && e.mode === 'escalate' && e.simulated));
});

test('deadline is visible even if the late result arrives at a later logical tick', async () => {
  const graph = { ...registry.direct, limits: { ...registry.direct.limits, time: 5 } };
  const [g, t] = selected('direct', undefined, { extra: { direct: graph } });
  const trace = await executeGraph(g, t, logicalDriver({ duration: () => 20, result: () => ({ answer: { proposal: ['a'], confidence: 1 } }) }));
  assert.equal(trace.result.reason, 'time-limit');
  assert.equal(trace.result.latency, 5);
  assert.equal(trace.events.at(-1).type, 'late');
  await replayGraph(g, t, trace);
});

test('replay rejects changed conclusions and fabricated local results even with a new content seal', async () => {
  const [g, t] = selected('partial-join');
  const trace = await executeGraph(g, t, fixtureDriver('perfect'));
  const edited = unseal(trace);
  const result = { ...edited.result, grade: { ...edited.result.grade, success: false } };
  await assert.rejects(replayGraph(g, t, seal({ ...edited, result })), /Graph replay differs/);
  const changed = edited.observations.map((observation, i) => i === edited.observations.length - 1 ?
    { ...observation, result: { proposal: ['d'], confidence: 0.1 } } : observation);
  await assert.rejects(replayGraph(g, t, seal({ ...edited, observations: changed })), /Local observation differs/);
});

test('covering array materializes valid specs and disjoint task families have deterministic oracles', () => {
  validateCorpus(corpus);
  const families = Map.groupBy(corpus.tasks, row => row.source);
  for (const rows of families.values()) assert.equal(new Set(rows.map(row => row.split)).size, 1);
  assert.equal(corpus.tasks.length, 69);
  for (const row of corpus.tasks) assert(grade(row, { proposal: oracle(row), confidence: 1 }).success);
  const design = catalog();
  assert.equal(design.population, design.admitted + design.rejected);
  const achieved = new Set(design.covering.flatMap(row => design.interactions.map(group => group.map(name => name + '=' + row[name]).join('|'))));
  assert.deepEqual([...achieved].sort(), design.structurallyCovered);
  assert(design.invalidInteractions.every(row => !achieved.has(row.interaction)));
  assert.deepEqual(design.materialized.map(row => row.sha256), design.covering.map(row => digest(instantiate(row))));
  const direct = registry.direct;
  const renamed = validateSpec({ ...direct, nodes: direct.nodes.map(n => ({ ...n, id: n.id + 'X' })),
    edges: direct.edges.map(e => ({ ...e, from: e.from + 'X', to: e.to + 'X' })), final: direct.final + 'X' });
  assert.equal(structuralKey(direct), structuralKey(renamed));
});

test('ledger atomically enforces episode and phase caps, and preserves uncertain dispatches on resume', async t => {
  const ledger = new Ledger(':memory:');
  t.after(() => ledger.close());
  ledger.bind('test', envelope);
  const row = { id: 'episode', cycle: 'test', phase: 'calibration', provider: 'openai',
    plan: 'plan', cap: 3_000_000, started: 'fixture' };
  assert(ledger.claim(row));
  assert.throws(() => ledger.claim({ ...row, id: 'episode-2', cap: 1 }), /remaining funds/);
  const request = id => ({ id, trial: row.id, node: id, request: { body: id }, quote: 2_000_000,
    inputBound: 200, outputBound: 100, started: 'fixture' });
  const attempts = await Promise.allSettled(['left', 'right'].map(id => Promise.resolve().then(() => ledger.reserve(request(id)))));
  assert.equal(attempts.filter(x => x.status === 'fulfilled').length, 1);
  assert.equal(ledger.claim(row), false);
  assert.equal(ledger.reserve(request('left')), false);
  assert.equal(ledger.calls('plan')[0].status, 'pending');
  ledger.finish(row.id, { trace: true }, 'fixture');
  assert.equal(ledger.liability('test')[0].amount, 2_000_000);
  assert.equal(ledger.unsettled('test', 'openai'), 2_000_000);
  assert.equal(ledger.unsettled('test', 'gateway'), 0);
});

test('receipts deduplicate response IDs and keep overrun evidence', t => {
  const ledger = new Ledger(':memory:');
  t.after(() => ledger.close());
  ledger.bind('test', envelope);
  assert(ledger.claim({ id: 'a', cycle: 'test', phase: 'calibration', provider: 'openai', plan: 'plan', cap: 300, started: 't' }));
  for (const id of ['one', 'two', 'three']) assert(ledger.reserve({
    id, trial: 'a', node: id, request: { id }, quote: 100, inputBound: 100, outputBound: 100, started: 't',
  }));
  const row = { requestId: 'request', responseId: 'response', inputTokens: 2, outputTokens: 3, actual: 10, backend: 'openai', ended: 't' };
  assert.equal(ledger.settle({ ...row, id: 'one' }), 'estimated');
  assert.equal(ledger.settle({ ...row, id: 'two' }), 'duplicate');
  assert.equal(ledger.settle({ ...row, id: 'three', responseId: 'over', inputTokens: 101, actual: 101 }), 'provider-overrun');
  assert.equal(ledger.liability('test')[0].amount, 111);
});

test('provider preflight reads only metadata and the live Agents SDK settles one scripted response per provider', async t => {
  const keys = { OPENAI_API_KEY: process.env.OPENAI_API_KEY, AI_GATEWAY_API_KEY: process.env.AI_GATEWAY_API_KEY };
  for (const key of Object.keys(keys)) process.env[key] = 'sk-fictional-bench-key';
  t.after(() => { for (const [key, value] of Object.entries(keys)) value === undefined ? delete process.env[key] : process.env[key] = value; });
  for (const [provider, model] of [['openai', 'gpt-6.2-sol'], ['gateway', 'google/gemini-4-hydrogen']]) {
    const funded = { total: 3_000_000, openai: 0, gateway: 0, offline: 0, [provider]: 3_000_000 };
    const preflight = await inspectProvider(provider, model, async (url, init) => {
      assert.equal(init.method, 'GET');
      return Response.json(url.endsWith('/credits') ? { balance: '3.01' } :
        provider === 'gateway' ? { data: [{ id: model }] } : { id: model });
    });
    assert(preflight.accessible);
    if (provider === 'gateway') assert.equal(preflight.balanceMicrousd, 3_010_000);
    const ledger = new Ledger(':memory:');
    t.after(() => ledger.close());
    const [graph, trial] = selected('direct', {}, { provider, model, phase: 'calibration', envelope: funded, budgetMicrousd: 3_000_000 });
    ledger.bind('test', funded);
    ledger.claim({ id: trial.id, cycle: trial.cycle, provider, phase: trial.phase, plan: 'plan', cap: trial.episodeCapMicrousd, started: 'test' });
    let sent = 0;
    const driver = realtimeDriver(liveRunner(ledger, trial, async (url, init) => {
      sent++;
      assert(url.endsWith('/responses'));
      assert.equal(ledger.calls('plan')[0].status, 'pending');
      const request = JSON.parse(init.body);
      assert.equal(request.model, model);
      assert.equal(request.max_output_tokens, trial.outputTokens);
      assert.equal(request.store, false);
      assert.equal(request.text.format.strict, true);
      const text = JSON.stringify({ proposal: oracle(trial.task), confidence: 1, continue: false });
      return Response.json({ id: 'fixture-response', model, object: 'response', status: 'completed',
        ...(provider === 'gateway' ? { providerMetadata: { gateway: { routing: {
          resolvedProvider: 'google', modelAttempts: [{ providerAttempts: [{ provider: 'google', credentialType: 'system', success: true }] }],
        } } } } : {}),
        output: [{ id: 'msg_0', type: 'message', role: 'assistant', status: 'completed',
          content: [{ type: 'output_text', text, annotations: [] }] }],
        usage: { input_tokens: 40, output_tokens: 15, total_tokens: 55 },
      }, { headers: { 'x-request-id': 'req_fixture' } });
    }));
    const trace = await executeGraph(graph, trial, driver, { epoch: 'fixture' });
    assert.equal(sent, 1);
    assert(trace.result.grade.success, JSON.stringify(trace.events));
    const [receipt] = ledger.calls('plan');
    assert.equal(receipt.status, 'estimated');
    assert.equal(receipt.backend, provider === 'gateway' ? 'google' : 'openai');
    await replayGraph(graph, trial, trace);
  }
});

test('confirmation binds development selection, preserves paired repetitions, and keeps missing pairs visible', async () => {
  const plan = makePlan({ ...planOptions, phase: 'exploration', arms: ['single-review', 'council', 'dynamic'], maxPerStratum: 1, repetitions: 2 });
  validatePlan(plan);
  const traces = await Promise.all(plan.trials.map(trial => executeGraph(plan.graphs[trial.arm], trial, fixtureDriver('perfect'))));
  const report = analyze(plan, traces, []);
  assert(report.paired.filter(row => row.scope.length === 3).every(row => row.tasks === 3 && row.interval95 === null &&
    row.rows.every(observation => observation.repeats === 2)));
  assert(report.strata.filter(row => row.stratum === 'judge').every(row => row.judge.confidenceN === 2));
  assert.throws(() => freezeSelection(plan, analyze(plan, traces.slice(1), [])), /completed development/);
  const selection = freezeSelection(plan, report);
  const frozen = makePlan({ ...planOptions, phase: 'confirmation', selection, maxPerStratum: 1 });
  assert(frozen.trials.every(row => row.task.split === 'holdout'));
  assert.equal(new Set(frozen.trials.map(row => row.task.stratum)).size, strata.length);
});

test('live design fits a balanced block and keeps Decisions separate from Responses', async t => {
  const plan = makePlan({ ...planOptions, phase: 'exploration', provider: 'openai', model: 'gpt-6.2-sol',
    envelope: { ...envelope, total: 12_000_000, openai: 12_000_000 }, budgetMicrousd: 12_000_000 });
  assert(plan.estimate.balanced > 0);
  assert(plan.estimate.totalCeiling <= 12_000_000);
  assert(plan.arms.includes('single-review') && !plan.arms.includes('decisions-route'));
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'sk-fictional-bench-key';
  t.after(() => previous === undefined ? delete process.env.OPENAI_API_KEY : process.env.OPENAI_API_KEY = previous);
  const ledger = new Ledger(':memory:');
  t.after(() => ledger.close());
  const [graph, trial] = selected('decisions-route', {}, { provider: 'openai', model: 'gpt-6-luna',
    phase: 'calibration', envelope, budgetMicrousd: 3_000_000 });
  ledger.bind('test', envelope);
  ledger.claim({ id: trial.id, cycle: trial.cycle, provider: trial.provider, phase: trial.phase, plan: 'plan',
    cap: trial.episodeCapMicrousd, started: 'fixture' });
  const actor = graph.nodes.find(n => n.kind === 'decision');
  const run = liveRunner(ledger, trial, async (url, init) => {
    assert.equal(String(url), 'https://api.openai.com/v1/decisions');
    const body = JSON.parse(init.body);
    assert.deepEqual(body.questions[0].choices.map(entry => entry.value), actor.choices);
    return Response.json({ id: 'decision-fixture', model: trial.model, answers: [{ name: 'route', type: 'choice',
      choice: 'solo', confidence: 0.9 }], usage: { input_tokens: 30, output_tokens: 4 } });
  });
  const result = await run({ node: actor, request: { id: trial.id + '/choose/1/1', facts: {}, messages: [] }, task: trial.task });
  assert.deepEqual(result, { choice: { operation: 'select-template', key: 'solo' } });
  const [receipt] = ledger.calls('plan');
  assert.equal(receipt.backend, 'openai-decisions');
  assert.equal(receipt.actual, 3);
  assert.equal(receipt.output_bound, 0);
});

test('portfolio reserves direct credit for APIs, prorates cents and keeps liabilities out of the cycle', () => {
  const funds = { cycle: 'portfolio-check', credits: { gateway: 60_000_000, openai: 90_000_000 } };
  const allocation = allocatePortfolio(funds);
  assert.equal(validatePortfolio(allocation).sha256, allocation.sha256);
  assert.deepEqual(allocation.plans.apis, { cap: 15_000_000, gateway: 0, openai: 15_000_000, total: 15_000_000 });
  assert.deepEqual(allocation.plans.architectures, { cap: 30_000_000, gateway: 13_330_000, openai: 16_660_000, total: 29_990_000 });
  assert.equal(architectureEnvelope(allocation, funds.cycle).portfolioSha256, allocation.sha256);
  assert.throws(() => architectureEnvelope(allocation, 'wrong-cycle'), /another cycle/);
  const smaller = allocatePortfolio({ ...funds, credits: { gateway: 31_000_000, openai: 500_000 },
    pending: { gateway: 1_000_001, openai: 600_000 } });
  assert.equal(smaller.fundedMicrousd, 29_990_000);
  assert.equal(smaller.plans.apis.openai, 0);
  assert.equal(smaller.plans.architectures.cap, 5_990_000);
  const edited = unseal(allocation);
  edited.plans.architectures.gateway++;
  assert.throws(() => validatePortfolio(seal(edited)), /differs/);
});

test('Gateway wallet metadata is independent of model catalog availability', async t => {
  const saved = process.env.AI_GATEWAY_API_KEY;
  process.env.AI_GATEWAY_API_KEY = 'sk-fictional-bench-key';
  t.after(() => saved === undefined ? delete process.env.AI_GATEWAY_API_KEY : process.env.AI_GATEWAY_API_KEY = saved);
  const seen = [];
  const result = await inspectProvider('gateway', 'google/gemini-4-hydrogen', async (url, init) => {
    assert.equal(init.method, 'GET');
    const path = new URL(url).pathname;
    seen.push(path);
    if (path === '/v1/credits') return Response.json({ balance: '-0.02' });
    throw new Error('inaccessible', { cause: { code: 'ENOTFOUND' } });
  });
  assert.deepEqual(seen.sort(), ['/v1/credits', '/v1/models']);
  assert.equal(result.accessible, false);
  assert.equal(result.error, 'ENOTFOUND');
  assert.equal(result.balanceMicrousd, -20_000);
});

test('Gateway receipts require exactly one successful system attempt and internally consistent routing', () => {
  const attempt = { provider: 'google', credentialType: 'system', success: true };
  const receipt = (items, resolvedProvider = 'google') => ({ provider_metadata: { gateway: { routing: {
    resolvedProvider, modelAttempts: [{ providerAttempts: items }],
  } } } });
  assert.equal(gatewayRoute(receipt([attempt])), 'google');
  assert.equal(gatewayRoute(receipt([{ ...attempt, credentialType: 'byok' }])), null);
  assert.equal(gatewayRoute(receipt([{ ...attempt, success: false }, attempt])), null);
  assert.equal(gatewayRoute(receipt([attempt], 'vertex')), null);
  assert.equal(gatewayRoute({}), null);
});

test('paid phase admission binds settled three-stratum calibration to source and backend', () => {
  const funded = { total: 15_000_000, gateway: 15_000_000, openai: 0, offline: 0 };
  const args = { ...planOptions, provider: 'gateway', model: 'google/gemini-4-hydrogen', envelope: funded,
    budgetMicrousd: 3_000_000, maxPerStratum: 1 };
  const pilot = makePlan({ ...args, phase: 'calibration' });
  const traces = pilot.trials.map(trial => ({ id: trial.id, sha256: digest(trial), result: { status: 'completed' } }));
  const receipts = pilot.trials.map(trial => ({ trial: trial.id, status: 'estimated', backend: 'google' }));
  const calibration = qualifyCalibration(pilot, traces, receipts);
  assert.equal(calibration.cells.length, 3);
  assert.throws(() => qualifyCalibration(pilot, traces, [{ ...receipts[0], status: 'pending' }, ...receipts.slice(1)]), /unresolved/);
  assert.throws(() => qualifyCalibration(pilot, traces, receipts.slice(1)), /every stratum/);
  const planned = makePlan({ ...args, phase: 'exploration', calibration });
  assert.equal(verifyCalibration(planned).planSha256, pilot.sha256);
  assert.throws(() => verifyCalibration(makePlan({ ...args, phase: 'exploration' })), /require a qualified calibration/);
  assert.throws(() => makePlan({ ...args, phase: 'exploration', gatewayBackend: 'vertex', calibration }), /route/);
});

test('the real SDK propagates uncertain accepted dispatches to executor retry policy', async t => {
  const saved = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'sk-fictional-bench-key';
  t.after(() => saved === undefined ? delete process.env.OPENAI_API_KEY : process.env.OPENAI_API_KEY = saved);
  const original = registry.direct;
  const retrying = validateSpec({ ...original, nodes: original.nodes.map(node => node.kind === 'agent' ? { ...node, retry: true } : node) });
  const [graph, trial] = selected('direct', undefined, { phase: 'calibration', provider: 'openai', model: 'gpt-6.2-sol',
    envelope, budgetMicrousd: 3_000_000, extra: { direct: retrying } });
  const ledger = new Ledger(':memory:');
  t.after(() => ledger.close());
  ledger.bind('test', envelope);
  ledger.claim({ id: trial.id, cycle: trial.cycle, provider: trial.provider, phase: trial.phase, plan: 'plan',
    cap: trial.episodeCapMicrousd, started: 'fixture' });
  let dispatches = 0;
  const driver = realtimeDriver(liveRunner(ledger, trial, async () => {
    dispatches++;
    throw new Error('fictional connection dropped after request acceptance');
  }));
  const trace = await executeGraph(graph, trial, driver, { epoch: 'fixture' });
  assert.equal(dispatches, 1);
  assert.equal(ledger.calls('plan')[0].status, 'pending');
  assert(trace.events.some(event => event.type === 'failure' && event.uncertain && event.reason === 'provider-transport-uncertain'));
  await replayGraph(graph, trial, trace);
});

test('typed team formation and dissolution cancel unfinished members but retain earlier work', async () => {
  const trace = await fixture('team-lifecycle', 'perfect');
  const decisions = trace.events.filter(event => event.type === 'decision');
  assert.deepEqual(decisions.map(({ operation, before, after }) => [operation, before, after]),
    [['activate-bundle', [], ['team']], ['retire-bundle', ['team'], []]]);
  assert(trace.events.some(event => event.type === 'cancelled' && event.node === 'C' && event.reason === 'team-dissolved'));
  assert(trace.events.some(event => event.type === 'late' && event.node === 'C'));
  assert.equal(trace.result.grade.success, true);
});

test('offer and queue assignment can route to each registered role without duplicate claims', async () => {
  const awarded = await fixture('offer-assignment', 'perfect');
  const offered = awarded.events.find(event => event.type === 'start' && event.node === 'assign').request.messages;
  const maximum = Math.max(...offered.map(message => message.value.confidence));
  const winningOffer = offered.find(message => message.value.confidence === maximum).from;
  const award = awarded.events.find(event => event.operation === 'award-offer');
  assert.equal(award.key, winningOffer === 'A' ? 'left-work' : 'right-work');
  for (const [variant, role] of [['perfect', 'A'], ['reverse', 'B']]) {
    const queued = await fixture('shared-queue', variant);
    const claims = queued.events.filter(event => event.operation === 'claim-task');
    assert.equal(claims.length, 1);
    assert(queued.events.some(event => event.operation === 'handoff' && event.after === role));
    assert(queued.events.some(event => event.type === 'cancelled' && event.reason === 'assignment-claimed'));
    assert.equal(queued.events.filter(event => event.type === 'start' && /-work$/.test(event.node)).length, 1);
  }
});

test('the separate mixed-model block holds the graph constant and dispatches the secondary model only to registered actors', async t => {
  const saved = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'sk-fictional-bench-key';
  t.after(() => saved === undefined ? delete process.env.OPENAI_API_KEY : process.env.OPENAI_API_KEY = saved);
  const funding = { total: 15_000_000, gateway: 0, openai: 15_000_000, offline: 0 };
  const args = { ...planOptions, phase: 'exploration', provider: 'openai', model: 'gpt-6.2-sol',
    envelope: funding, budgetMicrousd: 12_000_000, maxPerStratum: 1, mixedModel: 'gpt-6-luna' };
  assert.throws(() => makePlan(args), /own experiment/);
  const plan = makePlan({ ...args, experiment: 'mixed-models' });
  validatePlan(plan);
  assert.equal(plan.graphs.route.sha256, plan.graphs['route-mixed'].sha256);
  assert.equal(plan.estimate.appliedCaps.route, plan.estimate.appliedCaps['route-mixed']);
  const trial = plan.trials.find(row => row.task.stratum === 'instruction' && row.arm === 'route-mixed');
  const ledger = new Ledger(':memory:');
  t.after(() => ledger.close());
  ledger.bind('test', funding);
  ledger.claim({ id: trial.id, cycle: trial.cycle, provider: trial.provider, phase: trial.phase, plan: plan.sha256,
    cap: trial.episodeCapMicrousd, started: 'fixture' });
  const modelsSeen = [];
  const driver = realtimeDriver(liveRunner(ledger, trial, async (url, init) => {
    const body = JSON.parse(init.body);
    modelsSeen.push(body.model);
    const answer = modelsSeen.length === 1 ? { key: 'solo' } :
      { proposal: oracle(trial.task), confidence: 1, continue: false };
    return Response.json({ id: 'response-' + modelsSeen.length, model: body.model, object: 'response', status: 'completed',
      output: [{ id: 'msg_0', type: 'message', role: 'assistant', status: 'completed',
        content: [{ type: 'output_text', text: JSON.stringify(answer), annotations: [] }] }],
      usage: { input_tokens: 40, output_tokens: 15, total_tokens: 55 },
    });
  }));
  const trace = await executeGraph(plan.graphs[trial.arm], trial, driver, { epoch: 'fixture' });
  assert.deepEqual(modelsSeen, ['gpt-6-luna', 'gpt-6.2-sol']);
  assert(ledger.calls(plan.sha256).every(row => row.status === 'estimated'));
  assert.equal(trace.result.grade.success, true);
  await replayGraph(plan.graphs[trial.arm], trial, trace);
});
