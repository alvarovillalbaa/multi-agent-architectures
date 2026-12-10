import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { auditUsage } from '../bin/audit-usage.mjs';

const archives = new URL('../docs/results/', import.meta.url);
const hash = value => createHash('sha256').update(value).digest('hex');

const fixtures = [
  ['2026/11-17/openai-one-factor-study', 105, 394, 391, 0],
  ['2026/11-17/openai-structured-router', 21, 50, 50, 0],
  ['2026/11-18/eve-native-one-factor', 105, 542, 535, 3],
  ['2026/11-18/eve-native-parallel-joint-factors', 24, 147, 147, 0],
  ['2026/11-18/eve-parallel-structured-final', 24, 146, 135, 2],
  ['2026/11-18/openai-parallel-joint-factors', 24, 118, 118, 0],
];

test('architecture usage assigns each receipt once and retains unlinked calls across archived campaigns', async () => {
  for (const [name, cases, total, attributed, noActor] of fixtures) {
    const report = await auditUsage(fileURLToPath(new URL(name + '/', archives)));
    assert.equal(report.cases.length, cases);
    assert.equal(report.transportUsage.receipts, total);
    assert.equal(report.attributedUsage.receipts, attributed);
    assert.equal(report.unattributedUsage.receipts, total - attributed);
    assert.equal(report.usageWithoutCompletedActor.receipts, noActor);
    assert.equal(report.cases.flatMap(item => item.completedActors).reduce((sum, actor) => sum + actor.usage.receipts, 0), attributed);
    for (const [key, value] of Object.entries(report.transportUsage)) {
      assert.equal(report.attributedUsage[key] + report.unattributedUsage[key], value, name + ' ' + key);
    }
    if (name.endsWith('/openai-one-factor-study')) {
      const retained = JSON.parse(await readFile(new URL(`${name}/results.json`, archives)));
      const rejectedRoutes = retained.runs.filter(run => run.status === 'infrastructure_error');
      assert.equal(rejectedRoutes.length, 3);
      for (const run of rejectedRoutes) {
        const cell = report.cases.find(item => item.taskId === run.taskId &&
          JSON.stringify(item.profile) === JSON.stringify(run.profile));
        assert.equal(cell?.replayStatus, 'scored');
        assert.equal(cell?.passed, false);
      }
    }
  }
});

async function fixture(t, name, mutate) {
  const prefix = new URL(name + '/', archives);
  const directory = await mkdtemp(join(tmpdir(), 'architecture-usage-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const [plan, results, events, replay] = await Promise.all(['plan.json', 'results.json', 'events.jsonl', 'replay.json']
    .map(file => readFile(new URL(file, prefix), 'utf8')));
  const output = JSON.parse(results);
  const journal = events.trim().split('\n').map(JSON.parse);
  mutate(output, journal);
  const resultBytes = JSON.stringify(output) + '\n';
  const eventBytes = journal.map(event => JSON.stringify(event)).join('\n') + '\n';
  const proof = { ...JSON.parse(replay), resultsSha256: hash(resultBytes), eventsSha256: hash(eventBytes) };
  await Promise.all([
    writeFile(join(directory, 'plan.json'), plan), writeFile(join(directory, 'results.json'), resultBytes),
    writeFile(join(directory, 'events.jsonl'), eventBytes), writeFile(join(directory, 'replay.json'), JSON.stringify(proof) + '\n'),
  ]);
  return directory;
}

test('a rehashed journal still rejects altered OpenAI actor tokens and duplicate claims', async t => {
  const archive = '2026/11-18/openai-parallel-joint-factors';
  const altered = await fixture(t, archive, (results, events) => {
    const event = events.find(row => row.state === 'completed');
    event.usage[0].inputTokens++;
    results.runs.find(run => run.runId === event.runId).trace.find(row => row.ordinal === event.ordinal).usage[0].inputTokens++;
  });
  await assert.rejects(auditUsage(altered), /OpenAI actor tokens do not match/);
  const duplicate = await fixture(t, archive, (results, events) => {
    const [first, second] = events.filter(row => row.state === 'completed');
    const changed = { usage: first.usage, requestId: first.requestId };
    Object.assign(second, changed);
    Object.assign(results.runs.find(run => run.runId === second.runId).trace.find(row => row.ordinal === second.ordinal), changed);
  });
  await assert.rejects(auditUsage(duplicate), /belongs to more than one actor/);
});

test('usage readback rejects a verdict changed only in the replay file', async t => {
  const directory = await fixture(t, '2026/11-18/eve-native-parallel-joint-factors', () => {});
  const replayPath = join(directory, 'replay.json');
  const replay = JSON.parse(await readFile(replayPath, 'utf8'));
  const scoredIndex = replay.observations.findIndex(item => item.status === 'scored');
  assert.ok(scoredIndex >= 0);
  for (const mutate of [
    cell => { cell.grade.passed = !cell.grade.passed; },
    cell => { cell.status = 'infrastructure_error'; delete cell.grade; },
    cell => { cell.failureReason = 'invalid_route'; },
  ]) {
    const changed = structuredClone(replay);
    mutate(changed.observations[scoredIndex]);
    await writeFile(replayPath, JSON.stringify(changed) + '\n');
    await assert.rejects(auditUsage(directory), /Case outcome does not match the replay/);
  }
  await writeFile(replayPath, JSON.stringify(replay) + '\n');
  assert.equal((await auditUsage(directory)).cases.length, 24);
});

test('Eve compares Gateway sessions and labels receipt-only archives without a price claim', async t => {
  const name = '2026/11-18/eve-native-parallel-joint-factors';
  const misassigned = await fixture(t, name, (_, events) => {
    const first = events.find(event => event.type === 'eve-local-gateway');
    const other = events.find(event => event.type === 'eve-local-gateway' && event.sessionId !== first.sessionId);
    first.sessionId = other.sessionId;
  });
  await assert.rejects(auditUsage(misassigned), /Eve actor tokens or session identity/);
  const receiptsOnly = await fixture(t, name, (_, events) => {
    for (let index = events.length - 1; index >= 0; index--) {
      if (events[index].type === 'eve-local-gateway') events.splice(index, 1);
    }
  });
  const report = await auditUsage(receiptsOnly);
  assert.equal(report.evidence, 'Eve session receipts');
  assert.equal(report.transportUsage.receipts, 147);
  assert.equal(report.unattributedUsage.receipts, 0);
  assert.equal(Object.hasOwn(report.transportUsage, 'gatewayCostNanoUsd'), false);
});

for (const runtime of ['openai', 'eve']) {
  test(`${runtime} CLI attributes recorded usage and reservations to failed actors after replay`, { timeout: 10_000 }, async t => {
    const root = await mkdtemp(join(tmpdir(), 'architecture-usage-trace-'));
    t.after(() => rm(root, { recursive: true, force: true }));
    const directory = join(root, 'run');
    const transport = fileURLToPath(new URL('./fixtures/usage-transport.mjs', import.meta.url));
    const cli = (script, args, preload = []) => promisify(execFile)(process.execPath,
      [...preload, fileURLToPath(new URL(`../bin/${script}.mjs`, import.meta.url)), ...args],
      { env: { PATH: process.env.PATH, OPENAI_API_KEY: 'fixture', EVE_RESEARCH_URL: 'http://127.0.0.1:2000' } });
    const model = runtime === 'openai' ? 'gpt-6-luna' : 'google/gemini-2.5-flash';
    const args = ['--runtime', runtime, '--model', model, '--task', 'task-reconcile', '--architecture', 'parallel-council',
      '--factors', '--concurrency', '3', '--execute', '--out', directory];
    await assert.rejects(cli('run', args, ['--import', transport]), { code: 3 });
    const replayPath = join(directory, 'replay.json');
    await cli('replay-factors', [directory, replayPath]);
    const report = await auditUsage(directory);
    assert.deepEqual(await auditUsage(directory, { allowPartial: true }), report);
    assert.equal(report.cases.length, 7);
    assert.ok(report.cases.some(item => item.passed));
    assert.equal(report.unattributedUsage.receipts, 0);
    assert.equal(report.usageWithoutCompletedActor.receipts, 1);
    const invocations = report.cases.flatMap(item => item.invocationUsage);
    assert.equal(invocations.reduce((total, item) => total + item.usage.receipts, 0), report.transportUsage.receipts);
    const failed = invocations.filter(item => item.state === 'failed');
    assert.equal(failed.length, 2);
    const recorded = failed.find(item => item.usage.receipts === 1);
    assert.equal(recorded.usage.inputTokens, 9);
    assert.equal(recorded.usage.outputTokens, 7);
    assert.equal(recorded.reservedWithoutUsageMicrousd, 0);
    const reserved = failed.find(item => item.usage.receipts === 0);
    assert.ok(reserved.reservedMicrousd > 0);
    assert.equal(reserved.reservedWithoutUsageMicrousd, reserved.reservedMicrousd);

    const eventsPath = join(directory, 'events.jsonl');
    const events = (await readFile(eventsPath, 'utf8')).trim().split('\n').map(JSON.parse);
    const receipt = events.find(item => item.type === (runtime === 'openai' ? 'provider-usage' : 'eve-model-usage'));
    receipt.actorTrace.actorOrdinal = -1;
    const eventBytes = events.map(event => JSON.stringify(event)).join('\n') + '\n';
    const replay = JSON.parse(await readFile(replayPath, 'utf8'));
    await Promise.all([
      writeFile(eventsPath, eventBytes),
      writeFile(replayPath, JSON.stringify({ ...replay, eventsSha256: hash(eventBytes) }) + '\n'),
    ]);
    await assert.rejects(auditUsage(directory), /no open actor invocation|no matching reservation/);
  });
}

// T2. A valid final answer from the wrong model must remain unscored.
test('OpenAI CLI rejects a mismatched reported model and replays its unresolved reservation', { timeout: 10_000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'architecture-wrong-model-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, 'run');
  const transport = fileURLToPath(new URL('./fixtures/usage-transport.mjs', import.meta.url));
  const cli = (script, args, preload = []) => promisify(execFile)(process.execPath,
    [...preload, fileURLToPath(new URL(`../bin/${script}.mjs`, import.meta.url)), ...args],
    { env: { PATH: process.env.PATH, OPENAI_API_KEY: 'fixture', ARCHITECTURE_FIXTURE_WRONG_MODEL: '1' } });
  const model = 'gpt-6.2-sol';
  await assert.rejects(cli('run', ['--runtime', 'openai', '--model', model, '--task', 'task-reconcile',
    '--architecture', 'single', '--factors', '--structured-final', '--execute', '--out', directory],
  ['--import', transport]), error => error.code === 3 && JSON.parse(error.stdout).scored === 6);
  const replayPath = join(directory, 'replay.json');
  await cli('replay-factors', [directory, replayPath]);
  const report = await auditUsage(directory);
  assert.equal(report.transportUsage.receipts, 6);
  assert.equal(report.reservation.requestsReserved, 7);
  assert.equal(report.reservation.withoutUsage, 1);
  const failed = report.cases.find(item => item.replayStatus === 'infrastructure_error');
  assert.equal(failed.passed, undefined);
  assert.deepEqual(failed.completedActors, []);
  const [actor] = failed.invocationUsage;
  assert.equal(actor.state, 'failed');
  assert.equal(actor.reservedWithoutUsageMicrousd, report.reservation.withoutUsageMicrousd);
  const [unverified] = report.unverifiedModelReplies;
  assert.equal(unverified.actorTrace.runId, failed.runId);
  assert.equal(unverified.reportedModel, 'gpt-6-luna');
  assert.equal(unverified.responseId, 'resp_1');
  assert.deepEqual(unverified.reportedUsage, { inputTokens: 9, outputTokens: 7 });

  const eventsPath = join(directory, 'events.jsonl');
  const events = (await readFile(eventsPath, 'utf8')).trim().split('\n').map(JSON.parse);
  const mismatch = events.findIndex(item => item.type === 'provider-unverified-model');
  assert.ok(mismatch >= 0);
  const stopped = join(root, 'stopped');
  await mkdir(stopped);
  const retained = events.slice(0, mismatch + 1).map(event => JSON.stringify(event)).join('\n') + '\n';
  await Promise.all([
    writeFile(join(stopped, 'plan.json'), await readFile(join(directory, 'plan.json'))),
    writeFile(join(stopped, 'events.jsonl'), retained),
  ]);
  await cli('replay-factors', ['--partial', stopped, join(stopped, 'replay.json')]);
  const partial = await auditUsage(stopped, { allowPartial: true });
  assert.deepEqual(partial.unverifiedModelReplies, [unverified]);
  assert.equal(partial.reservation.withoutUsageMicrousd, report.reservation.withoutUsageMicrousd);
  assert.equal(partial.cases[0].replayStatus, 'interrupted');
  assert.equal(partial.cases[0].passed, undefined);
  assert.equal(partial.cases[0].invocationUsage[0].state, 'interrupted');

  events[mismatch].reportedModel = model;
  const eventBytes = events.map(item => JSON.stringify(item)).join('\n') + '\n';
  const replay = JSON.parse(await readFile(replayPath, 'utf8'));
  await Promise.all([writeFile(eventsPath, eventBytes),
    writeFile(replayPath, JSON.stringify({ ...replay, eventsSha256: hash(eventBytes) }) + '\n')]);
  await assert.rejects(auditUsage(directory), /Invalid OpenAI unverified model receipt/);
});

test('OpenAI audit preserves a recorded overrun without scoring the failed actor', { timeout: 15_000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'architecture-usage-overrun-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const transport = fileURLToPath(new URL('./fixtures/usage-transport.mjs', import.meta.url));
  for (const scenario of ['campaign', 'cap']) {
    await t.test(scenario, async () => {
      const directory = join(root, scenario);
      const cli = (script, args, preload = []) => promisify(execFile)(process.execPath,
        [...preload, fileURLToPath(new URL(`../bin/${script}.mjs`, import.meta.url)), ...args],
        { env: { PATH: process.env.PATH, TMPDIR: tmpdir(), OPENAI_API_KEY: 'fixture',
          ARCHITECTURE_FIXTURE_OPENAI_OVERRUN: scenario } });
      await assert.rejects(cli('run', ['--runtime', 'openai', '--model', 'gpt-6-luna', '--task', 'task-reconcile',
        '--architecture', 'single', '--factors', '--execute', '--out', directory], ['--import', transport]),
      error => error.code === 3 && JSON.parse(error.stdout).scored === (scenario === 'campaign' ? 0 : 6));
      const replayPath = join(directory, 'replay.json');
      await cli('replay-factors', [directory, replayPath]);
      const report = JSON.parse((await cli('audit-usage', [directory])).stdout);
      const eventsPath = join(directory, 'events.jsonl');
      const journal = (await readFile(eventsPath, 'utf8')).trim().split('\n').map(JSON.parse);
      const receiptIndex = journal.findIndex(event => event.type === 'provider-usage');
      const receipt = journal[receiptIndex];
      const reservation = journal.find(event => event.type === 'provider-reservation' && event.id === receipt.id);
      const [overrun] = report.reservation.overrunReceipts;
      assert.equal(report.reservation.overrunReceipts.length, 1);
      assert.equal(overrun.responseId, 'resp_1');
      assert.deepEqual(overrun.tokenBounds, reservation.tokenBounds);
      assert.equal(overrun.estimatedMicrousd, receipt.inputTokens + 5 * receipt.outputTokens);
      assert.equal(overrun.liabilityMicrousd, overrun.estimatedMicrousd);
      assert.equal(report.reservation.overBudgetMicrousd, scenario === 'campaign' ? 36 : 0);
      assert.equal(report.reservation.requestsReserved, scenario === 'campaign' ? 1 : 7);
      if (scenario === 'cap') {
        assert.equal(receipt.outputTokens, reservation.tokenBounds.outputTokens + 1);
        assert.ok(receipt.estimatedMicrousd < reservation.amount);
      }
      const failed = report.cases.find(item => item.runId === receipt.actorTrace.runId);
      assert.equal(failed.replayStatus, 'infrastructure_error');
      assert.equal(failed.passed, undefined);
      assert.equal(failed.completedActors.length, 0);
      assert.equal(failed.invocationUsage[0].state, 'failed');
      assert.equal(failed.invocationUsage[0].usage.estimatedMicrousd, overrun.estimatedMicrousd);
      assert.equal(failed.invocationUsage[0].reservedWithoutUsageMicrousd, 0);

      const stopped = join(root, `${scenario}-stopped`);
      await mkdir(stopped);
      await writeFile(join(stopped, 'plan.json'), await readFile(join(directory, 'plan.json')));
      await writeFile(join(stopped, 'events.jsonl'), journal.slice(0, receiptIndex + 1).map(event => JSON.stringify(event)).join('\n') + '\n');
      await cli('replay-factors', ['--partial', stopped, join(stopped, 'replay.json')]);
      const partial = await auditUsage(stopped, { allowPartial: true });
      assert.deepEqual(partial.reservation.overrunReceipts, [overrun]);
      assert.equal(partial.cases[0].replayStatus, 'interrupted');
      assert.equal(partial.cases[0].passed, undefined);

      const replay = JSON.parse(await readFile(replayPath, 'utf8'));
      const faults = [
        [(rows) => { delete rows.find(event => event.id === receipt.id && event.type === 'provider-reservation').tokenBounds; },
          /reservation token bounds/],
        [(rows) => { rows[receiptIndex].estimatedMicrousd++; }, /charge does not match its recorded tokens/],
      ];
      if (scenario === 'campaign') {
        faults.push([rows => rows.splice(receiptIndex + 1, 0, {
          ...reservation, id: 'extra', liability: receipt.liability + reservation.amount,
        }), /reservation exceeds the campaign budget/]);
      }
      for (const [mutate, expected] of faults) {
        const altered = structuredClone(journal);
        mutate(altered);
        const bytes = altered.map(event => JSON.stringify(event)).join('\n') + '\n';
        await writeFile(eventsPath, bytes);
        await writeFile(replayPath, JSON.stringify({ ...replay, eventsSha256: hash(bytes) }) + '\n');
        await assert.rejects(auditUsage(directory), expected);
      }
    });
  }
});

// T2. Use actual runtime receipts from a scripted run to exercise two interruption boundaries.
for (const runtime of ['openai', 'eve']) {
  test(`${runtime} partial audit retains reservations and replies without scoring the interrupted actor`,
    { timeout: 10_000 }, async t => {
      const root = await mkdtemp(join(tmpdir(), 'architecture-partial-usage-'));
      t.after(() => rm(root, { recursive: true, force: true }));
      const source = join(root, 'complete');
      const transport = fileURLToPath(new URL('./fixtures/usage-transport.mjs', import.meta.url));
      const cli = (script, args, preload = []) => promisify(execFile)(process.execPath,
        [...preload, fileURLToPath(new URL(`../bin/${script}.mjs`, import.meta.url)), ...args],
        { env: { PATH: process.env.PATH, OPENAI_API_KEY: 'fixture', EVE_RESEARCH_URL: 'http://127.0.0.1:2000' } });
      const model = runtime === 'openai' ? 'gpt-6-luna' : 'google/gemini-2.5-flash';
      await assert.rejects(cli('run', ['--runtime', runtime, '--model', model, '--task', 'task-reconcile',
        '--architecture', 'single', '--factors', '--execute', '--out', source], ['--import', transport]), { code: 3 });
      const plan = await readFile(join(source, 'plan.json'));
      const events = (await readFile(join(source, 'events.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
      const scored = events.findIndex(event => event.type === 'run-result' && event.status === 'scored');
      assert.ok(scored >= 0);
      const reservations = runtime === 'openai' ? 'provider-reservation' : 'eve-reservation';
      const usage = runtime === 'openai' ? 'provider-usage' : 'eve-model-usage';
      const reserved = events.findIndex((event, index) => index > scored && event.type === reservations);
      const charged = events.findIndex((event, index) => index > reserved && event.type === usage);
      assert.ok(reserved > scored && charged > reserved);
      const tail = '{"unwritten":';
      for (const [boundary, end] of [['reservation', reserved], ['usage', charged]]) {
        const directory = join(root, boundary);
        await mkdir(directory);
        await writeFile(join(directory, 'plan.json'), plan);
        const journal = join(directory, 'events.jsonl');
        const retained = events.slice(0, end + 1);
        const bytes = retained.map(event => JSON.stringify(event)).join('\n') + '\n' + tail;
        await writeFile(journal, bytes);
        const replayPath = join(directory, 'replay.json');
        await cli('replay-factors', ['--partial', directory, replayPath]);
        await assert.rejects(auditUsage(directory), { code: 'ENOENT' });
        const { stdout } = await cli('audit-usage', ['--partial', directory]);
        const report = JSON.parse(stdout);
        assert.deepEqual(report, await auditUsage(directory, { allowPartial: true }));
        assert.equal(report.schema, 'architecture-partial-usage-audit-v1');
        assert.equal(report.partial.ignoredTrailingBytes, tail.length);
        const interrupted = report.cases.find(item => item.replayStatus === 'interrupted');
        assert.equal(report.partial.interrupted, 1);
        assert.ok(report.cases.some(item => item.replayStatus === 'scored' && item.passed));
        assert.equal(interrupted.runId, events[reserved].actorTrace.runId);
        assert.equal(interrupted.passed, undefined);
        const [actor] = interrupted.invocationUsage;
        const amount = events[reserved].amount ?? events[reserved].reserveMicrousd;
        assert.equal(actor.state, 'interrupted');
        assert.equal(actor.reservedMicrousd, amount);
        assert.equal(actor.reservedWithoutUsageMicrousd, boundary === 'reservation' ? amount : 0);
        assert.equal(actor.usage.receipts, boundary === 'usage' ? 1 : 0);
        if (boundary === 'usage') assert.deepEqual([actor.usage.inputTokens, actor.usage.outputTokens], [9, 7]);
        assert.equal(report.reservation.liabilityMicrousd, retained.findLast(event => Object.hasOwn(event, 'liability')).liability);
        assert.equal(report.unattributedUsage.receipts, 0);
        assert.equal(await readFile(journal, 'utf8'), bytes);
        await writeFile(journal, bytes + '\n');
        await assert.rejects(auditUsage(directory, { allowPartial: true }), /verified factor replay/);
        if (boundary === 'usage') {
          retained.at(-1).actorTrace = { ...retained.at(-1).actorTrace, actorOrdinal: -1 };
          await writeFile(journal, retained.map(event => JSON.stringify(event)).join('\n') + '\n');
          await rm(replayPath);
          await cli('replay-factors', ['--partial', directory, replayPath]);
          await assert.rejects(auditUsage(directory, { allowPartial: true }), /no open actor invocation/);
        }
      }
    });
}
