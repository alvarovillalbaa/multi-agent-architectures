import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { agreeByzantine, fixtureMembers } from '../src/byzantine-agreement.mjs';
import { solveDpop, exhaustiveOptimum, scoreAssignment } from '../src/distributed-optimization.mjs';
import { DurableWorkflow, signWorkflowCommand } from '../src/durable-coordination.mjs';
import { bridgeResult, bridgeTasks, catalogBridgeTasks } from '../src/protocol-live-tasks.mjs';

test('DPOP respects asymmetric domain tables and negative disconnected utilities', () => {
  const instance = { agents: [{ id: 'a', utility: [-10, -5] }, { id: 'b', utility: [5, 6, 8] }, { id: 'c', utility: [-7] }], constraints: [
    { a: 'b', b: 'a', utility: [[null, -2], [4, null], [-1, 0]] },
  ] };
  const exact = solveDpop(instance);
  assert.equal(exact.result.status, 'optimal');
  assert.equal(exact.result.utility, exhaustiveOptimum(instance).utility);
  assert.equal(scoreAssignment(instance, exact.result.assignment), -4);
  assert.deepEqual(solveDpop(instance, { dropUtilityFrom: 'b' }).result, { status: 'incomplete', utility: null, assignment: null });
});

test('authenticated agreement excludes equivocation without discarding honest proposers', () => {
  const members = fixtureMembers(['a', 'b', 'c', 'd'], 'agreement-contract-v1');
  const options = { members, proposals: { a: 'hold', b: 'release', c: 'release' }, faultBound: 1, epoch: 'fixture', faults: ['d'], adversary: 'equivocate' };
  const trace = agreeByzantine(options);
  assert(trace.consistent);
  for (const decision of trace.decisions) {
    assert.equal(decision.value, 'release');
    assert.deepEqual(decision.delivered, [
      { origin: 'a', value: 'hold' }, { origin: 'b', value: 'release' }, { origin: 'c', value: 'release' }, { origin: 'd', value: null },
    ]);
  }
  assert.throws(() => agreeByzantine({ ...options, faults: ['c', 'd'] }), /Invalid authenticated synchronous/);
});

test('two users with the same approving role cannot substitute for the second role', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'workflow-role-test-'));
  const actors = ['requester', 'risk-a', 'risk-b', 'operations'];
  const members = fixtureMembers(actors, 'role-contract-v1');
  const store = new DurableWorkflow(join(directory, 'scope.sqlite'), { clock: () => 1 });
  try {
    const workflow = 'assignment';
    const participants = actors.map(actor => ({ actor, role: actor.startsWith('risk-') ? 'risk' : actor,
      publicKey: members.get(actor).publicKey.export({ format: 'der', type: 'spki' }).toString('base64url') }));
    store.create({ workflow, deadline: 100, effect: 'allocate-fixture', participants });
    const apply = (actor, base, action) => store.apply(signWorkflowCommand({ workflow, actor, nonce: `${actor}-nonce`, base, action }, members.get(actor).privateKey));
    apply('requester', 0, 'submit');
    apply('risk-a', 1, 'approve');
    assert.throws(() => apply('risk-b', 2, 'approve'), /role has already decided/);
    assert.equal(store.claimEffect(workflow, 'worker', 5), null);
    apply('operations', 2, 'approve');
    const lease = store.claimEffect(workflow, 'worker', 5);
    assert.throws(() => store.acknowledgeEffect(lease), /undelivered/);
    assert.equal(store.deliverEffect(lease).replayed, false);
    assert.equal(store.effects(workflow).delivered.length, 1);
  } finally { store.close(); await rm(directory, { recursive: true, force: true }); }
});

test('unmeasured workflow reviewers cannot get credit for correctly blocking an effect', async () => {
  const task = bridgeTasks().find(row => row.family === 'workflow' && row.expected === false);
  assert.deepEqual(await bridgeResult(task, 'protocol', [{ actor: 'risk', proposal: ['reject'] }]),
    { status: 'invalid-model-output', correct: false });
  assert.equal((await bridgeResult(task, 'protocol', [{ actor: 'risk', proposal: ['reject'] },
    { actor: 'operations', proposal: ['approve'] }])).correct, true);
});

test('every catalog protocol is scored from its executed state under both model-selected branches', async () => {
  const tasks = catalogBridgeTasks();
  assert.equal(tasks.length, 42);
  assert.equal(new Set(tasks.map(task => task.pattern)).size, 21);
  for (const task of tasks) {
    const nominal = await bridgeResult(task, 'protocol', [{ actor: 'solver', proposal: ['nominal'] }]);
    const perturbed = await bridgeResult(task, 'protocol', [{ actor: 'solver', proposal: ['fault-present'] }]);
    assert.equal(Number(nominal.correct) + Number(perturbed.correct), 1);
    assert.notEqual(nominal.trace.sha256, perturbed.trace.sha256);
    assert.equal((await bridgeResult(task, 'direct', [{ actor: 'solver', proposal: [task.expected] }])).correct, true);
  }
});
