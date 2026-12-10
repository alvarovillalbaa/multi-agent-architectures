import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { gradeOutcome, runArchitecture, whiteboardEditSchema } from '../src/architectures.mjs';
import { readEveActor } from '../src/eve-actor.mjs';
import { createCompiledEveClient } from '../src/eve-kernel-runtime.mjs';
import { eveRuntime, eveSessionReservationMicrousd } from '../src/eve-runtime.mjs';
import tasks from '../fixtures/tasks.json' with { type: 'json' };
import finalSchemas from '../fixtures/final-replies-v1.json' with { type: 'json' };

const root = resolve(process.argv[2] ?? join(import.meta.dirname, '..'));
const require = createRequire(join(root, 'package.json'));
const eveVersion = require('eve/package.json').version;
assert.equal(eveVersion, '1.0.2');
assert.ok(!process.env.AI_GATEWAY_API_KEY && !process.env.OPENAI_API_KEY && !process.env.EVE_RESEARCH_TOKEN,
  'Start the verifier without provider credentials');

const model = 'google/gemini-2.5-flash';
const workflow = { version: 1, stages: [['explore', 'review'], ['review']] };
const baseProfile = { roles: 'specialized', capabilities: 'role-specific', expertise: 'role-specific' };

function fixtureActors(task, architecture) {
  const final = { role: 'decide', schema: finalSchemas[task.id], reply: task.expected };
  if (architecture === 'configured-workflow') {
    const explorer = { role: 'explore', text: `Initial ${task.kind} hypothesis.` };
    const reviewer = { role: 'review', text: `Independent ${task.kind} check.` };
    const combined = { role: 'review', text: `Combined ${task.kind} check.` };
    return [
      { role: explorer.role, contributions: [], reply: explorer.text },
      { role: reviewer.role, contributions: [], reply: reviewer.text },
      { role: combined.role, contributions: [explorer, reviewer], reply: combined.text },
      { ...final, contributions: [explorer, reviewer, combined] },
    ];
  }
  const proposed = { proposal: `Initial ${task.kind} proposal.`, verification: 'Pending review.' };
  const revised = { proposal: `Revised ${task.kind} proposal.`, verification: 'Checked against fictional evidence.' };
  return [
    { role: 'explore', contributions: [], schema: whiteboardEditSchema.schema, reply: proposed },
    { role: 'review', contributions: [{ revision: 1, board: proposed }], schema: whiteboardEditSchema.schema, reply: revised },
    { ...final, contributions: [{ revision: 2, board: revised }] },
  ];
}

const originalFetch = globalThis.fetch;
let networkRequests = 0;
globalThis.fetch = async () => {
  networkRequests++;
  throw new Error('Offline Eve verification attempted to use the network');
};

try {
  const evalModule = join(dirname(require.resolve('eve/package.json')), 'dist/src/evals/index.js');
  const { mockModel } = await import(pathToFileURL(evalModule).href);
  const cases = [];
  for (const architecture of ['configured-workflow', 'editable-whiteboard']) {
    for (const task of tasks) {
      const expected = fixtureActors(task, architecture);
      const admissions = new Map();
      const parallelRoles = new Set();
      const parallelReady = Promise.withResolvers();
      const client = createCompiledEveClient({ root, createModel(actor, sessionId, outputSchema) {
        assert.equal(actor.model, model);
        assert.equal(actor.input.taskId, task.id);
        assert.equal(actor.input.prompt, task.prompt);
        assert.ok(actor.instructions.includes(task.specialists[actor.role]));
        const stage = expected.find(item => item.role === actor.role && isDeepStrictEqual(item.contributions, actor.input.contributions));
        assert.ok(stage, 'Actor received an unexpected handoff');
        assert.ok(!admissions.has(stage), 'Actor stage was admitted twice');
        assert.deepEqual(outputSchema, stage.schema);

        const skills = task.skills.filter(item => item.roles.includes(actor.role));
        const evidence = task.evidence.filter(item => item.roles.includes(actor.role));
        assert.deepEqual(actor.skillIds, skills.map(item => item.id));
        assert.deepEqual(actor.evidenceIds, evidence.map(item => item.id));
        const tools = [...(skills.length ? ['eve__skill'] : []), ...(evidence.length ? ['read_evidence'] : []),
          ...(stage.schema ? ['eve__reply'] : [])].sort();
        const requests = [
          ...skills.map(item => ({ name: 'eve__skill', input: { name: item.id }, content: item.text })),
          ...evidence.map(item => ({ name: 'read_evidence', input: { id: item.id }, content: item.content })),
        ];
        const expectedCapabilities = [
          ...skills.map(item => ({ kind: 'skill', name: item.id })),
          ...evidence.map(item => ({ kind: 'tool', name: 'read_evidence', evidenceId: item.id })),
        ];
        admissions.set(stage, { sessionId, expectedCapabilities, modelSteps: requests.length + 1 });

        return mockModel({ modelId: model, async respond({ messages, userMessages, tools: exposed, toolResults }) {
          const received = readEveActor(userMessages.map(content => ({ role: 'user', content })));
          assert.deepEqual(received, actor);
          assert.ok(messages.some(message => message.role === 'system' && message.text.includes(actor.instructions)));
          assert.deepEqual(exposed.map(item => item.name).sort(), tools);
          if (architecture === 'configured-workflow' && !stage.contributions.length && !toolResults.length) {
            parallelRoles.add(actor.role);
            if (parallelRoles.size === 2) parallelReady.resolve();
            const deadline = AbortSignal.timeout(5000);
            await Promise.race([parallelReady.promise, new Promise((_, reject) => {
              deadline.addEventListener('abort', () => reject(deadline.reason), { once: true });
            })]);
          }
          for (const [index, result] of toolResults.entries()) {
            assert.equal(result.name, requests[index].name);
            assert.equal(result.isError, false);
            assert.ok(JSON.stringify(result.output).includes(requests[index].content));
          }
          const next = requests[toolResults.length];
          if (next) return { toolCalls: [{ name: next.name, input: next.input }] };
          return stage.schema ? { toolCalls: [{ name: 'eve__reply', input: stage.reply }] } : stage.reply;
        } });
      } });

      const journal = [];
      const budgetMicrousd = expected.length * eveSessionReservationMicrousd;
      const runtime = eveRuntime({ model, budgetMicrousd, client, append: async event => { journal.push(event); } });
      const finalOutputSchema = { type: 'json_schema', name: 'architecture_decision', strict: true, schema: finalSchemas[task.id] };
      const result = await runArchitecture(task, { ...baseProfile, architecture }, runtime, { workflow, finalOutputSchema });
      assert.equal(gradeOutcome(task, result).passed, true);
      assert.equal(admissions.size, expected.length);
      assert.equal(runtime.liabilityMicrousd, budgetMicrousd);
      assert.equal(parallelRoles.size, architecture === 'configured-workflow' ? 2 : 0);
      const completed = journal.filter(event => event.type === 'eve-completed');
      assert.equal(completed.length, expected.length);
      const actors = expected.map(stage => {
        const entry = admissions.get(stage);
        const receipt = completed.find(event => event.sessionId === entry.sessionId);
        assert.equal(receipt.completedModelRuns.length, entry.modelSteps);
        assert.equal(receipt.usage.length, entry.modelSteps);
        assert.deepEqual(receipt.completedCapabilities.filter(item => item.kind !== 'control'), entry.expectedCapabilities);
        return { role: stage.role, receivedContributions: stage.contributions.length,
          modelSteps: entry.modelSteps, usageRecords: receipt.usage.length, capabilities: entry.expectedCapabilities };
      });
      cases.push({ architecture, taskId: task.id, actors, finalReply: JSON.parse(result.output), parallelRoleCount: parallelRoles.size });
    }
  }
  assert.equal(networkRequests, 0);
  console.log(JSON.stringify({ eveVersion, model, provider: 'Eve mock model', workflow, cases, networkRequests }, null, 2));
} finally {
  globalThis.fetch = originalFetch;
}
