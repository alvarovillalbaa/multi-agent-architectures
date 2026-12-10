import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, readFile, statfs, writeFile } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { digest, seal, unseal } from '../src/graph-contract.mjs';
import { coordinationCorpus } from '../src/coordination-live-corpus.mjs';
import { realtimeDriver } from '../src/graph-engine.mjs';
import { Ledger } from '../src/graph-ledger.mjs';
import { inputLimit, inspectProvider, liveRunner, models, quote } from '../src/graph-live.mjs';
import { verifyCalibration } from '../src/graph-plan.mjs';
import { createTaskPlan, executeTaskPlan, taskAuthority } from '../src/task-plan.mjs';
import { fromModelActions } from '../src/task-plan-design.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const { values, positionals: [op] } = parseArgs({ allowPositionals: true, options: {
  out: { type: 'string' }, ledger: { type: 'string' }, calibration: { type: 'string' }, 'calibration-plan': { type: 'string' },
  live: { type: 'boolean' }, descriptions: { type: 'boolean' },
} });
const need = key => { if (!values[key]) throw new Error('Provide --' + key); return values[key]; };
const out = need('out');
const read = async file => JSON.parse(await readFile(file, 'utf8'));
const write = (file, value) => writeFile(join(out, file), (typeof value === 'string' ? value : JSON.stringify(value, null, 2)) + '\n', { flag: 'wx', mode: 0o600 });
const now = () => new Date().toISOString();
const provider = 'gateway', model = models.gateway[0], gatewayBackend = 'google', outputTokens = 1536;
const requestCapMicrousd = quote(provider, model, inputLimit, outputTokens, true);
const authority = taskAuthority({ revisionLimit: 1, phaseLimit: 2, requestLimit: 6, tools: [], skills: [],
  primitives: ['agent-solve', 'agent-review', 'agent-synthesize', 'agent-consult', 'artifact-answer'] });
const guide = 'Return an array of commands in proposal. A command task:name:solve declares a worker. Allowed actions are solve, review, synthesize, consult. A command needs:a>b means b waits for a. Use two or three distinct lower-case task names and at least one dependency. Give the graph one terminal task. Use continue=false. Do not solve the benchmark question in the proposal.';

function admittedInitial(proposal, descriptions) {
  return createTaskPlan({ id: 'authored-task-episode', phases: [fromModelActions(proposal, 'draft', { checkpoint: true, requireBriefs: descriptions })] }, authority);
}

function admittedRevision(proposal, current, descriptions) {
  const phase = fromModelActions(proposal, 'additional-review', { requireBriefs: descriptions });
  const roots = phase.tasks.filter(node => node.kind === 'agent' && !phase.dependencies.some(edge => edge.to === node.id));
  return { version: 'TaskPlanPatch/v1', baseSha256: current.baseSha256, checkpoint: current.checkpoint, operations: [
    { op: 'insert-phase', after: current.checkpoint, phase: { ...phase, inputs: roots.map(node =>
      ({ phase: current.checkpoint, task: node.id, projection: 'proposal', required: current.artifact.status === 'completed' })) } },
  ] };
}

if (op === 'run') {
  assert(values.live, 'Paid authoring requires --live');
  const path = need('ledger');
  assert(isAbsolute(path) && relative(root, path).startsWith('../'), 'Use the shared cycle ledger outside the project');
  const calPlan = await read(need('calibration-plan'));
  const calibration = await read(need('calibration'));
  const descriptions = values.descriptions === true;
  const format = descriptions ? `${guide} For every task add brief:name:short concrete task instruction. Keep each brief under 45 characters.` : guide;
  unseal(calPlan);
  const cap = (authority.requestLimit + 2) * requestCapMicrousd;
  const task = coordinationCorpus().tasks.find(row => row.stratum === (descriptions ? 'instruction' : 'judge') && row.split === 'development');
  const trial = seal({ version: 'TaskAuthoringTrial/v1', provider, model, gatewayBackend, outputTokens, task, arm: 'author-and-replan',
    id: digest([calPlan.cycle, task.sha256, 'author-and-replan-v1']), cycle: calPlan.cycle, phase: 'exploration', cap,
    ...(descriptions ? { descriptions } : {}) });
  const plan = seal({ version: 'TaskAuthoringBillingPlan/v1', provider, model, phase: trial.phase, cycle: calPlan.cycle,
    authority, requestCapMicrousd, trials: [trial] });
  const ledger = new Ledger(path);
  try {
    ledger.bind(calPlan.cycle, calPlan.envelope);
    const qualified = verifyCalibration({ ...calPlan, phase: 'exploration', calibration });
    assert.equal(digest(ledger.calls(qualified.planSha256)), qualified.receiptSha256);
    for (const [file, hash] of Object.entries(calPlan.source.files)) assert.equal(createHash('sha256').update(await readFile(join(root, file))).digest('hex'), hash);
    const access = await inspectProvider(provider, model);
    const used = ledger.liability(trial.cycle).reduce((sum, row) => sum + row.amount, 0);
    const disk = await statfs(path);
    assert(access.accessible && access.creditsStatus === 200 && access.balanceMicrousd >= cap + ledger.unsettled(trial.cycle, provider) +
      ledger.unsettled('arch-plan03-2026-12-03', provider) && used + cap <= calPlan.envelope.gateway && disk.bavail * disk.bsize > 32 * 1024 * 1024,
      'Authoring requires verified wallet and storage capacity');
    await mkdir(out, { mode: 0o700 });
    await write('plan.json', plan);
    assert(ledger.claim({ id: trial.id, cycle: trial.cycle, phase: trial.phase, provider, plan: plan.sha256, cap, started: now() }));
    const modelCall = liveRunner(ledger, trial);
    const replies = [];
    async function record(context) {
      const observed = await modelCall(context);
      const reply = { actor: context.node.id, request: context.request.id, observed };
      replies.push(reply);
      ledger.append(trial.id, { seq: replies.length, type: 'model-output', ...reply });
      return observed;
    }
    async function author(actor, question) {
      const node = { id: actor, kind: 'agent', action: 'solve', scopes: ['public'], prompt: 'uniform' };
      const request = { id: `${trial.id}/${actor}/1/1`, facts: { public: { question } }, messages: [], history: [], board: [],
        role: actor, tools: [], skills: [], prompt: 'uniform', remaining: { calls: 1 } };
      return (await record({ node, request, task, signal: AbortSignal.timeout(55000) })).answer.proposal;
    }
    const first = await author('planner', `${format} Propose a short drafting and checking workflow for the task: ${task.state.public.question}`);
    const initial = admittedInitial(first, descriptions);
    let revisionReply = null;
    const execution = await executeTaskPlan(initial, { authority, modelTask: task, runId: trial.id, requestCapMicrousd,
      makeDriver: () => realtimeDriver(record), propose: async checkpoint => {
        revisionReply = await author('replanner', `${format} The first section finished with status ${checkpoint.artifact.status}. An independent check is now required before the result is released. Author a new follow-up section using new names. Start with a worker who can receive the previous artifact, then synthesize.`);
        return admittedRevision(revisionReply, checkpoint, descriptions);
      } });
    const result = seal({ version: 'AuthoringExperiment/v1', planSha256: plan.sha256, first, initial, revisionReply, execution, replies });
    ledger.finish(trial.id, result, now());
    await write('evidence.json', result);
    await write('receipts.jsonl', ledger.calls(plan.sha256).map(row => JSON.stringify(row)).join('\n'));
    console.log(JSON.stringify({ plan: plan.sha256, phases: execution.history.length, revisions: execution.revisions,
      finalCorrect: execution.history.at(-1).evidence.trace.result.grade.success, calls: replies.length }));
  } finally { ledger.close(); }
} else if (op === 'replay') {
  const plan = await read(join(out, 'plan.json'));
  const result = await read(join(out, 'evidence.json'));
  unseal(plan);
  unseal(result);
  assert.equal(result.planSha256, plan.sha256);
  const descriptions = plan.trials[0].descriptions === true;
  assert.equal(result.initial.sha256, admittedInitial(result.first, descriptions).sha256);
  const first = result.execution.history[0];
  if (result.revisionReply) assert.deepEqual(first.patch.candidate, admittedRevision(result.revisionReply,
    { baseSha256: result.initial.sha256, checkpoint: first.section, artifact: first.artifact }, descriptions));
  const replayed = await executeTaskPlan(result.initial, { authority: plan.authority, modelTask: plan.trials[0].task,
    runId: plan.trials[0].id, requestCapMicrousd: plan.requestCapMicrousd, replay: result.execution });
  console.log(JSON.stringify({ replayed: replayed.sha256, revisions: replayed.revisions, phases: replayed.history.length }));
} else throw new Error('Use run --live or replay');
