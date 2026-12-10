import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual, promisify } from 'node:util';
import { gradeOutcome } from '../src/architectures.mjs';
import { casePass, factorProfiles, summarizeFactors, summarizeJointFactors } from '../src/factor-study.mjs';

const args = process.argv.slice(2);
const allowPartial = args[0] === '--partial';
if (allowPartial) args.shift();
const topologyMode = args[0] === '--topologies';
if (args.length !== 3 && (topologyMode || allowPartial || args.length !== 1)) {
  throw new Error('Pass two factor run directories and a new report path, --topologies with one run and a new report path, or only a path for the original comparison');
}
const archives = new URL('../docs/results/2026/', import.meta.url);
const hash = value => createHash('sha256').update(value).digest('hex');
const caseKey = ({ taskId, profile }) => [taskId, profile.architecture, profile.roles, profile.capabilities, profile.expertise].join('/');
const pairKey = (contrast, pair) => [contrast.architecture, contrast.factor, contrast.referenceLevel, contrast.level, pair.taskId].join('/');

async function readArchive(path, usesReplay = true) {
  const filenames = ['plan.json', 'results.json', 'events.jsonl', ...(usesReplay ? ['replay.json'] : [])];
  const bytes = await Promise.all(filenames.map(name => readFile(new URL(path + '/' + name, archives), 'utf8')));
  const [{ sha256, ...plan }, results] = bytes.slice(0, 2).map(JSON.parse);
  assert.equal(sha256, hash(JSON.stringify(plan)));
  assert.equal(results.planSha256, sha256);
  assert.equal(results.runs.length, plan.tasks.length * plan.profiles.length);
  const replay = usesReplay ? JSON.parse(bytes[3]) : undefined;
  if (replay) {
    assert.equal(replay.planSha256, sha256);
    assert.equal(replay.resultsSha256, hash(bytes[1]));
    assert.equal(replay.eventsSha256, hash(bytes[2]));
  }
  return { plan, results, replay, source: { path, hashes: Object.fromEntries(filenames.map((name, index) => [name, hash(bytes[index])])) } };
}

function indexRuns(runs) {
  const indexed = new Map(runs.map(run => [caseKey(run), run]));
  assert.equal(indexed.size, runs.length);
  return indexed;
}

function regrade(archive, recovery) {
  const { plan, results, replay } = archive;
  const tasks = new Map(plan.tasks.map(task => [task.id, task]));
  const replayed = indexRuns(replay.observations);
  assert.equal(replayed.size, results.runs.length);
  const recovered = indexRuns(recovery?.results.runs ?? []);
  if (recovery) {
    assert.equal(recovery.plan.model, plan.model);
    assert.equal(recovery.plan.runtime, plan.runtime);
    for (const task of recovery.plan.tasks) assert.deepEqual(task, tasks.get(task.id));
  }
  const original = [];
  const diagnostic = [];
  let removedFences = 0;
  for (const initial of indexRuns(results.runs).values()) {
    const key = caseKey(initial);
    const verified = replayed.get(key);
    assert.ok(verified);
    let run = initial;
    if (initial.status === 'scored') {
      assert.equal(verified.status, 'scored');
      assert.deepEqual(verified.grade, initial.grade);
    } else if (verified.failureReason === 'invalid_route') {
      run = { ...verified };
    } else {
      assert.equal(verified.status, 'infrastructure_error');
      run = recovered.get(key);
      assert.ok(run, 'Unmatched infrastructure failure');
      recovered.delete(key);
    }
    assert.equal(run.status, 'scored');
    assert.deepEqual(run.grade, gradeOutcome(tasks.get(run.taskId), run));
    original.push(run);

    // Change only a single enclosing Markdown code fence, symmetrically.
    const fence = run.output?.match(/^\s*```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```[ \t]*\s*$/i);
    if (fence) removedFences++;
    diagnostic.push(fence ? { ...run, grade: gradeOutcome(tasks.get(run.taskId), { ...run, output: fence[1] }) } : run);
  }
  assert.equal(recovered.size, 0, 'The recovery supplied an unrelated case');
  return { original, diagnostic, removedFences };
}

function overlap(rows) {
  const count = (openai, eve) => rows.filter(row => row.openai === openai && row.eve === eve).length;
  return { matched: rows.length, bothPassed: count(true, true), openaiOnly: count(true, false),
    eveOnly: count(false, true), neitherPassed: count(false, false) };
}

function matchesByFactor(plan, openai, eve) {
  const architectureNames = [...new Set(plan.profiles.map(profile => profile.architecture))];
  const arms = architectureNames.flatMap(name => factorProfiles(plan.profiles.find(profile => profile.architecture === name)));
  assert.deepEqual(arms.map(arm => arm.profile), plan.profiles);
  const flatten = runs => summarizeFactors(plan.tasks, arms, runs).flatMap(contrast => contrast.pairs.map(pair =>
    ({ key: pairKey(contrast, pair), architecture: contrast.architecture, factor: contrast.factor, referenceLevel: contrast.referenceLevel,
      level: contrast.level, taskId: pair.taskId, effect: pair.effect })));
  const other = new Map(flatten(eve).map(pair => [pair.key, pair.effect]));
  const pairs = flatten(openai).map(pair => {
    const effect = other.get(pair.key);
    assert.ok(effect && effect !== 'unscored' && pair.effect !== 'unscored');
    return { ...pair, openai: pair.effect, eve: effect };
  });
  return Object.fromEntries([...new Set(pairs.map(pair => pair.factor))].map(factor => {
    const group = pairs.filter(pair => pair.factor === factor);
    const count = predicate => group.filter(predicate).length;
    return [factor, { matched: group.length,
      sameGain: count(row => row.openai === 'gained' && row.eve === 'gained'),
      sameLoss: count(row => row.openai === 'lost' && row.eve === 'lost'),
      opposite: count(row => row.openai !== 'unchanged' && row.eve !== 'unchanged' && row.openai !== row.eve),
      oneChanged: count(row => (row.openai === 'unchanged') !== (row.eve === 'unchanged')),
      neitherChanged: count(row => row.openai === 'unchanged' && row.eve === 'unchanged'),
      sharedChanges: group.filter(row => row.openai === row.eve && row.openai !== 'unchanged')
        .map(({ architecture, taskId, referenceLevel, level, effect }) => ({ architecture, taskId, referenceLevel, level, effect })),
    }];
  }));
}

function compare(openai, eve, recovery, joint = false) {
  const { plan } = openai;
  assert.deepEqual(plan.tasks, eve.plan.tasks);
  assert.deepEqual(plan.profiles, eve.plan.profiles);
  const left = regrade(openai);
  const right = regrade(eve, recovery);
  const statuses = Object.fromEntries(['original', 'diagnostic'].map(mode => {
    const indexed = indexRuns(right[mode]);
    const rows = left[mode].map(run => {
      const paired = indexed.get(caseKey(run));
      assert.ok(paired);
      return { taskId: run.taskId, profile: run.profile, openai: run.grade.passed, eve: paired.grade.passed };
    });
    const byTask = Object.fromEntries(plan.tasks.map(task => [task.id, overlap(rows.filter(row => row.taskId === task.id))]));
    const summarize = runs => summarizeJointFactors(plan.tasks, plan.profiles, runs).interactions.flatMap(row => row.observations)
      .filter(row => { assert.notEqual(row.difference, null); return row.difference !== 0; }).length;
    const effects = joint ? { nonzeroJointContrasts: { openai: summarize(left[mode]), eve: summarize(right[mode]) } } :
      { factorAgreement: matchesByFactor(plan, left[mode], right[mode]) };
    return [mode, { ...overlap(rows), byTask, ...effects }];
  }));
  return { models: { openai: plan.model, eve: eve.plan.model },
    fencesRemoved: { openai: left.removedFences, eve: right.removedFences },
    sources: [openai.source, eve.source, ...(recovery ? [recovery.source] : [])],
    ...statuses };
}

async function replayArchive(directory, destination) {
  const script = fileURLToPath(new URL('./replay-factors.mjs', import.meta.url));
  await promisify(execFile)(process.execPath, [script, ...(allowPartial ? ['--partial'] : []), directory, destination],
    { env: { PATH: process.env.PATH } });
  const [planBytes, replayBytes] = await Promise.all([readFile(join(directory, 'plan.json')), readFile(destination)]);
  const { sha256, ...plan } = JSON.parse(planBytes);
  const replay = JSON.parse(replayBytes);
  assert.equal(sha256, hash(JSON.stringify(plan)), 'Archived plan seal does not match');
  assert.equal(sha256, replay.planSha256, 'Archived plan changed during replay');
  const { model, runtime, concurrency, budgetMicrousd, runtimeModuleSha256, actorContract, finalGradeContract } = plan;
  return { plan, replay, source: { directory, model, runtime, concurrency, budgetMicrousd, runtimeModuleSha256, actorContract, planSha256: sha256,
    ...(plan.taskCohort ? { taskCohort: plan.taskCohort } : {}),
    ...(finalGradeContract ? { finalGradeContract } : {}),
    ...(replay.partial ? { partial: replay.partial } : { resultsSha256: replay.resultsSha256 }),
    eventsSha256: replay.eventsSha256 } };
}

function summarizePairs(pairs) {
  const count = predicate => pairs.filter(predicate).length;
  const scored = pairs.filter(({ left, right }) => left.passed !== null && right.passed !== null);
  const overlapCount = (a, b) => scored.filter(({ left, right }) => left.passed === a && right.passed === b).length;
  return { planned: pairs.length, matchedScored: scored.length, leftUnscored: count(pair => pair.left.passed === null),
    rightUnscored: count(pair => pair.right.passed === null), bothPassed: overlapCount(true, true), leftOnly: overlapCount(true, false),
    rightOnly: overlapCount(false, true), neitherPassed: overlapCount(false, false) };
}

function gradeSide(run) {
  const { status, failureReason, selectedArchitecture } = run;
  return { status, passed: casePass(run, { allowPending: true }) ?? null, ...(failureReason ? { failureReason } : {}),
    ...(selectedArchitecture ? { selectedArchitecture } : {}) };
}

async function compareTopologies(directory) {
  const scratch = await mkdtemp(join(tmpdir(), 'architecture-topology-replay-'));
  try {
    const { plan, replay, source } = await replayArchive(directory, join(scratch, 'replay.json'));
    const names = [...new Set(plan.profiles.map(profile => profile.architecture))];
    if (names.length < 2) throw new Error('Compare topologies in a factor run with at least two planned architectures');
    const taskKinds = new Map(plan.tasks.map(({ id, kind }) => [id, kind]));
    const kinds = [...new Set(taskKinds.values())];
    const index = new Map(names.map(name => [name, new Map()]));
    for (const run of replay.observations) {
      const { architecture, roles, capabilities, expertise } = run.profile;
      const key = JSON.stringify([run.taskId, roles, capabilities, expertise]);
      const cases = index.get(architecture);
      assert.ok(!cases.has(key), 'Duplicate comparison cell');
      cases.set(key, { taskId: run.taskId, kind: taskKinds.get(run.taskId), roles, capabilities, expertise, outcome: gradeSide(run) });
    }
    const comparisons = names.flatMap((leftArchitecture, position) => names.slice(position + 1).map(rightArchitecture => {
      const first = index.get(leftArchitecture);
      const second = index.get(rightArchitecture);
      const pairs = [...first.entries()].flatMap(([key, { outcome, ...cell }]) => {
        const match = second.get(key);
        return match ? [{ ...cell, left: outcome, right: match.outcome }] : [];
      });
      return { leftArchitecture, rightArchitecture,
        unmatchedCases: { left: first.size - pairs.length, right: second.size - pairs.length },
        summary: summarizePairs(pairs),
        byTaskKind: Object.fromEntries(kinds.map(kind => [kind, summarizePairs(pairs.filter(pair => pair.kind === kind))])), pairs };
    }));
    const schema = source.partial ? 'gen-3660-partial-topology-contrasts-v1' : 'gen-3660-topology-contrasts-v1';
    return { schema, design: plan.jointFactorStudy ? 'joint' : 'one-factor', source,
      ...(plan.routeChoices ? { routeChoices: plan.routeChoices } : {}), comparisons };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

function pairContrasts(left, right, joint) {
  const key = joint ? 'observations' : 'pairs';
  const measure = joint ? 'difference' : 'effect';
  const identity = ({ architecture, factors, held, factor, referenceLevel, level }) => joint
    ? { architecture, factors, held } : { architecture, factor, referenceLevel, level };
  assert.deepEqual(left.map(identity), right.map(identity), 'Factor contrasts differ');
  return left.map((contrast, index) => {
    const rows = contrast[key];
    const other = right[index][key];
    assert.deepEqual(rows.map(row => row.taskId), other.map(row => row.taskId), 'Contrast tasks differ');
    return { ...identity(contrast), observations: rows.map((row, offset) => ({
      taskId: row.taskId, left: row[measure], right: other[offset][measure],
    })) };
  });
}

async function compareRuns(leftDirectory, rightDirectory) {
  const scratch = await mkdtemp(join(tmpdir(), 'architecture-paired-replay-'));
  try {
    const completed = await Promise.allSettled([
      replayArchive(leftDirectory, join(scratch, 'left.json')), replayArchive(rightDirectory, join(scratch, 'right.json')),
    ]);
    const failed = completed.find(result => result.status === 'rejected');
    if (failed) throw failed.reason;
    const [left, right] = completed.map(result => result.value);
    for (const field of ['version', 'factorStudy', 'jointFactorStudy', 'taskCohort', 'tasks', 'profiles',
      'routingContract', 'routeChoices', 'finalReplies', 'finalGradeContract', 'whiteboardEdit', 'workflow']) {
      if (!isDeepStrictEqual(left.plan[field], right.plan[field])) throw new Error(`Factor runs differ in ${field}`);
    }
    const other = indexRuns(right.replay.observations);
    const pairs = [...indexRuns(left.replay.observations)].map(([key, item]) => {
      const match = other.get(key);
      assert.ok(match, 'Factor run is missing a matching case');
      other.delete(key);
      return { taskId: item.taskId, profile: item.profile, left: gradeSide(item), right: gradeSide(match) };
    });
    assert.equal(other.size, 0, 'Factor run has unrelated cases');
    const joint = left.plan.jointFactorStudy === 'binary-interactions-v1';
    const contrasts = run => joint ? run.replay.jointFactors.interactions : run.replay.contrasts;
    const architectures = new Set(left.plan.profiles.map(profile => profile.architecture));
    const schema = left.source.partial || right.source.partial ? 'gen-3660-partial-factor-run-pairing-v1' : 'gen-3660-factor-run-pairing-v1';
    return { schema, design: joint ? 'joint' : 'one-factor',
      ...(left.plan.routeChoices ? { routeChoices: left.plan.routeChoices } : {}),
      left: left.source, right: right.source, summary: summarizePairs(pairs),
      byTask: Object.fromEntries(left.plan.tasks.map(task => [task.id, summarizePairs(pairs.filter(row => row.taskId === task.id))])),
      byArchitecture: Object.fromEntries([...architectures].map(name => [name, summarizePairs(pairs.filter(row => row.profile.architecture === name))])),
      pairs, contrasts: pairContrasts(contrasts(left), contrasts(right), joint) };
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

async function compareHistoricalRuns() {
  const [openaiOne, eveOne, eveRecovery, openaiJoint, eveJoint] = await Promise.all([
    readArchive('11-17/openai-one-factor-study'), readArchive('11-18/eve-native-one-factor'),
    readArchive('11-18/eve-native-one-factor-recovery', false),
    readArchive('11-18/openai-parallel-joint-factors'), readArchive('11-18/eve-native-parallel-joint-factors'),
  ]);
  return { schema: 'gen-3660-archived-factor-comparison-v1',
    oneFactor: compare(openaiOne, eveOne, eveRecovery), joint: compare(openaiJoint, eveJoint, undefined, true) };
}

const report = topologyMode ? await compareTopologies(args[1]) : args.length === 3
  ? await compareRuns(args[0], args[1]) : await compareHistoricalRuns();
await writeFile(args.at(-1), JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
