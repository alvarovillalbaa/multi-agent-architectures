import assert from 'node:assert/strict';
import { test } from 'node:test';
import { coordinationCorpus } from '../src/coordination-live-corpus.mjs';
import { fixtureDriver } from '../src/graph-fixtures.mjs';
import { fromModelActions } from '../src/task-plan-design.mjs';
import { createTaskPlan, executeTaskPlan, reviseTaskPlan, taskAuthority } from '../src/task-plan.mjs';

const modelTask = coordinationCorpus().tasks.find(row => row.stratum === 'judge');
const authority = taskAuthority({ requestLimit: 2, revisionLimit: 1, tools: [], skills: [] });
const begin = fromModelActions(['task:one:solve'], 'draft', { checkpoint: true, publicOnly: true });
const follow = fromModelActions(['task:second:review'], 'review');
const plan = createTaskPlan({ id: 'contract', phases: [begin] }, authority);
const edits = operations => ({ version: 'TaskPlanPatch/v1', baseSha256: plan.sha256, checkpoint: 'draft', operations });
const atCheckpoint = { completed: ['draft'], revisions: 0 };

test('checkpoint edits preserve completed artifacts and run previously absent tasks', async () => {
  const patch = edits([{ op: 'insert-phase', after: 'draft', phase: { ...follow,
    inputs: [{ phase: 'draft', task: 'second', projection: 'proposal' }] } }]);
  const execution = await executeTaskPlan(plan, { authority, modelTask, makeDriver: () => fixtureDriver('perfect'),
    propose: ({ artifact }) => { artifact.proposal.proposal.length = 0; return patch; } });
  assert.equal(execution.revisions, 1);
  assert(execution.history[0].artifact.proposal.proposal.length > 0);
  assert.deepEqual(execution.history[1].evidence.trial.bindings[0].value, execution.history[0].artifact.proposal);
  assert.equal((await executeTaskPlan(plan, { authority, modelTask, replay: execution })).sha256, execution.sha256);
});

test('task-plan edits cannot rewrite finished work, exceed budget or widen tool authority', () => {
  assert.throws(() => reviseTaskPlan(plan, edits([{ op: 'replace-phase', phase: begin }]), atCheckpoint, authority), /immutable/);
  const many = fromModelActions(['task:a:solve', 'task:b:review', 'needs:a>b'], 'review');
  assert.throws(() => reviseTaskPlan(plan, edits([{ op: 'insert-phase', after: 'draft', phase: many }]), atCheckpoint, authority), /ceiling exceeded/);
  const tools = { ...follow, tasks: follow.tasks.map(task => task.id === 'second' ? { ...task, tools: ['facts'] } : task) };
  assert.throws(() => reviseTaskPlan(plan, edits([{ op: 'insert-phase', after: 'draft', phase: tools }]), atCheckpoint, authority), /outside authority/);
});

test('scope restrictions prevent cross-phase disclosure and new operators require explicit registration', () => {
  const internal = fromModelActions(['task:agent:solve'], 'private');
  const publicRecipient = fromModelActions(['task:agent:review'], 'summary', { publicOnly: true });
  assert.throws(() => createTaskPlan({ id: 'private-test', phases: [internal, { ...publicRecipient,
    inputs: [{ phase: 'private', task: 'agent', projection: 'proposal' }] }] }, authority), /Artifact scope exceeds/);
  assert.throws(() => createTaskPlan({ id: 'unknown-operator', phases: [{ id: 'job', kind: 'operation', operator: 'unknown',
    version: 'v1', outputScopes: ['public'], input: null }] }, authority), /Unregistered operator/);
});

test('model-authored task briefs bind to their own actor and the episode replays', async () => {
  const section = fromModelActions(['task:a:solve', 'task:b:review', 'needs:a>b', 'brief:a:Draft the candidate', 'brief:b:Check the draft'],
    'author', { requireBriefs: true });
  const plan = createTaskPlan({ id: 'authored-briefs', phases: [section] }, authority);
  const received = [];
  const execution = await executeTaskPlan(plan, { authority, modelTask, makeDriver() {
    const driver = fixtureDriver('perfect');
    return { ...driver, start(context) {
      if (context.billable) received.push([context.node.id, context.request.facts.public.delegatedTask]);
      return driver.start(context);
    } };
  } });
  assert.deepEqual(received, [['a', 'Draft the candidate'], ['b', 'Check the draft']]);
  assert.equal((await executeTaskPlan(plan, { authority, modelTask, replay: execution })).sha256, execution.sha256);
});
