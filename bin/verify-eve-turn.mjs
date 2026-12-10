import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { eveActorSchema } from '../src/eve-actor.mjs';
import { createCompiledEveClient } from '../src/eve-kernel-runtime.mjs';
import { eveSkillContent } from '../src/eve-skills.mjs';
import tasks from '../fixtures/tasks.json' with { type: 'json' };

// These internal imports are a local verification seam for the pinned framework.
const root = resolve(process.argv[2] ?? join(import.meta.dirname, '..'));
const require = createRequire(join(root, 'package.json'));
const eveVersion = require('eve/package.json').version;
assert.equal(eveVersion, '1.0.2');
const eve = dirname(require.resolve('eve/package.json'));
const load = subpath => import(pathToFileURL(join(eve, 'dist/src', subpath)).href);
const { mockModel } = await load('evals/index.js');

const originalFetch = globalThis.fetch;
let networkRequests = 0;
globalThis.fetch = async () => {
  networkRequests++;
  throw new Error('Offline Eve verification attempted to use the network');
};

try {
  const task = tasks.find(item => item.id === 'task-reconcile');
  const adjustment = task.evidence.find(item => item.id === 'adjustment');
  const actor = {
    schema: eveActorSchema, model: 'google/gemini-2.5-flash', role: 'explore',
    instructions: 'Reconcile the fictional ledger.', input: { taskId: task.id }, evidenceIds: [], skillIds: [],
  };
  const cases = [
    { name: 'without-capabilities', actor, actions: [] },
    { name: 'research-skill-and-evidence', actor: { ...actor, input: { ...actor.input, prompt: task.prompt },
        evidenceIds: [adjustment.id], skillIds: ['reconciliation'] },
      outputSchema: { type: 'object', properties: { remaining: { type: 'integer' } }, required: ['remaining'], additionalProperties: false },
      reply: task.expected,
      actions: [
        { name: 'eve__skill', input: { name: 'reconciliation' }, content: eveSkillContent(actor.role, actor.input, 'reconciliation') },
        { name: 'read_evidence', input: { id: adjustment.id }, content: adjustment.content },
      ] },
    { name: 'hrbench-skill', actor: { ...actor, role: 'hrbench', model: 'anthropic/claude-haiku-4.5', skillIds: ['hrbench-leave-v1'] },
      actions: [{ name: 'eve__skill', input: { name: 'hrbench-leave-v1' }, content: eveSkillContent('hrbench', undefined, 'hrbench-leave-v1') }] },
  ];
  const results = [];
  for (const fixture of cases) {
    const facts = [];
    const toolNames = fixture.actions.map(action => action.name);
    if (fixture.outputSchema) toolNames.push('eve__reply');
    toolNames.sort();
    const reply = fixture.reply ?? 'Fictional research turn completed.';
    const model = mockModel({ modelId: fixture.actor.model, respond({ messages, tools, toolResults }) {
      assert.deepEqual(tools.map(tool => tool.name).sort(), toolNames);
      assert.ok(messages.some(message => message.role === 'system' && message.text.includes(fixture.actor.instructions)));
      for (const [index, result] of toolResults.entries()) {
        const action = fixture.actions[index];
        assert.equal(result.name, action.name);
        assert.equal(result.isError, false);
        assert.ok(JSON.stringify(result.output).includes(action.content));
      }
      const next = fixture.actions[toolResults.length];
      if (next) return { toolCalls: [{ name: next.name, input: next.input }] };
      return fixture.outputSchema ? { toolCalls: [{ name: 'eve__reply', input: reply }] } : reply;
    } });
    const client = createCompiledEveClient({ root, createModel: actor => {
      assert.deepEqual(actor, fixture.actor);
      return model;
    } });
    const signal = AbortSignal.timeout(5000);
    const { session, delivery } = await client.sessions.create({ message: JSON.stringify(fixture.actor), signal, outputSchema: fixture.outputSchema });
    const result = await delivery.result({ signal });
    assert.equal(result.sessionId, session.id);
    assert.equal(result.status, 'completed');
    assert.deepEqual(result.data ?? result.reply, reply);
    for await (const fact of delivery.stream({ signal })) facts.push(fact);
    assert.equal(facts[0].type, 'delivery.consumed');
    assert.equal(facts.at(-1).type, 'delivery.settled');
    assert.equal(facts[0].data.turnId, facts.at(-1).data.turnId);
    const modelRuns = facts.filter(event => event.type === 'model.started');
    const usageOwners = new Set(facts.filter(event => event.type === 'usage.recorded' && event.data.kind === 'model')
      .map(event => event.data.owner.runId));
    assert.deepEqual(modelRuns.map(run => run.data.modelId), Array(fixture.actions.length + 1).fill(fixture.actor.model));
    assert.equal(usageOwners.size, modelRuns.length);
    assert.ok(modelRuns.every(run => usageOwners.has(run.data.runId)));
    const settled = new Set(facts.filter(event => event.type === 'call.settled' && event.data.outcome === 'completed')
      .map(event => event.data.callId));
    const capabilities = facts.filter(event => event.type === 'call.requested' && settled.has(event.data.callId))
      .map(event => event.data.capability);
    assert.deepEqual(capabilities.map(({ kind, name }) => ({ kind, name })), fixture.actions.map(action =>
      action.name === 'eve__skill' ? { kind: 'skill', name: action.input.name } : { kind: 'tool', name: action.name }));
    results.push({ case: fixture.name, model: fixture.actor.model, modelSteps: modelRuns.length,
      usageRecords: usageOwners.size, completedCapabilities: capabilities, ...(fixture.outputSchema ? { structuredReply: result.data } : {}) });
  }
  assert.equal(networkRequests, 0);
  console.log(JSON.stringify({ eveVersion, agent: 'multi-agent-architectures', provider: 'Eve mock model', cases: results, networkRequests }, null, 2));
} finally {
  globalThis.fetch = originalFetch;
}
