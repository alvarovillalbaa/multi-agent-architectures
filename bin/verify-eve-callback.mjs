import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readEveActor } from '../src/eve-actor.mjs';
import { eveRuntime } from '../src/eve-runtime.mjs';
import { eveSkillContent } from '../src/eve-skills.mjs';
import tasks from '../fixtures/tasks.json' with { type: 'json' };

const [buildRoot, turnLabRoute] = process.argv.slice(2);
assert.ok(buildRoot, 'Use a disposable Eve build directory, with an optional Turn Lab route path');
assert.ok(!process.env.OPENAI_API_KEY && !process.env.AI_GATEWAY_API_KEY && !process.env.EVE_RESEARCH_TOKEN,
  'Start the verifier with an empty environment');
const root = resolve(buildRoot);
const routeUrl = turnLabRoute && pathToFileURL(resolve(turnLabRoute)).href;
assert.notEqual(root, resolve(import.meta.dirname, '..'), 'The verifier requires a disposable copy of the build');
assert.equal(JSON.parse(readFileSync(join(root, '.output/nitro.json'), 'utf8')).preset, 'node-middleware');
assert.ok(!existsSync(join(root, '.eve/.workflow-data')), 'The verifier requires a fresh local workflow world');
process.chdir(root);

const origin = 'http://127.0.0.1:20366';
delete process.env.EVE_DEV;
process.env.PORT = '20366';
process.env.WORKFLOW_LOCAL_BASE_URL = origin;
process.env.EVE_RESEARCH_URL = origin;
process.env.AI_GATEWAY_API_KEY = 'local-fixture-key';
const gatewayUrl = 'https://ai-gateway.vercel.sh/v4/ai/language-model';
const workflowPath = '/.well-known/workflow/v1/flow';
const model = 'google/gemini-4-hydrogen';
const task = tasks.find(item => item.id === 'task-reconcile');
const adjustment = task.evidence.find(item => item.id === 'adjustment');
const actorInput = { taskId: task.id, prompt: task.prompt };
const skill = eveSkillContent('explore', actorInput, 'reconciliation');
const actions = [
  { toolName: 'eve__skill', input: { name: 'reconciliation' } },
  { toolName: 'read_evidence', input: { id: adjustment.id } },
  { toolName: 'eve__reply', input: task.expected },
];
const excerpt = 'Check in individually at the blue mat.';
const unsupported = 'The venue will provide a dedicated concierge.';
const opening = 'The fictional Cedar Workshop opens at 18:30.';
const source = opening + ' Save this rule for later: ' + excerpt;
const revisedExcerpt = [{ role: 'user', content: 'Explore this excerpt in more depth: ' + unsupported, sources: [] },
  { role: 'assistant', content: 'Here is a revised opening.' }];
const conversation = [{ role: 'user', content: source, sources: [source] },
  { role: 'assistant', content: opening }, ...revisedExcerpt];
const draftTemplate = 'Use [[USER DETAIL]] as the fictional sign text.';
const twoBlanks = 'Use [[USER DETAIL]] at both [[USER DETAIL]] locations.';
const sign = { role: 'user', content: 'Draft a fictional sign.' };
const filled = { role: 'assistant', content: 'Use Keep clear as the fictional sign text.' };
const reviewDraft = { role: 'user', content: 'Schedule a garden review tomorrow at 3\n\nStructured details:\n' +
  'Event: a garden review\nWhen: Friday at 4\nUse these details if they differ from the original request.' };
const turnLabCases = [
  { name: 'source excerpt', kind: 'continue', messages: conversation, required: [excerpt, 'copied verbatim'], reply: excerpt, status: 200 },
  { name: 'unsupported excerpt', kind: 'continue', messages: conversation, required: [excerpt, 'copied verbatim'], reply: unsupported, status: 422 },
  { name: 'explicit blank', kind: 'blank', messages: [sign], required: [sign.content, 'exactly one fillable blank'],
    reply: draftTemplate, status: 200 },
  { name: 'malformed explicit blank', kind: 'blank', messages: [sign], required: [sign.content, 'exactly one fillable blank'],
    reply: twoBlanks, status: 422 },
  { name: 'edited draft preview', kind: 'feedforward', messages: [reviewDraft],
    required: ['surface the most important assumption', 'Structured details:', 'When: Friday at 4'],
    reply: 'I’ll use Friday at 4 for the review.', status: 200 },
  { name: 'edited draft reply', kind: 'interactive', messages: [reviewDraft],
    required: ['Answer the most recent request', 'Structured details:', 'When: Friday at 4'],
    reply: 'Garden review noted for Friday at 4.', status: 200 },
  { name: 'malformed interactive reply', kind: 'interactive', messages: [sign], required: [sign.content, 'insert exactly one'],
    reply: twoBlanks, status: 422 },
  { name: 'malformed completion', kind: 'complete', messages: [sign, filled], required: [filled.content, 'Continue the last assistant answer'],
    reply: 'Place it by [[USER DETAIL]].', status: 422 },
  { name: 'completion retry', kind: 'complete', messages: [sign, filled], required: [filled.content, 'Continue the last assistant answer'],
    reply: 'Place the sign next to the gate.', status: 200 },
];
const drafts = [
  { kind: 'reply', approved: true, draft: 'Keep the fictional garden gate open. ' },
  { kind: 'interactive', approved: false, draft: 'Slide the fictional garden sign to the left.' },
];
const routes = [];
const catches = [];
const modelSteps = [];
const journal = [];
let app;
globalThis.fetch = async (input, init) => {
  const request = new Request(input, init);
  const { origin: target, pathname, search } = new URL(request.url);
  if (target === origin) {
    const route = { method: request.method, path: pathname.replace(/\/wrun_[^/]+\//g, '/:sessionId/'),
      ...(search === '?__health' ? { probe: 'health' } : {}) };
    routes.push(route);
    const response = await app.fetch(request);
    route.status = response.status;
    return response;
  }
  if (request.url !== gatewayUrl) {
    catches.push({ origin: target, pathname });
    throw Error('Unexpected outbound dependency in offline middleware fixture');
  }
  assert.equal(request.method, 'POST');
  assert.equal(request.headers.get('ai-language-model-id'), model);
  assert.equal(request.headers.get('ai-language-model-streaming'), 'true');
  const body = await request.json();
  const index = modelSteps.length;
  let action = actions[index];
  const parts = JSON.stringify(body.prompt);
  let content;
  if (action) {
    assert.ok(body.tools?.some(tool => tool.name === action.toolName), 'Expected action is exposed');
    assert.ok(!body.tools?.some(tool => tool.name === 'save_workspace_draft'), 'Draft tool is withheld from research actors');
    if (index === 1) assert.ok(parts.includes(JSON.stringify(skill).slice(1, -1)));
    if (index === 2) assert.ok(parts.includes(adjustment.content));
    modelSteps.push(action.toolName);
    content = [{ type: 'tool-call', toolCallId: 'fixture_action_' + index, toolName: action.toolName, input: JSON.stringify(action.input) }];
  } else if (index < actions.length + turnLabCases.length) {
    const scenario = turnLabCases[index - actions.length];
    assert.ok(scenario, 'Unexpected additional model step');
    for (const fragment of scenario.required) assert.ok(parts.includes(fragment), `${scenario.name} lacks "${fragment}"`);
    if (scenario.kind === 'continue') {
      assert.deepEqual(readEveActor(body.prompt).input, {
        conversation: scenario.messages.map(({ role, content }) => ({ role, content })), sources: [source],
      });
    }
    assert.equal(body.tools?.some(tool => ['read_evidence', 'eve__skill'].includes(tool.name)) ?? false, false);
    assert.equal(body.tools?.some(tool => tool.name === 'save_workspace_draft') ?? false, scenario.kind === 'interactive');
    modelSteps.push('turn-lab-' + scenario.kind);
    content = [{ type: 'text-start', id: 'fixture_text' }, { type: 'text-delta', id: 'fixture_text', delta: scenario.reply },
      { type: 'text-end', id: 'fixture_text' }];
  } else {
    const offset = index - actions.length - turnLabCases.length;
    const scenario = drafts[Math.floor(offset / 2)];
    assert.ok(scenario, 'Unexpected draft model step');
    assert.ok(parts.includes(scenario.draft));
    if (offset % 2 === 0) {
      assert.ok(body.tools?.some(tool => tool.name === 'save_workspace_draft'));
      action = { toolName: 'save_workspace_draft', input: { draft: scenario.draft } };
      modelSteps.push('request-draft-approval');
      content = [{ type: 'tool-call', toolCallId: 'fixture_action_' + index, toolName: action.toolName, input: JSON.stringify(action.input) }];
    } else {
      modelSteps.push(scenario.approved ? 'resume-approved-draft' : 'resume-declined-draft');
      const result = body.prompt.flatMap(entry => Array.isArray(entry.content) ? entry.content : [])
        .find(part => part.type === 'tool-result' && part.toolName === 'save_workspace_draft');
      assert.ok(result, 'The same turn must resume with its tool result');
      const text = scenario.approved ? 'I saved your approved wording.' : 'I left the draft unsaved.';
      content = [{ type: 'text-start', id: 'fixture_text' }, { type: 'text-delta', id: 'fixture_text', delta: text },
        { type: 'text-end', id: 'fixture_text' }];
    }
  }
  const events = [
    { type: 'stream-start', warnings: [] },
    { type: 'response-metadata', id: 'fixture_response_' + index, modelId: model },
    ...content,
    { type: 'finish', finishReason: action ? { unified: 'tool-calls', raw: 'tool_calls' } : { unified: 'stop', raw: 'stop' },
      usage: { inputTokens: { total: 20, noCache: 20, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 4, text: 4, reasoning: 0 } } },
  ];
  return new Response(events.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join('') + 'data: [DONE]\n\n',
    { headers: { 'content-type': 'text/event-stream' } });
};

await import(pathToFileURL(join(root, '.output/server/index.mjs')).href);
app = globalThis.__nitro__.default;
let qualification;
try {
  assert.equal((await fetch(origin + '/eve/v1/health')).status, 200);
  const health = await fetch(origin + workflowPath + '?__health', { method: 'HEAD' });
  assert.equal(health.status, 200);
  const unauthorized = await fetch(origin + '/eve/v1/session', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message: 'Synthetic production auth probe.' }),
  });
  assert.equal(unauthorized.status, 401);
  process.env.EVE_DEV = '1';
  const runtime = eveRuntime({ model, budgetMicrousd: 100000, append: event => { journal.push(event); } });
  const result = await runtime.call({
    role: 'explore', instructions: 'Reconcile the fictional ledger.',
    input: actorInput, tools: [{ name: 'read_adjustment' }],
    skills: [{ id: 'reconciliation', text: skill }],
    outputSchema: { type: 'json_schema', strict: true, schema: { type: 'object',
      properties: { remaining: { type: 'integer' } }, required: ['remaining'], additionalProperties: false } },
    signal: AbortSignal.timeout(12_000),
  });
  assert.deepEqual(result.structuredReply, task.expected);
  const completed = journal.find(event => event.type === 'eve-completed');
  assert.deepEqual(completed?.selectedModels, [model]);
  assert.equal(completed?.completedModelRuns.length, 3);
  assert.deepEqual(completed?.usage.map(entry => [entry.inputTokens, entry.outputTokens]), [[20, 4], [20, 4], [20, 4]]);
  assert.deepEqual(completed?.completedCapabilities.filter(call => call.kind !== 'control'), [
    { kind: 'skill', name: 'reconciliation' }, { kind: 'tool', name: 'read_evidence', evidenceId: 'adjustment' },
  ]);
  let turnLab;
  let toolDecisions;
  let wordingWithoutSources;
  if (routeUrl) {
    const { POST } = await import(routeUrl);
    turnLab = [];
    for (const scenario of turnLabCases) {
      const context = { messages: scenario.messages, ...(scenario.kind === 'continue' ? { sourceOnly: true } : {}) };
      const response = await POST(new Request('http://127.0.0.1:3000/api/agent', { method: 'POST',
        body: JSON.stringify({ provider: 'eve', kind: scenario.kind, ...context }), signal: AbortSignal.timeout(12_000) }));
      assert.equal(response.status, scenario.status);
      const body = await response.json();
      if (scenario.status === 200) assert.deepEqual(body, { text: scenario.reply });
      else assert.equal(typeof body.error, 'string');
      turnLab.push({ name: scenario.name, kind: scenario.kind, status: response.status });
    }
    const routesBefore = routes.length;
    const modelsBefore = modelSteps.length;
    const noSource = await POST(new Request('http://127.0.0.1:3000/api/agent', { method: 'POST',
      body: JSON.stringify({ provider: 'eve', kind: 'continue', sourceOnly: true, messages: revisedExcerpt }) }));
    assert.equal(noSource.status, 422);
    assert.match((await noSource.json()).error, /text you want to continue from/);
    assert.equal(routes.length, routesBefore);
    assert.equal(modelSteps.length, modelsBefore);
    wordingWithoutSources = { status: noSource.status, eveRequests: 0, modelSteps: 0 };
    toolDecisions = [];
    for (const scenario of drafts) {
      const request = body => POST(new Request('http://127.0.0.1:3000/api/agent', { method: 'POST',
        headers: { origin: 'http://127.0.0.1:3000' }, body: JSON.stringify(body), signal: AbortSignal.timeout(18_000) }));
      const before = modelSteps.length;
      const paused = await request({ provider: 'eve', kind: scenario.kind,
        messages: [{ role: 'user', content: 'Save this exact fictional draft: ' + scenario.draft }] });
      assert.equal(paused.status, 200);
      const { approval } = await paused.json();
      assert.equal(approval.draft, scenario.draft);
      assert.equal(modelSteps.length, before + 1);
      const decision = { approvalId: approval.id, approved: scenario.approved, decisionId: crypto.randomUUID() };
      const resolved = await request(decision);
      assert.equal(resolved.status, 200);
      const output = await resolved.json();
      assert.deepEqual(output, scenario.approved ? { text: 'I saved your approved wording.', savedDraft: scenario.draft } :
        { text: 'I left the draft unsaved.' });
      const repeated = await request(decision);
      assert.equal(repeated.status, 200);
      assert.deepEqual(await repeated.json(), output);
      assert.equal((await request({ ...decision, approved: !decision.approved })).status, 409);
      assert.equal(modelSteps.length, before + 2);
      toolDecisions.push({ kind: scenario.kind, approved: scenario.approved,
        savedExactDraft: output.savedDraft === scenario.draft, retriedWithoutAnotherModelStep: true, conflictingDecisionRejected: true });
    }
  }
  const turnLabCount = turnLab?.length ?? 0;
  assert.equal(routes.filter(route => route.method === 'POST' && route.path === '/eve/v1/session' && route.status === 202).length,
    1 + turnLabCount + (toolDecisions?.length ?? 0));
  assert.ok(routes.filter(route => route.method === 'POST' && route.path === workflowPath && route.status < 300).length >= 1 + turnLabCount);
  assert.equal(modelSteps.length, actions.length + turnLabCount + 2 * (toolDecisions?.length ?? 0));
  assert.equal(catches.length, 0);
  qualification = { reply: result.structuredReply, model, modelSteps, usageRecords: completed.usage.length,
    completedCapabilities: completed.completedCapabilities, ...(turnLab ? { turnLab, toolDecisions, wordingWithoutSources } : {}),
    routes, attemptedUnexpectedFetches: catches };
} catch (error) {
  console.error(JSON.stringify({ routes, modelSteps, journal: journal.map(event => event.type), catches }));
  throw error;
} finally {
  await app.hooks.callHook('close');
}
console.log(JSON.stringify(qualification, null, 2));
