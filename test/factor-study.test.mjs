import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, appendFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { architectureNames, gradeOutcome, runArchitecture, validateWorkflow, whiteboardEditSchema } from '../src/architectures.mjs';
import { factorProfiles, jointFactorProfiles, summarizeFactors, summarizeJointFactors } from '../src/factor-study.mjs';
import { replayActorTrace } from '../src/replay-actor-trace.mjs';

const reference = { architecture: 'parallel-council', roles: 'specialized', capabilities: 'role-specific', expertise: 'role-specific' };
const tasks = JSON.parse(await readFile(new URL('../fixtures/tasks.json', import.meta.url), 'utf8'));

test('each architecture has a reference and six isolated factor comparisons', () => {
  for (const architecture of architectureNames) {
    const profile = { ...reference, architecture };
    const arms = factorProfiles(profile);
    assert.equal(arms.length, 7);
    assert.equal(arms[0].factor, null);
    for (const arm of arms.slice(1)) {
      assert.deepEqual(Object.keys(profile).filter(key => profile[key] !== arm.profile[key]), [arm.factor]);
    }
  }
});

test('contrasts distinguish a loss, a gain and infrastructure gaps on matched tasks', () => {
  const arms = factorProfiles(reference);
  const [, variant] = arms;
  const scored = (profile, taskId, passed) => ({ profile, taskId, status: 'scored', grade: { passed } });
  const runs = [scored(reference, tasks[0].id, true), scored(variant.profile, tasks[0].id, false),
    scored(reference, tasks[1].id, false), scored(variant.profile, tasks[1].id, true),
    { profile: reference, taskId: tasks[2].id, status: 'infrastructure_error' },
    scored(variant.profile, tasks[2].id, false)];
  const [contrast] = summarizeFactors(tasks, arms, runs);
  assert.deepEqual(contrast.pairs.map(pair => pair.effect), ['lost', 'gained', 'unscored']);
  assert.equal(contrast.unscored, 1);
  assert.throws(() => summarizeFactors(tasks, arms, [runs[0], ...runs]), /duplicate/);
  const contradictory = runs.map(run => run.status === 'infrastructure_error' ? { ...run, grade: { passed: true } } : run);
  assert.throws(() => summarizeFactors(tasks, arms, contradictory), /Case grade does not match its status/);
});

test('every retained actor-trace prefix replays across architectures and a failed sibling', async t => {
  const task = tasks[0];
  const workflow = { version: 1, stages: [['review', 'explore'], ['review']] };
  const options = { workflow, routeChoices: ['configured-workflow', 'single'] };
  let checked = 0;
  for (const architecture of [...architectureNames, 'failed-parallel-council']) {
    const failing = architecture === 'failed-parallel-council';
    const profile = { ...reference, architecture: failing ? 'parallel-council' : architecture };
    const run = { taskId: task.id, profile, status: 'interrupted', runId: 'fixture-case' };
    const prefix = [];
    const execution = runArchitecture(task, profile, { identity: { runtime: 'fixture' },
      async call({ role, tools }) {
        if (failing && role === 'review') throw new Error('Fixture review unavailable');
        for (const tool of tools) await tool.invoke();
        if (role === 'router') return { text: 'configured-workflow' };
        return { text: JSON.stringify({ proposal: 'Morning pass', verification: 'Two observations' }) };
      },
    }, { ...options, runId: run.runId, append: ({ runId, taskId, ...event }) => prefix.push(event) });
    if (failing) await assert.rejects(execution, /Fixture review unavailable/);
    else await execution;

    for (let end = 0; end <= prefix.length; end++) {
      const retained = prefix.slice(0, end);
      assert.equal(await replayActorTrace(task, run, retained, options),
        retained.filter(event => event.state === 'invoked').length, architecture + ' at ' + end);
      checked++;
    }
    if (architecture === 'configured-workflow') {
      const nextStage = prefix.findIndex(event => event.state === 'invoked' && event.stage === 2);
      const beforeBarrier = structuredClone(prefix.slice(0, nextStage + 1));
      const sibling = beforeBarrier.findIndex(event => event.state === 'completed' && event.role === 'explore');
      // Both replies exist, but the next stage was recorded before one settled.
      beforeBarrier.push(...beforeBarrier.splice(sibling, 1));
      for (const [index, event] of beforeBarrier.entries()) event.ordinal = index + 1;
      await assert.rejects(replayActorTrace(task, run, beforeBarrier, options), /Actor assignments do not replay/);

      const tool = prefix.findIndex(event => event.state === 'tool');
      const changedEvidence = structuredClone(prefix.slice(0, tool + 1));
      changedEvidence.at(-1).result.content = 'Different evidence';
      await assert.rejects(replayActorTrace(task, run, changedEvidence, options), /Actor assignments do not replay/);
    }
  }
  t.diagnostic(`Retained prefixes verified: ${checked}`);
});

// T2. A reviewed plan must match before the runner loads even a local fixture.
test('CLI executes a matching plan and rejects configuration and runtime drift before dispatch', async t => {
  const root = await mkdtemp(join(tmpdir(), 'architecture-plan-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const runtime = join(root, 'fixture.mjs');
  const marker = join(root, 'module-loaded');
  await writeFile(runtime, `import { writeFileSync } from 'node:fs';
    writeFileSync(${JSON.stringify(marker)}, 'loaded');
    export function eveRuntime({ model }) {
      return { identity: { runtime: 'scripted', model }, liabilityMicrousd: 0,
        async call() { return { text: '{"remaining":75}' }; } };
    }`);
  const exec = promisify(execFile);
  const cli = (script, ...args) => exec(process.execPath, [fileURLToPath(new URL(`../bin/${script}.mjs`, import.meta.url)), ...args],
    { env: { PATH: process.env.PATH } });
  const config = ['--runtime', 'eve', '--runtime-module', runtime, '--task', tasks[0].id, '--architecture', 'single',
    '--structured-final', '--factors'];
  const { planSha256 } = JSON.parse((await cli('run', ...config)).stdout);
  const destination = join(root, 'campaign');
  const command = ['--execute', '--plan-sha256', planSha256, '--out', destination];
  await assert.rejects(cli('run', ...config, '--plan-sha256', planSha256), /requires --execute/);
  await assert.rejects(cli('run', ...config, '--concurrency', '2', ...command), /does not match the current plan/);
  await appendFile(runtime, '\n// changed after preview\n');
  await assert.rejects(cli('run', ...config, ...command), /does not match the current plan/);
  await assert.rejects(access(marker), { code: 'ENOENT' });
  await assert.rejects(access(destination), { code: 'ENOENT' });

  const fresh = JSON.parse((await cli('run', ...config)).stdout).planSha256;
  assert.notEqual(fresh, planSha256);
  await cli('run', ...config, '--execute', '--plan-sha256', fresh, '--out', destination);
  await access(marker);
  const plan = JSON.parse(await readFile(join(destination, 'plan.json'), 'utf8'));
  assert.equal(plan.sha256, fresh);
  const replayPath = join(root, 'replay.json');
  await cli('replay-factors', destination, replayPath);
  const replay = JSON.parse(await readFile(replayPath, 'utf8'));
  assert.deepEqual(replay.tally, { scored: 7, passed: 7, invalidRoutes: 0, planned: 7 });
});

// T2. Interleaved fixture runs keep the sibling actor evidence when a reviewer fails.
test('factor CLI and replay link each parallel failure to its own case and actors', { timeout: 5000 }, async t => {
  const root = await mkdtemp(join(tmpdir(), 'architecture-case-trace-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const directory = join(root, 'run');
  const runtime = join(root, 'fixture.mjs');
  await writeFile(runtime, `export function eveRuntime() {
    return { identity: { runtime: 'scripted' }, liabilityMicrousd: 0, async call(actor) {
      if (actor.role === 'review' && actor.instructions.includes('Assignment:')) throw new Error('Reviewer unavailable');
      await new Promise(resolve => setImmediate(resolve));
      for (const tool of actor.tools) await tool.invoke();
      return { text: '{"remaining":75}' };
    } };
  }`);
  const exec = promisify(execFile);
  const cli = (script, ...args) => exec(process.execPath, [fileURLToPath(new URL(`../bin/${script}.mjs`, import.meta.url)), ...args],
    { env: { PATH: process.env.PATH } });
  await assert.rejects(cli('run', '--runtime', 'eve', '--runtime-module', runtime, '--task', tasks[0].id, '--architecture',
    'parallel-council', '--factors', '--concurrency', '3', '--execute', '--out', directory), { code: 3 });
  const resultsPath = join(directory, 'results.json');
  const eventsPath = join(directory, 'events.jsonl');
  const results = JSON.parse(await readFile(resultsPath, 'utf8'));
  const events = (await readFile(eventsPath, 'utf8')).trim().split('\n').map(JSON.parse);
  const failures = results.runs.filter(run => run.status === 'infrastructure_error');
  assert.equal(results.runs.length, 7);
  assert.equal(failures.length, 5);
  assert.equal(new Set(results.runs.map(run => run.runId)).size, 7);
  for (const run of failures) {
    assert.ok(run.runId);
    const related = events.filter(event => event.runId === run.runId);
    assert.equal(related[0].type, 'run-started');
    assert.deepEqual(related[0].profile, run.profile);
    assert.deepEqual(related.filter(event => event.state === 'completed').map(event => event.role), ['explore']);
    assert.deepEqual(related.filter(event => event.state === 'failed').map(event => event.role), ['review']);
    assert.equal(related.at(-1).type, 'run-result');
  }
  const replayPath = join(root, 'replay.json');
  await cli('replay-factors', directory, replayPath);
  const replay = JSON.parse(await readFile(replayPath, 'utf8'));
  assert.deepEqual(replay.tally, { scored: 2, passed: 2, invalidRoutes: 0, planned: 7 });
  assert.equal(replay.traceLinkedFailures, 5);
  assert.equal(replay.actorAssignmentsVerified, 16);

  const [left, right] = failures;
  const truncated = events.filter(event => event.runId !== left.runId || event.ordinal !== left.traceLength);
  await writeFile(eventsPath, truncated.map(event => JSON.stringify(event)).join('\n') + '\n');
  await assert.rejects(cli('replay-factors', directory, join(root, 'truncated.json')), /Run result does not match the actor trace/);

  const swapped = new Map([[left.runId, right.runId], [right.runId, left.runId]]);
  const changeRunId = entry => swapped.has(entry.runId) ? { ...entry, runId: swapped.get(entry.runId) } : entry;
  await writeFile(resultsPath, JSON.stringify({ ...results, runs: results.runs.map(changeRunId) }));
  await writeFile(eventsPath, events.map(event => JSON.stringify(event.type === 'run-result' ? changeRunId(event) : event)).join('\n') + '\n');
  await assert.rejects(cli('replay-factors', directory, join(root, 'swapped.json')), /Run start does not match the case/);

  const scored = results.runs.find(run => run.status === 'scored');
  const explore = scored.trace.find(event => event.state === 'invoked' && event.role === 'explore').ordinal;
  const decide = scored.trace.find(event => event.state === 'invoked' && event.role === 'decide').ordinal;
  const evidence = scored.trace.find(event => event.state === 'tool').ordinal;
  for (const [name, ordinal, change] of [
    ['instructions', explore, step => { step.instruction += ' Changed role.'; }],
    ['tool-access', explore, step => { step.toolNames.push('read_unallocated'); }],
    ['skill-access', explore, step => { step.skillIds = []; }],
    ['evidence', evidence, step => { step.result.content = 'Changed evidence.'; }],
    ['handoff', decide, step => { step.input.contributions.reverse(); }],
  ]) {
    const changedResults = structuredClone(results);
    const changedEvents = structuredClone(events);
    change(changedResults.runs.find(run => run.runId === scored.runId).trace[ordinal - 1]);
    change(changedEvents.find(event => event.runId === scored.runId && event.ordinal === ordinal));
    change(changedEvents.find(event => event.runId === scored.runId && event.type === 'run-result').trace[ordinal - 1]);
    await Promise.all([writeFile(resultsPath, JSON.stringify(changedResults)),
      writeFile(eventsPath, changedEvents.map(event => JSON.stringify(event)).join('\n') + '\n')]);
    await assert.rejects(cli('replay-factors', directory, join(root, `${name}.json`)), /Actor assignments do not replay/);
  }
});

test('role, capability and expertise switches reach the actual actor boundary independently', async () => {
  const task = tasks[0];
  const arms = factorProfiles(reference);
  const observations = [];
  for (const arm of arms) {
    const result = await runArchitecture(task, arm.profile, { identity: { runtime: 'fixture' }, async call(actor) {
      observations.push({ profile: arm.profile, role: actor.role, instructions: actor.instructions,
        tools: actor.tools.map(tool => tool.name), skills: actor.skills.map(skill => skill.id) });
      for (const tool of actor.tools) assert.equal((await tool.invoke()).id, 'adjustment');
      return { text: '{"remaining":75}' };
    } });
    assert.equal(gradeOutcome(task, result).passed, true);
  }
  const analyze = profile => Object.fromEntries(observations.filter(actor => actor.profile === profile).map(actor => [actor.role, actor]));
  const baseline = analyze(reference);
  assert.match(baseline.explore.instructions, /Bookkeeping analyst/);
  assert.deepEqual(baseline.decide.tools, []);
  assert.deepEqual(baseline.explore.skills, ['reconciliation']);
  for (const arm of arms.slice(1)) {
    const actors = analyze(arm.profile);
    for (const role of Object.keys(baseline)) {
      if (arm.factor !== 'roles') assert.equal(actors[role].instructions, baseline[role].instructions);
      if (arm.factor !== 'capabilities') assert.deepEqual(actors[role].tools, baseline[role].tools);
      if (arm.factor !== 'expertise') assert.deepEqual(actors[role].skills, baseline[role].skills);
    }
    if (arm.factor === 'roles') assert.doesNotMatch(actors.explore.instructions, /Bookkeeping analyst/);
    if (arm.factor === 'capabilities') assert.deepEqual(actors.decide.tools, arm.level === 'shared' ? ['read_adjustment'] : []);
    if (arm.factor === 'expertise') assert.deepEqual(actors.review.skills, arm.level === 'shared' ? ['reconciliation'] : []);
  }
});

test('an unregistered router answer is a scored failure and performs no actor work', async () => {
  const calls = [];
  const result = await runArchitecture(tasks[0], { ...reference, architecture: 'model-selected' }, {
    identity: { runtime: 'fixture' }, async call(actor) { calls.push(actor); return { text: 'single, because this is simple' }; },
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].outputEnum, ['single', 'sequential-council', 'parallel-council', 'whiteboard']);
  assert.equal(result.failureReason, 'invalid_route');
  assert.equal(gradeOutcome(tasks[0], result).passed, false);
  assert.equal(result.trace.at(-1).state, 'routing-rejected');
});

test('a configured workflow runs parallel stages with shared inputs and ordered handoffs across stages', { timeout: 3000 }, async () => {
  const [task] = tasks;
  const profile = { ...reference, architecture: 'configured-workflow' };
  const workflow = { version: 1, stages: [['explore', 'review'], ['review']] };
  const parallelStarted = Promise.withResolvers();
  const releaseExplorer = Promise.withResolvers();
  const calls = [];
  const result = runArchitecture(task, profile, { identity: { runtime: 'fixture' }, async call(actor) {
    calls.push(actor);
    if (calls.length === 1) { await releaseExplorer.promise; return { text: 'Proposal' }; }
    if (calls.length === 2) { parallelStarted.resolve(); return { text: 'Independent check' }; }
    return { text: actor.role === 'review' ? 'Combined check' : '{"remaining":75}' };
  } }, { workflow });
  await parallelStarted.promise;
  try {
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(calls.map(call => call.role), ['explore', 'review']);
  } finally { releaseExplorer.resolve(); }
  const outcome = await result;
  const firstStage = [{ role: 'explore', text: 'Proposal' }, { role: 'review', text: 'Independent check' }];
  assert.deepEqual(calls.map(call => call.input.contributions), [[], [], firstStage, [...firstStage, { role: 'review', text: 'Combined check' }]]);
  assert.deepEqual(calls[0].skills.map(skill => skill.id), ['reconciliation']);
  assert.deepEqual(calls[2].tools.map(tool => tool.name), ['read_adjustment']);
  assert.deepEqual(calls[3].tools, []);
  assert.deepEqual(outcome.trace.filter(event => event.state === 'completed').map(event => [event.stage, event.role]),
    [[1, 'review'], [1, 'explore'], [2, 'review'], [3, 'decide']]);
  assert.equal(gradeOutcome(task, outcome).passed, true);
});

test('a configured workflow rejects invalid plans before starting any actor', async () => {
  const [task] = tasks;
  const profile = { ...reference, architecture: 'configured-workflow' };
  for (const stages of [[], [[]], [['explore', 'explore']], [['decide']], Array(5).fill(['review']), [Array(1)]]) {
    assert.throws(() => validateWorkflow({ version: 1, stages }), /version 1 workflow/);
  }
  const runtime = { async call() { assert.fail('No actor should receive an invalid plan'); } };
  for (const workflow of [undefined, { version: 2, stages: [['review']] }, { version: 1, stages: [['explore']], extras: true }]) {
    await assert.rejects(runArchitecture(task, profile, runtime, { workflow }), /version 1 workflow/);
  }
});

test('a structured task schema reaches only the final actor and is recorded in the trace', async () => {
  const [task] = tasks;
  const finalOutputSchema = { type: 'json_schema', name: 'architecture_decision', strict: true,
    schema: { type: 'object', properties: { remaining: { type: 'integer' } }, required: ['remaining'], additionalProperties: false } };
  const calls = [];
  const runtime = { identity: { runtime: 'fixture' }, async call(actor) {
    calls.push(actor);
    return { text: actor.role === 'router' ? 'parallel-council' : '{"remaining":75}' };
  } };
  const profile = { ...reference, architecture: 'model-selected' };
  const result = await runArchitecture(task, profile, runtime, { finalOutputSchema });
  assert.deepEqual(calls.map(({ role, outputSchema }) => [role, outputSchema]), [
    ['router', undefined], ['explore', undefined], ['review', undefined], ['decide', finalOutputSchema],
  ]);
  assert.deepEqual(calls[0].outputEnum, ['single', 'sequential-council', 'parallel-council', 'whiteboard']);
  assert.deepEqual(result.trace.filter(event => event.outputSchema).map(event => event.role), ['decide']);
  assert.equal(gradeOutcome(task, result).passed, true);
  assert.notEqual(result.inputSha256, (await runArchitecture(task, profile, runtime)).inputSha256);
});

test('whiteboard editors replace shared state, preserve revision history and reject malformed edits', async () => {
  const [task] = tasks;
  const profile = { ...reference, architecture: 'editable-whiteboard' };
  const original = { proposal: 'The remaining balance is 50.', verification: 'Adjustment unverified.' };
  const revised = { proposal: 'The remaining balance is 75.', verification: 'Confirmed against the adjustment.' };
  const calls = [];
  const journal = [];
  let review = revised;
  const result = () => runArchitecture(task, profile, {
    identity: { runtime: 'fixture' }, async call(actor) {
      calls.push(actor);
      if (actor.role === 'explore') return { text: JSON.stringify(original) };
      if (actor.role === 'review') return { text: JSON.stringify(review) };
      return { text: '{"remaining":75}' };
    },
  }, { append: event => journal.push(event) });

  const accepted = await result();
  assert.deepEqual(calls.map(call => call.role), ['explore', 'review', 'decide']);
  assert.deepEqual(calls.map(call => call.outputSchema), [whiteboardEditSchema, whiteboardEditSchema, undefined]);
  assert.deepEqual(calls.map(call => call.input.contributions), [[], [{ revision: 1, board: original }], [{ revision: 2, board: revised }]]);
  assert.deepEqual(journal.filter(event => event.state === 'whiteboard-edited').map(event => event.board), [original, revised]);
  assert.equal(gradeOutcome(task, accepted).passed, true);

  const invalid = [{ ...revised, unexpected: 'Extra section' }, { ...revised, proposal: '' }, { ...revised, verification: 'a'.repeat(3001) }];
  for (const edit of invalid) {
    review = edit;
    calls.length = 0;
    const rejected = await result();
    assert.deepEqual(calls.map(call => call.role), ['explore', 'review']);
    assert.equal(rejected.failureReason, 'invalid_board_edit');
    assert.equal(rejected.trace.at(-1).state, 'whiteboard-edit-rejected');
    assert.equal(gradeOutcome(task, rejected).passed, false);
  }
});

// T2. A scripted three-way interaction makes the sign and missing-cell behavior observable.
test('the joint study reports matched two-way and three-way differences', () => {
  const profiles = jointFactorProfiles(reference.architecture);
  assert.equal(profiles.length, 8);
  assert.equal(new Set(profiles.map(profile => JSON.stringify(profile))).size, profiles.length);
  const [task] = tasks;
  const runs = profiles.map(profile => ({ profile, taskId: task.id, status: 'scored',
    grade: { passed: profile.roles === 'specialized' && profile.capabilities === 'role-specific' && profile.expertise === 'role-specific' } }));
  const result = summarizeJointFactors([task], profiles, runs);
  const rolesAndTools = result.interactions.filter(item => item.factors.join('/') === 'roles/capabilities');
  assert.deepEqual(rolesAndTools.map(item => [item.held.expertise, item.observations[0].difference]), [['shared', 0], ['role-specific', 1]]);
  const threeWay = result.interactions.find(item => item.factors.length === 3);
  assert.equal(threeWay.observations[0].difference, 1);
  const missing = summarizeJointFactors([task], profiles, runs.slice(0, -1));
  assert.equal(missing.cells.at(-1).scored, 0);
  assert.equal(missing.cells.at(-1).outcomes[0].passed, null);
  assert.equal(missing.interactions.find(item => item.factors.length === 3).observations[0].difference, null);
  assert.throws(() => summarizeJointFactors([task], profiles.slice(0, -1), runs.slice(0, -1)), /every planned combination/);
});

test('all ternary factorial panels agree with successive subtraction on the eight named cells', () => {
  const profiles = jointFactorProfiles(reference.architecture);
  const task = { id: 'exhaustive-panel' };
  const corner = ({ roles, capabilities, expertise }) =>
    [roles === 'specialized', capabilities === 'role-specific', expertise === 'role-specific'].map(Number).join('');
  assert.deepEqual(profiles.map(corner), ['000', '001', '010', '011', '100', '101', '110', '111']);
  const difference = (low, high) => low === null || high === null ? null : high - low;
  const interaction = (lowLow, lowHigh, highLow, highHigh) =>
    difference(difference(lowLow, lowHigh), difference(highLow, highHigh));
  for (let code = 0; code < 3 ** profiles.length; code++) {
    const panel = Array.from(code.toString(3).padStart(profiles.length, '0'), digit =>
      digit === '2' ? null : Number(digit));
    const [a, b, c, d, e, f, g, h] = panel;
    const rolesAndToolsShared = interaction(a, c, e, g);
    const rolesAndToolsSpecific = interaction(b, d, f, h);
    const expected = {
      'capabilities/expertise@roles=general': interaction(a, b, c, d),
      'capabilities/expertise@roles=specialized': interaction(e, f, g, h),
      'roles/expertise@capabilities=shared': interaction(a, b, e, f),
      'roles/expertise@capabilities=role-specific': interaction(c, d, g, h),
      'roles/capabilities@expertise=shared': rolesAndToolsShared,
      'roles/capabilities@expertise=role-specific': rolesAndToolsSpecific,
      'roles/capabilities/expertise@': difference(rolesAndToolsShared, rolesAndToolsSpecific),
    };
    const runs = panel.flatMap((value, index) => {
      const cell = { taskId: task.id, profile: profiles[index] };
      if (value !== null) return [{ ...cell, status: 'scored', grade: { passed: value === 1 } }];
      return (code + index) % 2 === 0 ? [] : [{ ...cell, status: 'infrastructure_error' }];
    }).reverse();
    const observed = summarizeJointFactors([task], profiles, runs);
    const contrasts = Object.fromEntries(observed.interactions.map(({ factors, held, observations }) => [
      `${factors.join('/')}@${Object.entries(held).map(([factor, level]) => `${factor}=${level}`).join('')}`,
      observations[0].difference,
    ]));
    assert.equal(observed.interactions.length, 7);
    assert.deepEqual(contrasts, expected, `Ternary panel ${panel.map(value => value ?? '?').join('')}`);
    assert.deepEqual(observed.cells.map(cell => cell.outcomes[0].passed),
      panel.map(value => value === null ? null : value === 1));
  }
});

test('all joint profiles expose the assigned instructions, tools and skills to actors', async () => {
  const task = tasks[0];
  for (const profile of jointFactorProfiles(reference.architecture)) {
    const result = await runArchitecture(task, profile, { identity: { runtime: 'fixture' }, async call(actor) {
      assert.equal(actor.instructions.includes('Assignment:'), profile.roles === 'specialized');
      const toolExpected = actor.role !== 'decide' || profile.capabilities === 'shared';
      const skillExpected = actor.role !== 'review' || profile.expertise === 'shared';
      assert.deepEqual(actor.tools.map(tool => tool.name), toolExpected ? ['read_adjustment'] : []);
      assert.deepEqual(actor.skills.map(skill => skill.id), skillExpected ? ['reconciliation'] : []);
      return { text: '{"remaining":75}' };
    } });
    assert.equal(gradeOutcome(task, result).passed, true);
  }
});
