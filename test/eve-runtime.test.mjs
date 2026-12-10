import assert from 'node:assert/strict';
import test from 'node:test';
import agent from '../agent/agent.ts';
import instructions from '../agent/instructions/actor.ts';
import skills from '../agent/skills/allocated.ts';
import evidence from '../agent/tools/read_evidence.ts';
import { eveActorSchema, readEveActor } from '../src/eve-actor.mjs';
import { eveRuntime, eveSessionReservationMicrousd } from '../src/eve-runtime.mjs';
import { eveSkillContent } from '../src/eve-skills.mjs';

const model = 'google/gemini-2.5-flash';
const actor = { role: 'explore', instructions: 'Reconcile the ledger.', input: { taskId: 'task-reconcile' },
  skills: [{ id: 'reconciliation', text: eveSkillContent('explore', { taskId: 'task-reconcile' }, 'reconciliation') }],
  tools: [{ name: 'read_adjustment' }] };

test('framework announcements do not replace the first research actor envelope', () => {
  const envelope = { schema: eveActorSchema, model, role: actor.role, input: actor.input,
    instructions: actor.instructions, evidenceIds: [], skillIds: [] };
  const user = value => ({ role: 'user', content: JSON.stringify(value) });
  const announcements = [{ role: 'user', content: 'Current task status from the framework.' }, user({ completed: [] })];
  const other = user({ ...envelope, model: 'openai/gpt-5-mini', evidenceIds: ['adjustment'] });
  assert.deepEqual(readEveActor([...announcements, user(envelope), other]), envelope);
  assert.throws(() => readEveActor([...announcements, user({ ...envelope, model: 'other' }), other]), /Invalid research actor request/);
  assert.throws(() => readEveActor([user({ ...envelope, model: [model] })]), /Invalid research actor request/);
  assert.throws(() => readEveActor(announcements), /Expected a research actor request/);
});

test('Eve definitions expose only the procedure and evidence allocated to the session', async () => {
  // The pinned Eve 1.0.2 runtime unwraps defineDynamic with this symbol.
  const resolve = (definition, request) => definition[Symbol.for('eve.dynamic')]({ messages: async () => [
    { role: 'user', content: [{ type: 'text', text: JSON.stringify({ schema: eveActorSchema, role: actor.role,
      model, input: actor.input, instructions: actor.instructions, skillIds: [], evidenceIds: [], ...request }) }] },
  ] });
  const otherModel = 'openai/gpt-5-mini';
  assert.equal((await resolve(agent.model, { model: otherModel })).model, otherModel);
  await assert.rejects(resolve(agent.model, { model: 'unregistered/research-model' }), /Invalid research actor request/);
  assert.equal((await resolve(instructions, {})).content, actor.instructions);
  assert.equal(await resolve(skills, {}), null);
  assert.equal(await resolve(evidence, {}), null);
  const procedure = await resolve(skills, { skillIds: ['reconciliation'] });
  assert.deepEqual(Object.keys(procedure), ['reconciliation']);
  assert.equal(procedure.reconciliation.content, actor.skills[0].text);
  await assert.rejects(resolve(skills, { skillIds: ['evidence_grounding'] }), /Unknown allocated skill/);
  const tool = await resolve(evidence, { evidenceIds: ['adjustment', 'rubric'] });
  assert.equal((await tool.execute({ id: 'adjustment' })).found, true);
  assert.deepEqual(await tool.execute({ id: 'rubric' }), { found: false });
});

test('Eve sessions allocate native skills and require matching model evidence before scoring', async t => {
  const previous = process.env.EVE_RESEARCH_URL;
  process.env.EVE_RESEARCH_URL = 'http://127.0.0.1:2000';
  t.after(() => {
    if (previous === undefined) delete process.env.EVE_RESEARCH_URL;
    else process.env.EVE_RESEARCH_URL = previous;
  });
  const usage = { inputTokens: 100, outputTokens: 30, cacheReadTokens: 0, cacheWriteTokens: 0 };
  const finalUsage = { ...usage, inputTokens: 130, outputTokens: 20 };
  let selectedModel = model;
  let finalUsageOwner = 'run_1';
  let evidenceId = 'adjustment';
  let creates = 0;
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const path = new URL(url).pathname;
    if (path === '/eve/v1/session') {
      creates++;
      const payload = JSON.parse(options.body);
      const envelope = readEveActor([{ role: 'user', content: payload.message }]);
      assert.equal(envelope.model, model);
      assert.equal(envelope.instructions, actor.instructions);
      assert.deepEqual(envelope.evidenceIds, ['adjustment']);
      assert.deepEqual(envelope.skillIds, ['reconciliation']);
      assert.equal(payload.message.includes(actor.skills[0].text), false);
      return Response.json({ ok: true, status: 'accepted', sessionId: 'session_0', deliveryId: 'delivery_0' }, { status: 202 });
    }
    assert.equal(path, '/eve/v1/session/session_0/stream');
    const facts = [
      { type: 'delivery.admitted', data: { deliveryId: 'delivery_0' } },
      { type: 'turn.started', data: { turnId: 'turn_0', cause: { deliveryId: 'delivery_0' }, follows: null } },
      { type: 'delivery.consumed', data: { deliveryId: 'delivery_0', turnId: 'turn_0', parts: [] } },
      { type: 'model.requested', data: { runId: 'other_run', owner: { turnId: 'other_turn' } } },
      { type: 'model.started', data: { modelId: 'anthropic/claude-haiku-4.5', runId: 'other_run', attempt: 0 } },
      { type: 'usage.recorded', data: { owner: { runId: 'other_run' }, kind: 'model', usage: { ...usage, inputTokens: 900 } } },
      { type: 'model.requested', data: { runId: 'run_0', owner: { turnId: 'turn_0' } } },
      { type: 'model.started', data: { modelId: model, runId: 'run_0', attempt: 0 } },
      { type: 'usage.recorded', data: { owner: { runId: 'run_0' }, kind: 'model', usage } },
      { type: 'model.settled', data: { runId: 'run_0', outcome: 'completed', finishReason: 'tool-calls' } },
      { type: 'call.requested', data: { callId: 'call_0', owner: { runId: 'run_0' }, capability: { kind: 'skill', name: 'reconciliation' } } },
      { type: 'call.settled', data: { callId: 'call_0', outcome: 'completed' } },
      { type: 'call.requested', data: { callId: 'call_1', owner: { runId: 'run_0' }, capability: { kind: 'tool', name: 'read_evidence' }, input: { id: evidenceId } } },
      { type: 'call.settled', data: { callId: 'call_1', outcome: 'completed' } },
      { type: 'model.requested', data: { runId: 'run_1', owner: { turnId: 'turn_0' } } },
      { type: 'model.started', data: { modelId: selectedModel, runId: 'run_1', attempt: 0 } },
      { type: 'content.completed', data: { partId: 'part_0', kind: 'text', phase: 'reply', value: '{"remaining":75}' } },
      { type: 'model.settled', data: { runId: 'run_1', outcome: 'completed', finishReason: 'stop' } },
      { type: 'usage.recorded', data: { owner: { runId: finalUsageOwner }, kind: 'model', usage: finalUsage } },
      { type: 'turn.settled', data: { turnId: 'turn_0', outcome: 'completed', reply: ['part_0'] } },
      { type: 'delivery.settled', data: { deliveryId: 'delivery_0', outcome: 'handled', turnId: 'turn_0' } },
    ];
    return new Response(`${JSON.stringify({ at: '2026-11-17T00:00:00.000Z', facts })}\n`, { headers: { 'x-eve-stream-version': '27' } });
  });
  const journal = [];
  const runtime = eveRuntime({ model, budgetMicrousd: 4 * eveSessionReservationMicrousd, append: entry => journal.push(entry) });
  const call = value => runtime.call({ ...value, signal: AbortSignal.timeout(1000) });
  await assert.rejects(call({ ...actor, skills: [{ ...actor.skills[0], text: 'Changed procedure' }] }), /skill content mismatch/);
  assert.equal(creates, 0);
  assert.deepEqual(await call(actor), { text: '{"remaining":75}', requestId: 'session_0', usage: [usage, finalUsage] });
  assert.equal(journal.at(-1).turnId, 'turn_0');
  assert.equal(journal.at(-1).deliveryId, 'delivery_0');
  assert.deepEqual(journal.at(-1).completedModelRuns, ['run_0', 'run_1']);
  assert.deepEqual(journal.at(-1).completedCapabilities, [
    { name: 'reconciliation', kind: 'skill' }, { name: 'read_evidence', kind: 'tool', evidenceId: 'adjustment' },
  ]);
  finalUsageOwner = 'other_run';
  await assert.rejects(call(actor), /evidence does not match/);
  assert.equal(journal.at(-1).type, 'eve-unverified-model');
  finalUsageOwner = 'run_1';
  evidenceId = 'rubric';
  await assert.rejects(call(actor), /outside the actor allocation/);
  assert.equal(journal.at(-1).type, 'eve-unverified-capability');
  evidenceId = 'adjustment';
  selectedModel = 'openai/gpt-5-mini';
  await assert.rejects(call(actor), /evidence does not match/);
  assert.equal(journal.at(-1).type, 'eve-unverified-model');
  await assert.rejects(call(actor), /exceed the campaign budget/);
  assert.equal(creates, 4);
});

test('Eve journals a model step before a stream failure ends the actor', async () => {
  const journal = [];
  const actorTrace = { runId: 'case_0', taskId: 'task-reconcile', role: actor.role, actorOrdinal: 1 };
  const usage = { inputTokens: 9, outputTokens: 7 };
  const delivery = {
    deliveryId: 'delivery_0',
    result: ({ signal }) => new Promise((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    }),
    async *stream() {
      yield { type: 'delivery.consumed', data: { deliveryId: 'delivery_0', turnId: 'turn_0' } };
      yield { type: 'model.requested', data: { runId: 'model_0', owner: { turnId: 'turn_0' } } };
      yield { type: 'model.started', data: { runId: 'model_0', modelId: model } };
      yield { type: 'usage.recorded', data: { kind: 'model', owner: { runId: 'model_0' }, usage } };
      throw new Error('Fixture stream broke');
    },
  };
  const client = { sessions: { create: async () => ({ delivery, session: { id: 'session_0' } }) } };
  const runtime = eveRuntime({ model, client, budgetMicrousd: eveSessionReservationMicrousd, append: entry => journal.push(entry) });
  await assert.rejects(runtime.call({ ...actor, actorTrace, signal: AbortSignal.timeout(1000) }), /Fixture stream broke/);
  assert.deepEqual(journal.map(item => item.type), ['eve-reservation', 'eve-model-usage']);
  assert.deepEqual(journal[1], { type: 'eve-model-usage', sessionId: 'session_0', modelRunId: 'model_0', turnId: 'turn_0',
    modelId: model, ...usage, actorTrace });
});
