import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { isDeepStrictEqual } from 'node:util';
import { gradeOutcome, patterns, runArchitecture, whiteboardEditSchema } from '../src/architectures.mjs';
import { createCompiledEveClient } from '../src/eve-kernel-runtime.mjs';
import { eveRuntime, eveSessionReservationMicrousd } from '../src/eve-runtime.mjs';
import { openaiRuntime } from '../src/openai-runtime.mjs';
import { taskCohorts } from '../src/research-tasks.mjs';

const root = resolve(import.meta.dirname, '..');
const require = createRequire(import.meta.url);
const cohort = process.env.ARCHITECTURE_FIXTURE_COHORT ?? 'starter-v1';
const { tasks, finalReplies: finalSchemas } = taskCohorts[cohort];
const workflow = { version: 1, stages: [['explore', 'review'], ['review']] };
const architectures = ['configured-workflow', 'editable-whiteboard', 'model-selected'];
const routeMenu = ['configured-workflow', 'editable-whiteboard', 'single'];
const routingSchema = choices => ({ type: 'object', properties: { architecture: { type: 'string', enum: choices } },
  required: ['architecture'], additionalProperties: false });
const preferred = { openai: 'gpt-6.2-sol', eve: 'google/gemini-4-hydrogen' };

function fixtureActors(task, architecture, routeChoices) {
  const final = { role: 'decide', schema: finalSchemas[task.id], reply: task.expected };
  if (architecture === 'editable-whiteboard') {
    const initial = { proposal: 'First proposal.', verification: 'Requires a review.' };
    const revised = { proposal: 'Revised from the evidence.', verification: 'Verified against the record.' };
    return [
      { role: 'explore', contributions: [], schema: whiteboardEditSchema.schema, reply: initial },
      { role: 'review', contributions: [{ revision: 1, board: initial }], schema: whiteboardEditSchema.schema, reply: revised },
      { ...final, contributions: [{ revision: 2, board: revised }] },
    ];
  }
  const explore = { role: 'explore', text: 'Independent exploration.' };
  const review = { role: 'review', text: 'Independent review.' };
  if (architecture === 'configured-workflow') {
    const combined = { role: 'review', text: 'Review after both contributions.' };
    return [
      { role: 'explore', contributions: [], reply: explore.text },
      { role: 'review', contributions: [], reply: review.text },
      { role: 'review', contributions: [explore, review], reply: combined.text },
      { ...final, contributions: [explore, review, combined] },
    ];
  }
  const selected = routeChoices ? { task: 'configured-workflow', goal: 'editable-whiteboard', judge: 'single' }[task.kind]
    : { task: 'single', goal: 'parallel-council', judge: 'sequential-council' }[task.kind];
  const router = { role: 'router', contributions: [], schema: routingSchema(routeChoices ?? patterns), reply: { architecture: selected } };
  if (selected === 'single') return [router, { ...final, contributions: [] }];
  if (routeChoices) return [router, ...fixtureActors(task, selected)];
  return [
    router,
    { role: 'explore', contributions: [], reply: explore.text },
    { role: 'review', contributions: selected === 'parallel-council' ? [] : [explore], reply: review.text },
    { ...final, contributions: [explore, review] },
  ];
}

function findStage(stages, task, input, instructions) {
  assert.equal(input.taskId, task.id);
  assert.equal(input.kind, task.kind);
  assert.equal(input.prompt, task.prompt);
  const stage = stages.find(item => isDeepStrictEqual(item.contributions, input.contributions) &&
    instructions.includes(item.role === 'router' ? 'Select one architecture' : task.specialists[item.role]));
  assert.ok(stage, 'Actor received an unexpected role or handoff');
  return stage;
}

function openaiFixture(model, task, stages, journal) {
  let sequence = 0;
  return openaiRuntime({ model, budgetMicrousd: 2_000_000, append: entry => journal.push(entry), async transport(url, init) {
    assert.equal(String(url), 'https://api.openai.com/v1/responses');
    const request = JSON.parse(init.body);
    assert.equal(request.model, model);
    assert.equal(request.store, false);
    const stage = findStage(stages, task, JSON.parse(request.input[0].content), request.instructions);
    const skills = task.skills.filter(item => item.roles.includes(stage.role));
    const evidence = task.evidence.filter(item => item.roles.includes(stage.role));
    for (const item of task.skills) assert.equal(request.instructions.includes(item.text), skills.includes(item));
    assert.deepEqual(request.tools.map(tool => tool.name), evidence.map(item => 'read_' + item.id));
    const format = request.text?.format;
    if (stage.role === 'router') assert.deepEqual(format.schema.properties.architecture.enum, stage.schema.properties.architecture.enum);
    else if (stage.schema) assert.deepEqual(format.schema, stage.schema);
    else assert.notEqual(format?.type, 'json_schema');
    const toolResults = request.input.filter(item => item.type === 'function_call_output');
    toolResults.forEach((item, index) => {
      const { id, content } = evidence[index];
      assert.deepEqual(JSON.parse(item.output), { id, content });
    });
    const id = ++sequence;
    const next = evidence[toolResults.length];
    const text = typeof stage.reply === 'string' ? stage.reply : JSON.stringify(stage.reply);
    const output = next ? [{ type: 'function_call', id: 'fc_' + id, call_id: 'call_' + id,
      name: 'read_' + next.id, arguments: '{}', status: 'completed' }] :
      [{ id: 'msg_' + id, type: 'message', role: 'assistant', status: 'completed',
        content: [{ type: 'output_text', text, annotations: [] }] }];
    return Response.json({ id: 'resp_' + id, model, object: 'response', created_at: 0, status: 'completed', output,
      usage: { input_tokens: 9, output_tokens: 7, total_tokens: 16,
        input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } } });
  } });
}

async function eveFixture(model, task, stages, journal) {
  const eveRoot = dirname(require.resolve('eve/package.json'));
  const { mockModel } = await import(pathToFileURL(join(eveRoot, 'dist/src/evals/index.js')).href);
  const client = createCompiledEveClient({ root, createModel(actor, _, schema) {
    const stage = findStage(stages, task, actor.input, actor.instructions);
    assert.equal(actor.model, model);
    assert.deepEqual(schema, stage.schema);
    const skills = task.skills.filter(item => item.roles.includes(stage.role));
    const evidence = task.evidence.filter(item => item.roles.includes(stage.role));
    assert.deepEqual(actor.skillIds, skills.map(item => item.id));
    assert.deepEqual(actor.evidenceIds, evidence.map(item => item.id));
    const expected = [...skills.map(item => ({ name: 'eve__skill', input: { name: item.id }, text: item.text })),
      ...evidence.map(item => ({ name: 'read_evidence', input: { id: item.id }, text: item.content }))];
    return mockModel({ modelId: model, async respond({ toolResults }) {
      toolResults.forEach((result, index) => {
        assert.equal(result.name, expected[index].name);
        assert.equal(result.isError, false);
        assert.ok(JSON.stringify(result.output).includes(expected[index].text));
      });
      const next = expected[toolResults.length];
      if (next) return { toolCalls: [{ name: next.name, input: next.input }] };
      return stage.schema ? { toolCalls: [{ name: 'eve__reply', input: stage.reply }] } : stage.reply;
    } });
  } });
  return eveRuntime({ model, client, budgetMicrousd: stages.length * eveSessionReservationMicrousd,
    append: entry => journal.push(entry) });
}

test('new CLI campaigns use the current model defaults and reject excluded families', () => {
  const preview = (...args) => JSON.parse(execFileSync(process.execPath, ['bin/run.mjs', ...args], { cwd: root, encoding: 'utf8' }));
  assert.equal(preview().model, preferred.openai);
  assert.equal(preview('--runtime', 'eve').model, preferred.eve);
  assert.equal(preview('--model', 'gpt-6-luna').model, 'gpt-6-luna');
  for (const [runtime, model] of [['openai', 'gpt-6.2-astra'], ['openai', 'gpt-4.1-mini-2025-04-14'],
    ['eve', 'anthropic/claude-fable-5.2']]) {
    const run = spawnSync(process.execPath, ['bin/run.mjs', '--runtime', runtime, '--model', model], { cwd: root, encoding: 'utf8' });
    assert.equal(run.status, 1);
    assert.match(run.stderr, /current campaign excludes/);
  }
});

test('Sol, Luna, and Gemini 4 Hydrogen exercise the same fixed and routed workflows offline', async t => {
  const key = process.env.OPENAI_API_KEY;
  const fetch = globalThis.fetch;
  process.env.OPENAI_API_KEY = 'sk-local-fixture';
  globalThis.fetch = async () => { throw new Error('Unexpected network request during offline workflow verification'); };
  t.after(() => {
    globalThis.fetch = fetch;
    if (key === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = key;
  });
  const variants = [...architectures.map(architecture => ({ architecture })), { architecture: 'model-selected', routeChoices: routeMenu }];
  for (const [model, runtimeFor] of [[preferred.openai, openaiFixture], ['gpt-6-luna', openaiFixture], [preferred.eve, eveFixture]]) {
    const counts = { cases: 0, actors: 0, routingDecisions: 0, menuDecisions: 0, toolCalls: 0, usageRecords: 0 };
    for (const { architecture, routeChoices } of variants) {
      for (const task of tasks) {
        const stages = fixtureActors(task, architecture, routeChoices);
        const journal = [];
        const runtime = await runtimeFor(model, task, stages, journal);
        const finalOutputSchema = { type: 'json_schema', name: 'architecture_decision', strict: true, schema: finalSchemas[task.id] };
        const result = await runArchitecture(task, { architecture, roles: 'specialized', capabilities: 'role-specific', expertise: 'role-specific' },
          runtime, { workflow, routeChoices, finalOutputSchema });
        assert.deepEqual(JSON.parse(result.output), task.expected);
        assert.equal(gradeOutcome(task, result).passed, true);
        assert.equal(result.runtime.model, model);
        const completed = result.trace.filter(item => item.state === 'completed');
        assert.equal(completed.length, stages.length);
        const usageType = model === preferred.eve ? 'eve-model-usage' : 'provider-usage';
        const receipts = journal.filter(item => item.type === usageType);
        for (const actor of completed) {
          const linked = receipts.filter(item => item.actorTrace.actorOrdinal === actor.actorOrdinal);
          assert.equal(linked.length, actor.usage.length);
          for (const item of linked) {
            assert.deepEqual(item.actorTrace, { runId: result.runId, taskId: task.id, role: actor.role,
              actorOrdinal: actor.actorOrdinal, ...(actor.stage === undefined ? {} : { stage: actor.stage }) });
          }
        }
        if (architecture === 'model-selected') {
          assert.equal(result.architecture, stages[0].reply.architecture);
          assert.equal(result.trace.filter(item => item.state === 'routed').length, 1);
          assert.deepEqual(result.trace[0].outputEnum, routeChoices);
          counts.routingDecisions++;
          counts.menuDecisions += Number(Boolean(routeChoices));
        }
        const tools = model === preferred.eve
          ? journal.flatMap(item => item.completedCapabilities ?? []).filter(item => item.kind === 'tool')
          : result.trace.filter(item => item.state === 'tool');
        assert.equal(tools.length, stages.reduce((sum, stage) => sum + task.evidence.filter(item => item.roles.includes(stage.role)).length, 0));
        assert.ok(completed.every(item => item.usage.length > 0));
        counts.cases++;
        counts.actors += stages.length;
        counts.toolCalls += tools.length;
        counts.usageRecords += completed.reduce((sum, item) => sum + item.usage.length, 0);
      }
    }
    t.diagnostic(JSON.stringify({ model, ...counts }));
  }
});
