import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { gradeOutcome, uniqueFinalGradeContract } from '../src/architectures.mjs';
import { eveSessionReservationMicrousd } from '../src/eve-actor.mjs';
import { taskCohorts } from '../src/research-tasks.mjs';

const exec = promisify(execFile);
const docs = new URL('../docs/results/2026/', import.meta.url);
const tasks = new URL('../fixtures/tasks.json', import.meta.url).href;
const json = async path => JSON.parse(await readFile(path, 'utf8'));
const cli = (script, args, preload = []) => exec(process.execPath,
  [...preload, fileURLToPath(new URL(`../bin/${script}.mjs`, import.meta.url)), ...args],
  { env: { PATH: process.env.PATH, TMPDIR: tmpdir(), OPENAI_API_KEY: 'fixture' } });

test('unique field grading respects JSON object boundaries and quoted content', () => {
  const expected = { rows: [{ ready: true }, { ready: true }], detail: 'Example "ready": false and {"ready": true}.' };
  const valid = JSON.stringify(expected);
  const duplicate = valid.replace('{"ready":true}', '{"ready":false,"ready":true}');
  const grade = output => gradeOutcome({ expected }, { output }, { finalGradeContract: uniqueFinalGradeContract });
  assert.deepEqual(grade(valid), { passed: true, checks: [{ field: 'rows', passed: true }, { field: 'detail', passed: true }],
    exactFields: true, uniqueFields: true });
  assert.deepEqual(grade(duplicate), { ...grade(valid), passed: false, uniqueFields: false });
  assert.equal(grade(valid.slice(0, -1)).uniqueFields, false);
});

test('structured campaigns reject extra and duplicate fields and preserve archived graders', { timeout: 10_000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'architecture-exact-final-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fixture = join(root, 'reply.mjs');
  await writeFile(fixture, `
    import assert from 'node:assert/strict';
    const correct = { passed: false, reason: 'pending_only' };
    const duplicate = '{"passe\\\\u0064":true,"passed":false,"reason":"pending_only"}';
    const answer = (hasSkill, hasTools) => !hasSkill ? JSON.stringify({ ...correct, disposition: 'confirmed' }) :
      hasTools ? JSON.stringify(correct) : duplicate;
    let id = 0;
    globalThis.fetch = async (url, options) => {
      assert.equal(String(url), 'https://api.openai.com/v1/responses');
      const { model, instructions, text, tools } = JSON.parse(options.body);
      assert.equal(text.format.schema.additionalProperties, false);
      const reply = answer(instructions.includes('Skill distinguish_queued_from_assigned'), Boolean(tools?.length));
      id++;
      return Response.json({ id: 'resp_' + id, model, status: 'completed', output: [{ id: 'msg_' + id,
        type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: reply, annotations: [] }] }],
        usage: { input_tokens: 7, output_tokens: 5, total_tokens: 12,
          input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } } });
    };
    export function eveRuntime({ model }) {
      return { identity: { runtime: 'Scripted Eve adapter', model }, liabilityMicrousd: 0, async call({ skills, tools, outputSchema }) {
        assert.equal(outputSchema.schema.additionalProperties, false);
        return { text: answer(Boolean(skills.length), Boolean(tools.length)) };
      } };
    }
  `);
  const flags = ['--cohort', 'replication-v2', '--architecture', 'single', '--task', 'judge-queued-dispatch',
    '--factors', '--structured-final'];
  const left = join(root, 'openai');
  const right = join(root, 'eve');
  await Promise.all([
    cli('run', [...flags, '--execute', '--out', left], ['--import', fixture]),
    cli('run', [...flags, '--runtime', 'eve', '--runtime-module', fixture, '--execute', '--out', right]),
  ]);
  const output = join(root, 'paired.json');
  await cli('compare-factor-runs', [left, right, output]);
  const report = await json(output);
  const extraField = report.pairs.find(row => row.profile.expertise === 'none');
  assert.deepEqual(extraField.left, { status: 'scored', passed: false });
  assert.deepEqual(extraField.right, { status: 'scored', passed: false });
  const duplicateField = report.pairs.find(row => row.profile.capabilities === 'none');
  assert.deepEqual(duplicateField.left, { status: 'scored', passed: false });
  assert.deepEqual(duplicateField.right, { status: 'scored', passed: false });
  assert.equal(report.summary.bothPassed, 5);
  assert.equal(report.summary.neitherPassed, 2);
  for (const directory of [left, right]) {
    const plan = await json(join(directory, 'plan.json'));
    assert.equal(plan.finalGradeContract, 'unique-exact-fields-v2');
    const { runs } = await json(join(directory, 'results.json'));
    const { grade: extra } = runs.find(row => row.profile.expertise === 'none');
    const { grade: repeated, output: raw } = runs.find(row => row.profile.capabilities === 'none');
    assert.match(raw, /passe\\u0064/);
    assert.ok(extra.checks.every(check => check.passed));
    assert.equal(extra.exactFields, false);
    assert.equal(extra.uniqueFields, true);
    assert.ok(repeated.checks.every(check => check.passed));
    assert.equal(repeated.exactFields, true);
    assert.equal(repeated.uniqueFields, false);
  }
  // Render copies with the original graders and check the replays against their original rules.
  for (const [revision, contract, passed] of [['legacy', undefined, 7], ['v1', 'exact-fields-v1', 6]]) {
    const archived = join(root, revision);
    await mkdir(archived);
    const { sha256: _seal, ...protocol } = await json(join(right, 'plan.json'));
    if (contract) protocol.finalGradeContract = contract;
    else delete protocol.finalGradeContract;
    const seal = createHash('sha256').update(JSON.stringify(protocol)).digest('hex');
    const results = await json(join(right, 'results.json'));
    results.planSha256 = seal;
    const grades = new Map();
    for (const run of results.runs) {
      const { checks, exactFields } = run.grade;
      run.grade = { passed: checks.every(check => check.passed) && (!contract || exactFields), checks,
        ...(contract ? { exactFields } : {}) };
      grades.set(run.runId, run.grade);
    }
    const journal = (await readFile(join(right, 'events.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
    for (const event of journal) if (event.type === 'run-result') event.grade = grades.get(event.runId);
    await Promise.all([
      writeFile(join(archived, 'plan.json'), JSON.stringify({ ...protocol, sha256: seal })),
      writeFile(join(archived, 'results.json'), JSON.stringify(results)),
      writeFile(join(archived, 'events.jsonl'), journal.map(event => JSON.stringify(event)).join('\n') + '\n'),
    ]);
    assert.equal(JSON.parse((await cli('replay-factors', [archived, join(root, revision + '-replay.json')])).stdout).passed, passed);
    const unmatched = join(root, revision + '-comparison.json');
    await assert.rejects(cli('compare-factor-runs', [right, archived, unmatched]), /Factor runs differ in finalGradeContract/);
    await assert.rejects(readFile(unmatched), { code: 'ENOENT' });
  }
});

test('the separate replication cohort seals six new cases and replays matched runtime factors', { timeout: 20_000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'architecture-replication-cohort-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const replication = taskCohorts['replication-v2'];
  const starter = taskCohorts['starter-v1'];
  const ids = replication.tasks.map(task => task.id);
  assert.equal(new Set(ids).size, 6);
  assert.equal(starter.tasks.some(task => ids.includes(task.id)), false);
  assert.deepEqual(replication.tasks.map(task => task.kind), ['task', 'task', 'goal', 'goal', 'judge', 'judge']);
  const flags = ['--cohort', 'replication-v2', '--architecture', 'single', '--architecture', 'parallel-council',
    '--factors', '--structured-final', '--concurrency', '2'];
  const preview = JSON.parse((await cli('run', flags)).stdout);
  assert.equal(preview.taskCohort, 'replication-v2');
  assert.deepEqual(preview.tasks, ids);
  assert.equal(preview.runs, 84);
  const restricted = JSON.parse((await cli('run', [...flags, '--task', 'judge-queued-dispatch'])).stdout);
  assert.deepEqual(restricted.tasks, ['judge-queued-dispatch']);
  await assert.rejects(cli('run', [...flags, '--task', 'task-reconcile']), /registered tasks/);
  await assert.rejects(cli('run', ['--cohort', 'unknown']), /registered task cohort/);

  const fixture = fileURLToPath(new URL('./fixtures/replication-transport.mjs', import.meta.url));
  const openai = join(root, 'openai');
  const eve = join(root, 'eve');
  await Promise.all([
    cli('run', [...flags, '--execute', '--out', openai], ['--import', fixture]),
    cli('run', [...flags, '--runtime', 'eve', '--runtime-module', fixture, '--execute', '--out', eve]),
  ]);
  const [leftPlan, rightPlan] = await Promise.all([json(join(openai, 'plan.json')), json(join(eve, 'plan.json'))]);
  assert.equal(leftPlan.sha256, preview.planSha256);
  for (const plan of [leftPlan, rightPlan]) {
    assert.equal(plan.taskCohort, 'replication-v2');
    assert.deepEqual(plan.tasks, replication.tasks);
    for (const id of ids) assert.deepEqual(plan.finalReplies[id].schema, replication.finalReplies[id]);
  }
  const reportFile = join(root, 'report.json');
  await cli('compare-factor-runs', [openai, eve, reportFile]);
  const report = await json(reportFile);
  assert.equal(report.left.taskCohort, 'replication-v2');
  assert.equal(report.right.taskCohort, 'replication-v2');
  assert.deepEqual(report.summary, { planned: 84, matchedScored: 84, leftUnscored: 0, rightUnscored: 0,
    bothPassed: 83, leftOnly: 1, rightOnly: 0, neitherPassed: 0 });
  const [miss] = report.pairs.filter(pair => !pair.right.passed);
  assert.equal(miss.taskId, 'judge-queued-dispatch');
  assert.equal(miss.profile.architecture, 'single');
  assert.equal(miss.profile.expertise, 'none');
  assert.equal(miss.right.status, 'scored');
});

// T2. Exercise both workflows through several child-process campaigns and replays.
test('paired CLI replays matching one-factor runs and distinguishes unscored from failed cases', { timeout: 30_000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'architecture-pairing-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const workflow = join(root, 'workflow.json');
  const modifiedWorkflow = join(root, 'different-workflow.json');
  const openaiFixture = join(root, 'openai-fixture.mjs');
  const eveFixture = join(root, 'eve-fixture.mjs');
  await Promise.all([
    writeFile(workflow, JSON.stringify({ version: 1, stages: [['explore', 'review'], ['review']] })),
    writeFile(modifiedWorkflow, JSON.stringify({ version: 1, stages: [['review', 'explore'], ['review']] })),
    writeFile(openaiFixture, `import assert from 'node:assert/strict';
      import tasks from ${JSON.stringify(tasks)} with { type: 'json' };
      let serial = 0;
      globalThis.fetch = async (url, options) => {
        assert.equal(String(url), 'https://api.openai.com/v1/responses');
        const { model, input, text } = JSON.parse(options.body);
        const task = tasks.find(item => item.id === JSON.parse(input[0].content).taskId);
        const reply = text?.format?.name === 'whiteboard_edit' ? JSON.stringify({ proposal: 'Fixture', verification: 'Checked.' }) :
          text?.format?.name === 'architecture_decision' ? JSON.stringify(task.expected) : 'Fixture contribution.';
        const id = ++serial;
        return Response.json({ id: 'response_' + id, model, status: 'completed', output: [{ id: 'message_' + id,
          type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: reply, annotations: [] }] }],
          usage: { input_tokens: 7, output_tokens: 5, total_tokens: 12,
            input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } } });
      };`),
    writeFile(eveFixture, `import tasks from ${JSON.stringify(tasks)} with { type: 'json' };
      export function eveRuntime({ model }) {
        return { identity: { runtime: 'Scripted Eve adapter', model }, liabilityMicrousd: 0,
          async call({ role, input, outputSchema, tools, skills }) {
            const task = tasks.find(item => item.id === input.taskId);
            if (outputSchema?.name === 'whiteboard_edit') return { text: '{"proposal":"Fixture","verification":"Checked."}' };
            if (role !== 'decide') return { text: 'Fixture contribution.' };
            const whiteboard = Boolean(input.contributions[0]?.board);
            if (whiteboard && task.kind === 'judge' && tools.length) throw new Error('Simulated missing judge reply');
            return { text: JSON.stringify(!whiteboard && task.kind === 'task' && !skills.length ? { remaining: 74 } : task.expected) };
          },
        };
      }`),
  ]);
  const profiles = ['--architecture', 'configured-workflow', '--architecture', 'editable-whiteboard', '--factors',
    '--structured-final', '--concurrency', '2', '--execute'];
  const left = join(root, 'sol');
  const right = join(root, 'hydrogen');
  const different = join(root, 'different');
  const eve = ['--runtime', 'eve', '--runtime-module', eveFixture];
  await Promise.all([
    cli('run', [...profiles, '--workflow', workflow, '--out', left], ['--import', openaiFixture]),
    assert.rejects(cli('run', [...profiles, ...eve, '--workflow', workflow, '--out', right]), { code: 3 }),
    assert.rejects(cli('run', [...profiles, ...eve, '--workflow', modifiedWorkflow, '--out', different]), { code: 3 }),
  ]);
  const reportPath = join(root, 'pairing.json');
  await cli('compare-factor-runs', [left, right, reportPath]);
  const report = await json(reportPath);
  assert.equal(report.design, 'one-factor');
  assert.equal(report.left.model, 'gpt-6.2-sol');
  assert.equal(report.right.model, 'google/gemini-4-hydrogen');
  assert.match(report.right.runtimeModuleSha256, /^[a-f\d]{64}$/);
  assert.deepEqual(report.summary, { planned: 42, matchedScored: 41, leftUnscored: 0, rightUnscored: 1,
    bothPassed: 40, leftOnly: 1, rightOnly: 0, neitherPassed: 0 });
  assert.deepEqual(Object.values(report.byTask).map(result => result.planned), [14, 14, 14]);
  assert.deepEqual(Object.values(report.byArchitecture).map(result => [result.planned, result.matchedScored]), [[21, 21], [21, 20]]);
  assert.deepEqual(report.pairs.filter(row => row.right.passed === null).map(row => [row.taskId, row.profile.architecture, row.right.status]),
    [['judge-evidence', 'editable-whiteboard', 'infrastructure_error']]);
  const observed = (architecture, factor, level, taskId) => report.contrasts
    .find(item => item.architecture === architecture && item.factor === factor && item.level === level)
    .observations.find(row => row.taskId === taskId);
  assert.deepEqual(observed('editable-whiteboard', 'capabilities', 'shared', 'judge-evidence'),
    { taskId: 'judge-evidence', left: 'unchanged', right: 'unscored' });
  assert.deepEqual(observed('configured-workflow', 'expertise', 'none', 'task-reconcile'),
    { taskId: 'task-reconcile', left: 'unchanged', right: 'lost' });
  assert.equal(report.contrasts.length, 12);
  const topologyPath = join(root, 'topologies.json');
  await cli('compare-factor-runs', ['--topologies', right, topologyPath]);
  const topology = await json(topologyPath);
  assert.equal(topology.schema, 'gen-3660-topology-contrasts-v1');
  assert.equal(topology.source.model, report.right.model);
  assert.equal(topology.source.eventsSha256, report.right.eventsSha256);
  assert.equal(topology.comparisons.length, 1);
  const [contrast] = topology.comparisons;
  assert.equal(contrast.leftArchitecture, 'configured-workflow');
  assert.equal(contrast.rightArchitecture, 'editable-whiteboard');
  assert.deepEqual(contrast.unmatchedCases, { left: 0, right: 0 });
  assert.deepEqual(contrast.summary, { planned: 21, matchedScored: 20, leftUnscored: 0, rightUnscored: 1,
    bothPassed: 19, leftOnly: 0, rightOnly: 1, neitherPassed: 0 });
  assert.deepEqual(Object.values(contrast.byTaskKind).map(item => [item.planned, item.matchedScored]), [[7, 7], [7, 7], [7, 6]]);
  const changed = contrast.pairs.find(row => row.left.passed === false);
  assert.deepEqual(changed, { taskId: 'task-reconcile', kind: 'task', roles: 'specialized', capabilities: 'role-specific',
    expertise: 'none', left: { status: 'scored', passed: false }, right: { status: 'scored', passed: true } });
  const unscored = contrast.pairs.find(row => row.right.passed === null);
  assert.equal(unscored.taskId, 'judge-evidence');
  assert.equal(unscored.capabilities, 'shared');
  assert.equal(unscored.right.status, 'infrastructure_error');

  const unavailable = join(root, 'should-not-exist.json');
  await assert.rejects(cli('compare-factor-runs', [left, different, unavailable]), /Factor runs differ in workflow/);
  await assert.rejects(readFile(unavailable), { code: 'ENOENT' });

  const resultsPath = join(left, 'results.json');
  const altered = await json(resultsPath);
  altered.runs[0].grade.passed = false;
  await writeFile(resultsPath, JSON.stringify(altered));
  await assert.rejects(cli('compare-factor-runs', [left, right, unavailable]), /Run result does not match the case/);
  await assert.rejects(cli('compare-factor-runs', ['--topologies', left, unavailable]), /Run result does not match the case/);
  await assert.rejects(readFile(unavailable), { code: 'ENOENT' });
});

// T2. A scripted campaign exits inside an actor with no provider request.
test('factor replay verifies the sealed start schedule and leaves unfinished cases unscored', { timeout: 10_000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'architecture-partial-replay-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fixture = join(root, 'fixture.mjs');
  await writeFile(fixture, `
    import tasks from ${JSON.stringify(tasks)} with { type: 'json' };
    export function eveRuntime({ model }) {
      const interrupted = process.argv.at(-1).endsWith('/interrupted');
      let calls = 0;
      return { identity: { runtime: 'Scripted Eve adapter', model }, liabilityMicrousd: 0, async call({ input, role }) {
        const sequence = ++calls;
        if (interrupted && sequence === 2) return new Promise(() => {});
        if (interrupted && sequence === 4) throw new Error('Simulated missing actor response');
        if (interrupted && sequence === 5) process.exit(71);
        const { expected } = tasks.find(task => task.id === input.taskId);
        return { text: role !== 'decide' ? 'Fixture contribution' :
          JSON.stringify(interrupted && sequence === 3 ? { ...expected, reason: 'intentional mismatch' } : expected) };
      } };
    }
  `);
  const interrupted = join(root, 'interrupted');
  const complete = join(root, 'complete');
  const flags = ['--architecture', 'single', '--architecture', 'parallel-council', '--task', 'judge-evidence',
    '--factors', '--structured-final', '--concurrency', '2', '--runtime', 'eve', '--runtime-module', fixture, '--execute'];
  await Promise.all([
    assert.rejects(cli('run', [...flags, '--out', interrupted]), { code: 71 }),
    cli('run', [...flags, '--out', complete]),
  ]);
  await assert.rejects(readFile(join(interrupted, 'results.json')), { code: 'ENOENT' });
  const journal = join(interrupted, 'events.jsonl');
  const original = await readFile(journal);
  assert.equal(original.at(-1), 10);
  const tail = Buffer.from('{"state":"invo');
  await appendFile(journal, tail);
  const stored = await readFile(journal);
  const reportFile = join(root, 'replay.json');
  await assert.rejects(cli('replay-factors', [interrupted, reportFile]), /ENOENT/);
  await cli('replay-factors', ['--partial', interrupted, reportFile]);
  const report = await json(reportFile);
  assert.deepEqual(report.tally, { scored: 2, passed: 1, invalidRoutes: 0, planned: 14 });
  assert.deepEqual(report.partial, { interrupted: 2, notStarted: 9, ignoredTrailingBytes: tail.length });
  assert.equal(report.traceLinkedFailures, 1);
  assert.equal(report.actorAssignmentsVerified, 3);
  assert.equal(report.eventsSha256, createHash('sha256').update(stored).digest('hex'));
  assert.equal(report.resultsSha256, undefined);
  assert.deepEqual(report.observations.slice(0, 6).map(row => [row.status, row.grade?.passed]),
    [['scored', true], ['interrupted', undefined], ['scored', false], ['infrastructure_error', undefined],
      ['interrupted', undefined], ['not_started', undefined]]);
  const paired = join(root, 'paired.json');
  await cli('compare-factor-runs', ['--partial', complete, interrupted, paired]);
  const comparison = await json(paired);
  assert.equal(comparison.schema, 'gen-3660-partial-factor-run-pairing-v1');
  assert.deepEqual(comparison.right.partial, report.partial);
  assert.deepEqual(comparison.summary, { planned: 14, matchedScored: 2, leftUnscored: 0, rightUnscored: 12,
    bothPassed: 1, leftOnly: 1, rightOnly: 0, neitherPassed: 0 });
  assert.equal(comparison.pairs.find(row => row.right.status === 'interrupted').right.passed, null);
  assert.ok(comparison.contrasts.some(row => row.observations.some(result => result.right === 'unscored')));
  const topologies = join(root, 'topologies.json');
  await cli('compare-factor-runs', ['--partial', '--topologies', interrupted, topologies]);
  const topologyReport = await json(topologies);
  assert.equal(topologyReport.schema, 'gen-3660-partial-topology-contrasts-v1');
  assert.equal(topologyReport.comparisons[0].summary.matchedScored, 0);
  assert.equal(topologyReport.comparisons[0].summary.planned, 7);
  assert.deepEqual(await readFile(journal), stored);

  const invalid = join(root, 'invalid-replay.json');
  const alteredAssignment = original.toString('utf8').trim().split('\n').map(JSON.parse);
  const finished = new Set(alteredAssignment.filter(row => row.type === 'run-result').map(row => row.runId));
  const unfinished = alteredAssignment.find(row => row.state === 'invoked' && !finished.has(row.runId));
  assert.ok(unfinished);
  unfinished.input.prompt = 'An unrelated prompt';
  await writeFile(journal, alteredAssignment.map(row => JSON.stringify(row)).join('\n') + '\n');
  await assert.rejects(cli('replay-factors', ['--partial', interrupted, invalid]), /Actor assignments do not replay/);
  await writeFile(journal, stored);
  assert.equal(report.interruptedActorAssignmentsVerified, 2);
  const results = join(interrupted, 'results.json');
  await writeFile(results, '{');
  await assert.rejects(cli('replay-factors', ['--partial', interrupted, invalid]), /SyntaxError/);
  await rm(results);
  const changed = original.toString('utf8').trim().split('\n').map(JSON.parse);
  changed.find(row => row.type === 'run-result').grade.passed = false;
  await writeFile(journal, changed.map(row => JSON.stringify(row)).join('\n') + '\n');
  await assert.rejects(cli('replay-factors', ['--partial', interrupted, invalid]), /Recorded verdict does not replay/);
  const reordered = original.toString('utf8').trim().split('\n').map(JSON.parse);
  reordered[0].profile = report.observations[1].profile;
  await writeFile(journal, reordered.map(row => JSON.stringify(row)).join('\n') + '\n');
  await assert.rejects(cli('replay-factors', ['--partial', interrupted, invalid]), /Case starts do not match the planned order/);

  const completeJournal = join(complete, 'events.jsonl');
  const completeEvents = (await readFile(completeJournal, 'utf8')).trim().split('\n').map(JSON.parse);
  assert.deepEqual(completeEvents.slice(0, 2).map(row => row.type), ['run-started', 'run-started']);
  await writeFile(completeJournal, [completeEvents[1], completeEvents[0], ...completeEvents.slice(2)].map(row => JSON.stringify(row)).join('\n') + '\n');
  await assert.rejects(cli('replay-factors', [complete, invalid]), /Case starts do not match the planned order/);
  await assert.rejects(cli('compare-factor-runs', ['--partial', complete, interrupted, invalid]), /Case starts do not match the planned order/);

  for (const [directory, path, events, flags] of [
    [complete, completeJournal, completeEvents, []],
    [interrupted, journal, original.toString('utf8').trim().split('\n').map(JSON.parse), ['--partial']],
  ]) {
    const [first, second, third] = events.filter(row => row.type === 'run-started');
    const firstResult = events.findIndex(row => row.type === 'run-result');
    assert.ok(events.indexOf(first) < events.indexOf(second) && events.indexOf(second) < firstResult);
    assert.ok(events.indexOf(third) > firstResult);
    const overlap = [...events];
    overlap.splice(events.indexOf(third), 1);
    overlap.splice(firstResult, 0, third);
    await writeFile(path, overlap.map(row => JSON.stringify(row)).join('\n') + '\n');
    await assert.rejects(cli('replay-factors', [...flags, directory, invalid]), /Case starts exceed the planned concurrency/);
  }
  await assert.rejects(readFile(invalid), { code: 'ENOENT' });
});

test('full and partial replay reject a grade attached to an infrastructure failure', async t => {
  const root = await mkdtemp(join(tmpdir(), 'architecture-grade-state-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fixture = join(root, 'fixture.mjs');
  await writeFile(fixture, `
    import tasks from ${JSON.stringify(tasks)} with { type: 'json' };
    export function eveRuntime({ model }) {
      let calls = 0;
      return { identity: { runtime: 'Scripted Eve adapter', model }, liabilityMicrousd: 0,
        async call({ input }) {
          const call = ++calls;
          if (call === 3) throw new Error('Scripted actor failure');
          const expected = tasks.find(task => task.id === input.taskId).expected;
          return { text: JSON.stringify(call === 1 ? expected : {}) };
        } };
    }
  `);
  const run = join(root, 'run');
  await assert.rejects(cli('run', ['--runtime', 'eve', '--runtime-module', fixture,
    '--architecture', 'single', '--task', 'judge-evidence', '--factors', '--structured-final',
    '--concurrency', '1', '--execute', '--out', run]), { code: 3 });
  const resultsPath = join(run, 'results.json');
  const journalPath = join(run, 'events.jsonl');
  const results = await json(resultsPath);
  const events = (await readFile(journalPath, 'utf8')).trim().split('\n').map(JSON.parse);
  const missing = results.runs.find(item => item.status === 'infrastructure_error');
  assert.ok(missing && !Object.hasOwn(missing, 'grade'));
  const original = join(root, 'original.json');
  await cli('replay-factors', [run, original]);
  assert.deepEqual((await json(original)).tally, { scored: 6, passed: 1, invalidRoutes: 0, planned: 7 });
  const retained = join(root, 'retained');
  await mkdir(retained);
  await writeFile(join(retained, 'plan.json'), await readFile(join(run, 'plan.json')));

  for (const [name, grade] of [['pass', { passed: true }], ['fail', { passed: false }], ['null', null]]) {
    const updatedRuns = results.runs.map(item => item.runId === missing.runId ? { ...item, grade } : item);
    const updatedEvents = events.map(item => item.type === 'run-result' && item.runId === missing.runId
      ? { ...item, grade } : item);
    const updatedJournal = updatedEvents.map(item => JSON.stringify(item)).join('\n') + '\n';
    await Promise.all([
      writeFile(resultsPath, JSON.stringify({ ...results, runs: updatedRuns }) + '\n'),
      writeFile(journalPath, updatedJournal),
      writeFile(join(retained, 'events.jsonl'), updatedJournal),
    ]);
    for (const [mode, args] of [['full', [run]], ['partial', ['--partial', retained]]]) {
      await t.test(`${mode} ${name}`, async () => {
        const output = join(root, `${mode}-${name}.json`);
        await assert.rejects(cli('replay-factors', [...args, output]), /Case grade does not match its status/);
        await assert.rejects(readFile(output), { code: 'ENOENT' });
      });
    }
  }
  const comparison = join(root, 'rejected-comparison.json');
  await assert.rejects(cli('compare-factor-runs', ['--partial', run, retained, comparison]), /Case grade does not match its status/);
  await assert.rejects(readFile(comparison), { code: 'ENOENT' });
});

test('partial joint replay retains observed contrasts and leaves contrasts that need the interrupted cell unscored', async t => {
  const root = await mkdtemp(join(tmpdir(), 'architecture-partial-joint-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const fixture = join(root, 'fixture.mjs');
  const full = join(root, 'full');
  const stopped = join(root, 'stopped');
  await writeFile(fixture, `
    import tasks from ${JSON.stringify(tasks)} with { type: 'json' };
    export function eveRuntime({ model }) {
      let decisions = 0;
      return { identity: { runtime: 'Scripted joint panel', model }, liabilityMicrousd: 0,
        async call({ role, input }) {
          if (role !== 'decide') return { text: 'Fixture contribution.' };
          const answer = tasks.find(task => task.id === input.taskId).expected;
          return { text: JSON.stringify(++decisions === 8 ? answer : {}) };
        } };
    }`);
  await cli('run', ['--runtime', 'eve', '--runtime-module', fixture, '--joint-factors', '--structured-final',
    '--architecture', 'parallel-council', '--task', 'task-reconcile', '--concurrency', '1', '--execute', '--out', full]);
  const [plan, journal] = await Promise.all([readFile(join(full, 'plan.json')), readFile(join(full, 'events.jsonl'), 'utf8')]);
  const lines = journal.trimEnd().split('\n');
  const terminal = JSON.parse(lines.pop());
  assert.equal(terminal.type, 'run-result');
  assert.equal(terminal.grade.passed, true);
  assert.deepEqual(terminal.profile, {
    architecture: 'parallel-council', roles: 'specialized', capabilities: 'role-specific', expertise: 'role-specific',
  });
  await mkdir(stopped);
  await Promise.all([
    writeFile(join(stopped, 'plan.json'), plan),
    writeFile(join(stopped, 'events.jsonl'), lines.join('\n') + '\n'),
  ]);
  const replay = join(root, 'partial-replay.json');
  const pairing = join(root, 'partial-comparison.json');
  await Promise.all([
    cli('replay-factors', ['--partial', stopped, replay]),
    cli('compare-factor-runs', ['--partial', full, stopped, pairing]),
  ]);
  const retained = await json(replay);
  assert.deepEqual(retained.tally, { scored: 7, passed: 0, invalidRoutes: 0, planned: 8 });
  assert.deepEqual(retained.partial, { interrupted: 1, notStarted: 0, ignoredTrailingBytes: 0 });
  assert.ok(retained.interruptedActorAssignmentsVerified > 0);
  const report = await json(pairing);
  assert.equal(report.design, 'joint');
  assert.deepEqual(report.summary, { planned: 8, matchedScored: 7, leftUnscored: 0, rightUnscored: 1,
    bothPassed: 0, leftOnly: 0, rightOnly: 0, neitherPassed: 7 });
  assert.deepEqual(report.pairs.at(-1).right, { status: 'interrupted', passed: null });
  assert.equal(report.contrasts.length, 7);
  for (const { held, observations } of report.contrasts) {
    const lowFace = Object.values(held).some(level => level === 'general' || level === 'shared');
    assert.deepEqual(observations, [{ taskId: 'task-reconcile', left: lowFace ? 0 : 1, right: lowFace ? 0 : null }]);
  }
});

test('paired joint contrasts match the retained replays and historical comparison remains byte-identical', async t => {
  const root = await mkdtemp(join(tmpdir(), 'architecture-pairing-archives-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const openai = fileURLToPath(new URL('11-18/openai-parallel-joint-factors/', docs));
  const eve = fileURLToPath(new URL('11-18/eve-native-parallel-joint-factors/', docs));
  const jointPath = join(root, 'joint.json');
  const originalPath = join(root, 'historical.json');
  await Promise.all([cli('compare-factor-runs', [openai, eve, jointPath]), cli('compare-factor-runs', [originalPath])]);
  const report = await json(jointPath);
  const original = new URL('11-18/paired-architecture-comparison.json', docs);
  assert.deepEqual(await readFile(originalPath), await readFile(original));
  const { original: archived } = (await json(original)).joint;
  assert.equal(report.design, 'joint');
  assert.deepEqual(report.summary, { planned: 24, matchedScored: 24, leftUnscored: 0, rightUnscored: 0,
    bothPassed: archived.bothPassed, leftOnly: archived.openaiOnly, rightOnly: archived.eveOnly, neitherPassed: archived.neitherPassed });
  const [left, right] = await Promise.all([json(join(openai, 'replay.json')), json(join(eve, 'replay.json'))]);
  assert.equal(report.contrasts.length, 7);
  for (const [index, factor] of report.contrasts.entries()) {
    assert.deepEqual(factor.observations.map(row => row.left), left.jointFactors.interactions[index].observations.map(row => row.difference));
    assert.deepEqual(factor.observations.map(row => row.right), right.jointFactors.interactions[index].observations.map(row => row.difference));
  }
  const unavailable = join(root, 'no-topology-pair.json');
  await assert.rejects(cli('compare-factor-runs', ['--topologies', openai, unavailable]), /at least two planned architectures/);
  await assert.rejects(readFile(unavailable), { code: 'ENOENT' });
});

test('completed factor cases require every parallel sibling to settle before the next stage', { timeout: 10_000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'architecture-stage-barrier-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const runtime = join(root, 'runtime.mjs');
  const original = join(root, 'original');
  await writeFile(runtime, `export function eveRuntime() {
    return { identity: { runtime: 'scripted' }, liabilityMicrousd: 0, async call({ role }) {
      return { text: role === 'decide' ? '{"remaining":75}' : role + ' contribution' };
    } };
  }`);
  await cli('run', ['--runtime', 'eve', '--runtime-module', runtime, '--task', 'task-reconcile',
    '--architecture', 'parallel-council', '--factors', '--execute', '--out', original]);
  const [plan, results, lines] = await Promise.all([
    readFile(join(original, 'plan.json')), json(join(original, 'results.json')), readFile(join(original, 'events.jsonl'), 'utf8'),
  ]);
  const events = lines.trim().split('\n').map(JSON.parse);
  const [run] = results.runs;
  const before = run.trace;
  const first = before.findIndex(event => event.role !== 'decide' && event.state === 'completed');
  const second = before.findLastIndex(event => event.role !== 'decide' && event.state === 'completed');
  const next = before.findIndex(event => event.role === 'decide' && event.state === 'invoked');
  assert.ok(first >= 0 && first < second && second < next);

  async function copyWithTrace(name, ordered, { partial = false } = {}) {
    const directory = join(root, name);
    const ordinals = new Map(ordered.map(({ ordinal }, index) => [ordinal, index + 1]));
    const trace = ordered.map(event => ({ ...event, ordinal: ordinals.get(event.ordinal),
      ...(event.actorOrdinal === undefined ? {} : { actorOrdinal: ordinals.get(event.actorOrdinal) }) }));
    const revised = { ...run, trace };
    const journal = events.map(event => {
      if (event.runId !== run.runId) return event;
      if (event.type === 'run-result') return { type: 'run-result', ...revised };
      if (!Number.isInteger(event.ordinal)) return event;
      return { runId: run.runId, taskId: run.taskId, ...trace[event.ordinal - 1] };
    });
    const snapshot = { ...results, runs: [revised, ...results.runs.slice(1)] };
    await mkdir(directory);
    await Promise.all([
      writeFile(join(directory, 'plan.json'), plan),
      writeFile(join(directory, 'events.jsonl'), journal.map(event => JSON.stringify(event)).join('\n') + '\n'),
      ...(partial ? [] : [writeFile(join(directory, 'results.json'), JSON.stringify(snapshot))]),
    ]);
    return directory;
  }

  const reordered = before.slice();
  [reordered[first], reordered[second]] = [reordered[second], reordered[first]];
  const legal = await copyWithTrace('reordered-siblings', reordered);
  const paired = join(root, 'paired.json');
  await cli('compare-factor-runs', [original, legal, paired]);
  assert.equal((await json(paired)).summary.bothPassed, 7);

  const premature = before.slice();
  premature.splice(next, 0, ...premature.splice(second, 1));
  const claimed = before[next];
  assert.ok(claimed.input.contributions.some(({ role, text }) => role === before[second].role && text === before[second].text));
  assert.ok(premature.indexOf(claimed) < premature.indexOf(before[second]));
  const illegal = await copyWithTrace('crossed-barrier', premature);
  const partial = await copyWithTrace('crossed-barrier-no-results', premature, { partial: true });
  const rejected = join(root, 'rejected.json');
  await assert.rejects(cli('replay-factors', [illegal, rejected]), /Actor assignments do not replay/);
  await assert.rejects(cli('replay-factors', ['--partial', partial, rejected]), /Actor assignments do not replay/);
  await assert.rejects(cli('compare-factor-runs', [original, illegal, rejected]), /Actor assignments do not replay/);
  await assert.rejects(readFile(rejected), { code: 'ENOENT' });
});

// T2. These CLI campaigns seal the menu and handoffs using a scripted Eve transport.
test('routing menus survive replay, reserve the longest route, and block unmatched comparisons', { timeout: 10_000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'architecture-route-menu-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const workflow = join(root, 'workflow.json');
  const eveFixture = join(root, 'eve-fixture.mjs');
  const stages = [['explore', 'review'], ['review', 'explore'], ['explore', 'review']];
  await Promise.all([
    writeFile(workflow, JSON.stringify({ version: 1, stages })),
    writeFile(eveFixture, `import tasks from ${JSON.stringify(tasks)} with { type: 'json' };
      export function eveRuntime({ model }) {
        return { identity: { runtime: 'Scripted Eve transport', model }, liabilityMicrousd: 0,
          async call({ role, input, outputSchema, skills }) {
            const task = tasks.find(item => item.id === input.taskId);
            const routes = { task: 'configured-workflow', goal: 'editable-whiteboard', judge: 'whiteboard' };
            if (role === 'decide' && task.kind === 'goal' && !skills.length) throw new Error('Fixture final actor unavailable');
            const text = role === 'router' ? routes[task.kind] : role === 'decide' ? JSON.stringify(task.expected) :
              outputSchema?.name === 'whiteboard_edit' ? '{"proposal":"Fixture","verification":"Checked."}' : 'Fixture contribution.';
            return { text };
          },
        };
      }`),
  ]);
  await Promise.all([
    assert.rejects(cli('run', ['--route', 'configured-workflow']), /configured-workflow with a --workflow file/),
    assert.rejects(cli('run', ['--route', 'model-selected']), /distinct registered architectures/),
    assert.rejects(cli('run', ['--route', 'single', '--route', 'single']), /distinct registered architectures/),
    assert.rejects(cli('run', ['--route', 'single', '--architecture', 'single']), /Use --route with the model-selected architecture/),
  ]);
  const menu = ['configured-workflow', 'editable-whiteboard', 'single'];
  const flags = ['--runtime', 'eve', '--runtime-module', eveFixture, '--workflow', workflow, '--factors', '--structured-final', '--execute'];
  const launch = (name, choices) => assert.rejects(
    cli('run', [...flags, ...choices.flatMap(route => ['--route', route]), '--out', join(root, name)]), { code: 3 });
  await Promise.all([launch('left', menu), launch('right', menu), launch('different', [...menu].reverse())]);
  await rm(workflow);

  const directory = join(root, 'left');
  const planPath = join(directory, 'plan.json');
  const resultPath = join(directory, 'results.json');
  const plan = await json(planPath);
  assert.deepEqual(plan.routeChoices, menu);
  assert.equal(plan.routingContract, 'structured-enum-v2');
  assert.ok(plan.profiles.every(profile => profile.architecture === 'model-selected'));
  assert.equal(plan.budgetMicrousd, 21 * (stages.flat().length + 2) * eveSessionReservationMicrousd);
  const results = await json(resultPath);
  const events = (await readFile(join(directory, 'events.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
  for (const run of results.runs) {
    const trace = events.filter(event => event.runId === run.runId && Number.isInteger(event.ordinal));
    const invoked = trace.filter(event => event.state === 'invoked');
    assert.deepEqual(invoked[0].outputEnum, menu);
    assert.deepEqual(invoked[0].input.contributions, []);
    assert.deepEqual(invoked[0].skillIds, []);
    assert.deepEqual(invoked[0].toolNames, []);
    assert.ok(invoked[0].instruction.includes(JSON.stringify(stages)));
    if (run.taskId === 'task-reconcile') {
      assert.equal(run.architecture, 'configured-workflow');
      assert.deepEqual(invoked.slice(1).map(event => [event.stage, event.role]),
        [[1, 'explore'], [1, 'review'], [2, 'review'], [2, 'explore'], [3, 'explore'], [3, 'review'], [4, 'decide']]);
    } else if (run.taskId === 'goal-resolve') {
      assert.equal(trace.find(event => event.state === 'routed').architecture, 'editable-whiteboard');
      assert.deepEqual(trace.filter(event => event.state === 'whiteboard-edited').map(event => event.revision), [1, 2]);
    } else {
      assert.equal(run.failureReason, 'invalid_route');
      assert.equal(invoked.length, 1);
      assert.equal(trace.at(-1).selection, 'whiteboard');
    }
  }
  const replayPath = join(root, 'replay.json');
  const comparisonPath = join(root, 'comparison.json');
  await Promise.all([cli('replay-factors', [directory, replayPath]), cli('compare-factor-runs', [directory, join(root, 'right'), comparisonPath])]);
  const replay = await json(replayPath);
  assert.deepEqual(replay.tally, { scored: 20, passed: 13, invalidRoutes: 7, planned: 21 });
  assert.equal(replay.actorAssignmentsVerified, 91);
  assert.equal(replay.traceLinkedFailures, 1);
  const comparison = await json(comparisonPath);
  assert.deepEqual(comparison.routeChoices, menu);
  assert.deepEqual([...new Set(comparison.pairs.map(pair => pair.left.selectedArchitecture))],
    ['configured-workflow', 'editable-whiteboard', undefined]);
  assert.deepEqual(comparison.pairs.filter(pair => pair.left.status === 'infrastructure_error').map(pair => pair.left),
    [{ status: 'infrastructure_error', passed: null, selectedArchitecture: 'editable-whiteboard' }]);
  await assert.rejects(cli('compare-factor-runs', [directory, join(root, 'different'), join(root, 'unmatched.json')]), /Factor runs differ in routeChoices/);

  const { sha256: originalSeal, ...changed } = plan;
  changed.routeChoices.reverse();
  const sha256 = createHash('sha256').update(JSON.stringify(changed)).digest('hex');
  assert.notEqual(sha256, originalSeal);
  await Promise.all([writeFile(planPath, JSON.stringify({ ...changed, sha256 })),
    writeFile(resultPath, JSON.stringify({ ...results, planSha256: sha256 }))]);
  await assert.rejects(cli('replay-factors', [directory, join(root, 'tampered.json')]), /Actor assignments do not replay/);
});
