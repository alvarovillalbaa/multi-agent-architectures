import { createHash } from 'node:crypto';

const legacyRouterError = createHash('sha256').update('Router did not choose a registered architecture').digest('hex');

export function isLegacyInvalidRoute(version, run) {
  return version === 2 && run.status === 'infrastructure_error' && run.profile.architecture === 'model-selected' &&
    run.fingerprint === legacyRouterError;
}

export function casePass(run, { allowPending = false } = {}) {
  if (run.status === 'scored' && typeof run.grade?.passed === 'boolean') return run.grade.passed;
  const unscored = run.status === 'infrastructure_error' ||
    (allowPending && ['interrupted', 'not_started'].includes(run.status));
  if (unscored && !Object.hasOwn(run, 'grade')) return undefined;
  throw new Error(`Case grade does not match its status for ${run.taskId}`);
}

const alternatives = {
  roles: ['uniform', 'general', 'specialized'],
  capabilities: ['none', 'shared', 'role-specific'],
  expertise: ['none', 'shared', 'role-specific'],
};

const jointLevels = {
  roles: ['general', 'specialized'],
  capabilities: ['shared', 'role-specific'],
  expertise: ['shared', 'role-specific'],
};

function profileKey(profile) {
  return [profile.architecture, profile.roles, profile.capabilities, profile.expertise].join('/');
}

export function campaignCases(tasks, profiles) {
  // Rotate the order for each task so every arm participates throughout the run.
  return profiles.flatMap((_, index) => tasks.map((task, offset) => ({
    task, profile: profiles[(index + offset) % profiles.length],
  })));
}

export function factorProfiles(reference) {
  const controls = Object.entries(alternatives).flatMap(([factor, levels]) =>
    levels.filter(level => level !== reference[factor]).map(level => ({
      profile: { ...reference, [factor]: level }, factor, level,
    })),
  );
  return [{ profile: reference, factor: null, level: null }, ...controls];
}

function indexGrades(tasks, profiles, runs) {
  const grades = new Map();
  const knownTasks = new Set(tasks.map(task => task.id));
  const knownProfiles = new Set(profiles.map(profileKey));
  for (const run of runs) {
    const profile = profileKey(run.profile);
    const key = `${profile}/${run.taskId}`;
    if (!knownProfiles.has(profile) || !knownTasks.has(run.taskId) || grades.has(key)) {
      throw new Error('Unexpected or duplicate factor-study observation');
    }
    grades.set(key, casePass(run));
  }
  return (profile, taskId) => grades.get(`${profileKey(profile)}/${taskId}`);
}

export function summarizeFactors(tasks, arms, runs) {
  const grade = indexGrades(tasks, arms.map(arm => arm.profile), runs);
  const references = new Map(arms.filter(arm => arm.factor === null).map(arm => [arm.profile.architecture, arm.profile]));
  const contrasts = [];
  for (const { profile, factor, level } of arms) {
    if (factor === null) continue;
    const reference = references.get(profile.architecture);
    if (!reference || !alternatives[factor]?.includes(level) || profile[factor] !== level || reference[factor] === level ||
        Object.keys(alternatives).some(other => other !== factor && profile[other] !== reference[other])) {
      throw new Error('Each arm must differ from its reference on exactly one factor');
    }
    const pairs = tasks.map(({ id }) => {
      const before = grade(reference, id);
      const after = grade(profile, id);
      const effect = before === undefined || after === undefined ? 'unscored' :
        before === after ? 'unchanged' : after ? 'gained' : 'lost';
      return { taskId: id, referencePassed: before ?? null, variantPassed: after ?? null, effect };
    });
    const count = effect => pairs.filter(pair => pair.effect === effect).length;
    contrasts.push({ architecture: profile.architecture, factor, referenceLevel: reference[factor], level, pairs,
      gained: count('gained'), lost: count('lost'), unchanged: count('unchanged'), unscored: count('unscored') });
  }
  return contrasts;
}

export function jointFactorProfiles(architecture) {
  return jointLevels.roles.flatMap(roles => jointLevels.capabilities.flatMap(capabilities =>
    jointLevels.expertise.map(expertise => ({ architecture, roles, capabilities, expertise }))));
}

export function summarizeJointFactors(tasks, profiles, runs) {
  const grade = indexGrades(tasks, profiles, runs);
  const architectures = [...new Set(profiles.map(profile => profile.architecture))];
  const expected = architectures.flatMap(jointFactorProfiles);
  if (expected.length !== profiles.length || expected.some((profile, index) => profileKey(profile) !== profileKey(profiles[index]))) {
    throw new Error('Joint factor study requires every planned combination exactly once');
  }
  const cells = profiles.map(profile => {
    const outcomes = tasks.map(task => ({ taskId: task.id, passed: grade(profile, task.id) ?? null }));
    return { profile, outcomes, scored: outcomes.filter(row => row.passed !== null).length,
      passed: outcomes.filter(row => row.passed === true).length };
  });
  const factors = Object.keys(jointLevels);
  const groups = [...factors.map(held => factors.filter(factor => factor !== held)), factors];
  const interactions = architectures.flatMap(architecture => groups.flatMap(group => {
    const held = factors.find(factor => !group.includes(factor));
    const conditions = held ? jointLevels[held].map(level => ({ [held]: level })) : [{}];
    return conditions.map(condition => {
      const matching = profiles.filter(profile => profile.architecture === architecture && (!held || profile[held] === condition[held]));
      const observations = tasks.map(({ id }) => {
        const outcomes = matching.map(profile => grade(profile, id));
        if (outcomes.some(value => value === undefined)) return { taskId: id, difference: null };
        const difference = matching.reduce((sum, profile, index) => {
          const sign = group.reduce((weight, factor) => weight * (profile[factor] === jointLevels[factor][1] ? 1 : -1), 1);
          return sum + sign * Number(outcomes[index]);
        }, 0);
        return { taskId: id, difference };
      });
      return { architecture, factors: group, held: condition, observations };
    });
  }));
  return { levels: jointLevels, cells, interactions };
}
