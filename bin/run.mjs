import { mkdir, open, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { defaultArchitectures, gradeOutcome, runArchitecture, uniqueFinalGradeContract, validateProfile, validateRouteChoices, validateWorkflow, whiteboardEditSchema } from '../src/architectures.mjs';
import { campaignCases, factorProfiles, jointFactorProfiles, summarizeFactors, summarizeJointFactors } from '../src/factor-study.mjs';
import { eveSessionReservationMicrousd } from '../src/eve-actor.mjs';
import { openAiUsageContract } from '../src/openai-usage.mjs';
import { taskCohorts } from '../src/research-tasks.mjs';

const { values } = parseArgs({ options: {
  runtime: { type: 'string', default: 'openai' }, 'runtime-module': { type: 'string' },
  model: { type: 'string' }, architecture: { type: 'string', multiple: true },
  workflow: { type: 'string' }, route: { type: 'string', multiple: true },
  roles: { type: 'string' }, capabilities: { type: 'string' },
  expertise: { type: 'string' }, out: { type: 'string' }, execute: { type: 'boolean' }, 'plan-sha256': { type: 'string' },
  task: { type: 'string', multiple: true },
  cohort: { type: 'string', default: 'starter-v1' },
  factors: { type: 'boolean' }, 'joint-factors': { type: 'boolean' }, 'structured-final': { type: 'boolean' },
  concurrency: { type: 'string', default: '1' },
} });
if (!Object.hasOwn(taskCohorts, values.cohort)) throw new Error('Choose a registered task cohort');
const { tasks: allTasks, finalReplies: schemas } = taskCohorts[values.cohort];
const tasks = allTasks.filter(task => !values.task || values.task.includes(task.id));
if (!tasks.length || values.task && tasks.length !== values.task.length) throw new Error('Choose unique, registered tasks');
let finalReplies;
if (values['structured-final']) {
  finalReplies = Object.fromEntries(tasks.map(({ id }) => {
    if (!Object.hasOwn(schemas, id)) throw new Error(`Missing a structured final reply schema for ${id}`);
    return [id, { type: 'json_schema', name: 'architecture_decision', strict: true, schema: schemas[id] }];
  }));
}
if (!['openai', 'eve'].includes(values.runtime)) throw new Error('Runtime must be openai or eve');
const model = values.model ?? (values.runtime === 'eve' ? 'google/gemini-4-hydrogen' : 'gpt-6.2-sol');
if (/^(?:(?:openai\/)?(?:gpt-6\.2-astra|gpt-4\.1-mini)|(?:anthropic\/)?claude-fable)(?:-|$)/i.test(model.trim())) {
  throw new Error('The current campaign excludes Astra, Fable, and GPT-4.1 mini');
}
if (values['runtime-module'] !== undefined && (values.runtime !== 'eve' || !values['runtime-module'].trim())) {
  throw new Error('Provide a local Eve runtime module with --runtime eve');
}
if (Boolean(values.out) !== Boolean(values.execute)) throw new Error('Pass --execute and --out new-directory together');
const expectedPlanSha256 = values['plan-sha256'];
if (expectedPlanSha256 !== undefined && !values.execute) throw new Error('--plan-sha256 requires --execute');
const joint = values['joint-factors'];
if (joint && (values.factors || [values.roles, values.capabilities, values.expertise].some(level => level !== undefined))) {
  throw new Error('The joint factor study fixes all factor levels');
}
const concurrency = Number(values.concurrency);
if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 8) throw new Error('Use concurrency 1–8');
const workflow = values.workflow === undefined ? undefined : validateWorkflow(JSON.parse(await readFile(values.workflow, 'utf8')));
const routeChoices = validateRouteChoices(values.route);
const architectures = values.architecture ?? (routeChoices ? ['model-selected'] : workflow ? ['configured-workflow'] : defaultArchitectures);
if (new Set(architectures).size !== architectures.length) throw new Error('Choose unique architectures');
if (routeChoices && !architectures.includes('model-selected')) throw new Error('Use --route with the model-selected architecture');
const availableArchitectures = [...architectures, ...(routeChoices ?? [])];
if (availableArchitectures.includes('configured-workflow') !== Boolean(workflow)) {
  throw new Error('Select or route to configured-workflow with a --workflow file');
}
const references = architectures.map(architecture => validateProfile({
  architecture, roles: values.roles ?? 'specialized', capabilities: values.capabilities ?? 'role-specific', expertise: values.expertise ?? 'role-specific',
}));
const arms = values.factors ? references.flatMap(factorProfiles) : references.map(profile => ({ profile }));
const profiles = joint ? architectures.flatMap(jointFactorProfiles) : arms.map(arm => arm.profile);
const eveCalls = { single: 1, 'sequential-council': 3, 'parallel-council': 3, whiteboard: 4, 'model-selected': 5, 'editable-whiteboard': 3 };
if (workflow) eveCalls['configured-workflow'] = workflow.stages.flat().length + 1;
if (routeChoices) eveCalls['model-selected'] = 1 + Math.max(...routeChoices.map(name => eveCalls[name]));
const whiteboardEdit = availableArchitectures.includes('editable-whiteboard') ? { whiteboardEdit: whiteboardEditSchema } : {};
const budgetMicrousd = values.runtime === 'eve'
  ? eveSessionReservationMicrousd * tasks.length * profiles.reduce((sum, profile) => sum + eveCalls[profile.architecture], 0)
  : joint ? architectures.length * 1_000_000 : values.factors ? 4_000_000 : 2_000_000;
const runtimeModule = values['runtime-module'] ? pathToFileURL(resolve(values['runtime-module'])) : null;
const runtimeModuleSha256 = runtimeModule ? createHash('sha256').update(await readFile(runtimeModule)).digest('hex') : null;
const protocol = { version: joint ? 4 : 3, model, runtime: values.runtime, profiles, tasks, concurrency, factorStudy: Boolean(values.factors), budgetMicrousd,
  routingContract: routeChoices ? 'structured-enum-v2' : 'structured-enum-v1', runTraceContract: 'run-id-v1', actorTraceContract: 'actor-assignment-v1',
  ...(values.cohort === 'starter-v1' ? {} : { taskCohort: values.cohort }),
  ...(joint ? { jointFactorStudy: 'binary-interactions-v1' } : {}),
  ...(!runtimeModule ? { usageTraceContract: 'actor-invocation-v1' } : {}),
  ...(values.runtime === 'openai' ? { openAiUsageContract } : {}),
  ...(values.runtime === 'eve' ? { actorContract: 'research-actor-v2' } : {}),
  ...(runtimeModuleSha256 ? { runtimeModuleSha256 } : {}),
  ...(finalReplies ? { finalReplies, finalGradeContract: uniqueFinalGradeContract } : {}), ...whiteboardEdit,
  ...(workflow ? { workflow } : {}), ...(routeChoices ? { routeChoices } : {}) };
const plan = { ...protocol, sha256: createHash('sha256').update(JSON.stringify(protocol)).digest('hex') };
if (expectedPlanSha256 !== undefined && expectedPlanSha256 !== plan.sha256) {
  throw new Error('Previewed plan SHA-256 does not match the current plan');
}
if (!values.execute) {
  console.log(JSON.stringify({ planSha256: plan.sha256, tasks: tasks.map(task => task.id), profiles, model, budgetMicrousd,
    runs: tasks.length * profiles.length, actorTraceContract: plan.actorTraceContract,
    ...(plan.taskCohort ? { taskCohort: plan.taskCohort } : {}),
    ...(runtimeModuleSha256 ? { runtimeModuleSha256 } : {}),
    ...(finalReplies ? { finalReplies, finalGradeContract: plan.finalGradeContract } : {}),
    ...(plan.usageTraceContract ? { usageTraceContract: plan.usageTraceContract } : {}),
    ...(plan.openAiUsageContract ? { openAiUsageContract: plan.openAiUsageContract } : {}),
    ...whiteboardEdit, ...(workflow ? { workflow } : {}), ...(routeChoices ? { routeChoices } : {}) }, null, 2));
} else {
  await mkdir(values.out, { mode: 0o700 });
  const save = (file, value) => writeFile(join(values.out, file), JSON.stringify(value, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  await save('plan.json', plan);
  const journal = await open(join(values.out, 'events.jsonl'), 'wx', 0o600);
  let queue = Promise.resolve();
  const append = entry => {
    queue = queue.then(async () => { await journal.write(JSON.stringify(entry) + '\n'); await journal.sync(); });
    return queue;
  };
  try {
    const runtime = values.runtime === 'openai'
      ? (await import('../src/openai-runtime.mjs')).openaiRuntime({ model, budgetMicrousd: plan.budgetMicrousd, append })
      : (await import(runtimeModule?.href ?? '../src/eve-runtime.mjs')).eveRuntime({ model, budgetMicrousd: plan.budgetMicrousd, append });
    const work = campaignCases(tasks, profiles);
    const runs = new Array(work.length);
    let next = 0;
    const worker = async () => {
      while (next < work.length) {
        const index = next++;
        const { profile, task } = work[index];
        const runId = crypto.randomUUID();
        await append({ type: 'run-started', runId, taskId: task.id, profile });
        let traceLength = 0;
        try {
          const result = await runArchitecture(task, profile, runtime, {
            runId, workflow, routeChoices, finalOutputSchema: finalReplies?.[task.id],
            append: event => {
              traceLength = event.ordinal;
              return append(event);
            },
          });
          runs[index] = { ...result, grade: gradeOutcome(task, result, { finalGradeContract: plan.finalGradeContract }), status: 'scored' };
        } catch (error) {
          const fingerprint = createHash('sha256').update(String(error.message)).digest('hex');
          runs[index] = { runId, taskId: task.id, profile, status: 'infrastructure_error', traceLength, errorType: error.name, fingerprint };
        }
        await append({ type: 'run-result', ...runs[index] });
      }
    };
    const workers = await Promise.allSettled(Array.from({ length: concurrency }, worker));
    for (const state of workers) if (state.status === 'rejected') throw state.reason;
    await save('results.json', { planSha256: plan.sha256, runs, liabilityMicrousd: runtime.liabilityMicrousd });
    if (values.factors) await save('contrasts.json', summarizeFactors(tasks, arms, runs));
    if (joint) await save('interactions.json', summarizeJointFactors(tasks, profiles, runs));
    const scored = runs.filter(run => run.status === 'scored').length;
    console.log(JSON.stringify({ output: values.out, scored, planned: runs.length }));
    if (scored !== runs.length) process.exitCode = 3;
  } finally {
    await journal.close();
  }
}
