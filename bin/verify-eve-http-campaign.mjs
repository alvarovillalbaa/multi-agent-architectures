import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { readFile, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { readEveActor } from '../src/eve-actor.mjs';
import { taskCohorts } from '../src/research-tasks.mjs';

const [buildRoot] = process.argv.slice(2);
assert.ok(buildRoot, 'Supply a disposable node-middleware Eve build');
assert.ok(!process.env.OPENAI_API_KEY && !process.env.AI_GATEWAY_API_KEY && !process.env.EVE_RESEARCH_TOKEN,
  'Start the verifier with an empty environment');
const project = resolve(import.meta.dirname, '..');
const root = realpathSync(buildRoot);
assert.notEqual(root, realpathSync(project));
assert.equal(JSON.parse(readFileSync(join(root, '.output/nitro.json'), 'utf8')).preset, 'node-middleware');
const output = join(root, 'fixture-campaign');
assert.ok(!existsSync(output) && !existsSync(join(root, '.eve/.workflow-data')), 'Use a fresh disposable build directory');
process.chdir(root);

const cohort = 'replication-v2';
const model = 'google/gemini-4-hydrogen';
const fixtures = { 'task-stock-moves': 'configured-workflow', 'goal-crate-transfer': 'editable-whiteboard',
  'judge-queued-dispatch': 'single' };
const ids = Object.keys(fixtures);
const tasks = new Map(taskCohorts[cohort].tasks.filter(task => ids.includes(task.id)).map(task => [task.id, task]));
const gateway = 'https://ai-gateway.vercel.sh/v4/ai/language-model';
const nativeFetch = globalThis.fetch;
const counts = { gatewaySteps: 0, skillLoads: 0, evidenceReads: 0, workflowCallbacks: 0, sessionCreations: 0, eventStreams: 0 };
const fixtureErrors = [];
const rejectedNetwork = [];
let middleware;
let app;
const server = createServer((request, response) => {
  const path = new URL(request.url, 'http://localhost').pathname;
  response.once('close', () => {
    if (!response.headersSent || response.statusCode >= 300) return;
    if (request.method === 'POST' && path === '/eve/v1/session') counts.sessionCreations++;
    if (request.method === 'POST' && path === '/.well-known/workflow/v1/flow') counts.workflowCallbacks++;
  });
  return middleware(request, response);
});

function scriptedStep(body) {
  const actor = readEveActor(body.prompt);
  assert.equal(actor.model, model);
  const task = tasks.get(actor.input.taskId);
  assert.ok(task);
  assert.equal(actor.input.prompt, task.prompt);
  if (actor.role === 'router') assert.deepEqual(actor.evidenceIds, []);
  const expected = [
    ...actor.skillIds.map(id => ({ name: 'eve__skill', input: { name: id }, text: task.skills.find(skill => skill.id === id).text })),
    ...actor.evidenceIds.map(id => ({ name: 'read_evidence', input: { id }, text: task.evidence.find(row => row.id === id).content })),
  ];
  const toolResults = body.prompt.filter(item => item.role === 'tool').flatMap(item => item.content);
  toolResults.forEach((result, index) => {
    assert.equal(result.toolName, expected[index]?.name);
    assert.ok(JSON.stringify(result.output).includes(expected[index].text));
  });
  const next = expected[toolResults.length];
  if (next) {
    if (next.name === 'eve__skill') counts.skillLoads++;
    else counts.evidenceReads++;
    return { tool: next.name, input: next.input };
  }
  if (actor.role === 'router') return { tool: 'eve__reply', input: { architecture: fixtures[task.id] } };
  if (actor.role === 'decide') {
    const input = task.kind === 'judge' && !actor.skillIds.length ? { passed: true, reason: 'confirmed' } : task.expected;
    return { tool: 'eve__reply', input };
  }
  if (task.kind === 'goal') return { tool: 'eve__reply', input: {
    proposal: actor.role === 'explore' ? 'Check clearance for the crate transfer.' : 'Move the cleared crates.',
    verification: actor.role === 'explore' ? 'Review the recorded authorization.' : 'Clearance confirmed.',
  } };
  return { text: 'Scripted contribution for ' + actor.role };
}

try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = String(server.address().port);
  const origin = 'http://127.0.0.1:' + port;
  process.env.PORT = port;
  process.env.WORKFLOW_LOCAL_BASE_URL = origin;
  process.env.AI_GATEWAY_API_KEY = 'synthetic-gateway-key';
  delete process.env.EVE_DEV;
  globalThis.fetch = async (input, init) => {
    const request = new Request(input, init);
    if (new URL(request.url).origin === origin) return nativeFetch(request);
    if (request.url !== gateway) {
      rejectedNetwork.push(new URL(request.url).origin);
      throw new Error('The offline campaign accepts only loopback and the intercepted Gateway request');
    }
    try {
      assert.equal(request.method, 'POST');
      assert.equal(request.headers.get('ai-language-model-id'), model);
      assert.equal(request.headers.get('ai-language-model-streaming'), 'true');
      const step = scriptedStep(await request.json());
      const id = 'http_fixture_' + ++counts.gatewaySteps;
      if (step.tool) {
        const event = { type: 'tool-call', toolCallId: id, toolName: step.tool, input: JSON.stringify(step.input) };
        return gatewayStream(id, [event], 'tool-calls');
      }
      return gatewayStream(id, [{ type: 'text-start', id }, { type: 'text-delta', id, delta: step.text },
        { type: 'text-end', id }], 'stop');
    } catch (error) {
      fixtureErrors.push(error.message);
      throw error;
    }
  };
  ({ middleware } = await import(pathToFileURL(join(root, '.output/server/index.mjs')).href));
  app = globalThis.__nitro__.default;
  assert.equal((await fetch(origin + '/eve/v1/health')).status, 200);
  const unauthenticated = await fetch(origin + '/eve/v1/session', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ message: 'Synthetic authentication probe' }) });
  await unauthenticated.text();
  assert.equal(unauthenticated.status, 401);
  process.env.EVE_DEV = '1';

  const clientProbe = `
    const nativeFetch = globalThis.fetch;
    globalThis.fetch = async (input, options) => {
      const request = new Request(input, options);
      if (!process.env.EVE_RESEARCH_URL || new URL(request.url).origin !== process.env.EVE_RESEARCH_URL) {
        throw new Error('Unexpected CLI network request');
      }
      const response = await nativeFetch(request, { redirect: 'error' });
      if (response.ok && response.headers.get('content-type')?.startsWith('application/x-ndjson')) {
        process.stderr.write('Fixture NDJSON stream' + String.fromCharCode(10));
      }
      return response;
    };
  `;
  const preload = '--import=data:text/javascript,' + encodeURIComponent(clientProbe);
  const cli = (name, args) => promisify(execFile)(process.execPath, [preload, join(project, 'bin', name + '.mjs'), ...args],
    { cwd: project, env: { PATH: process.env.PATH, ...(name === 'run' ? { EVE_RESEARCH_URL: origin } : {}) }, timeout: 115_000 });
  const workflow = join(root, 'fixture-workflow.json');
  await writeFile(workflow, JSON.stringify({ version: 1, stages: [['explore', 'review'], ['review']] }), { flag: 'wx' });
  const campaign = await cli('run', ['--execute', '--out', output, '--runtime', 'eve', '--model', model, '--cohort', cohort,
    '--workflow', workflow, ...Object.values(fixtures).flatMap(route => ['--route', route]),
    ...ids.flatMap(id => ['--task', id]), '--factors', '--structured-final', '--concurrency', '2']);
  counts.eventStreams = campaign.stderr.split('\n').filter(line => line === 'Fixture NDJSON stream').length;
  const replayPath = join(output, 'replay.json');
  await cli('replay-factors', [output, replayPath]);
  const replay = JSON.parse(await readFile(replayPath, 'utf8'));
  assert.deepEqual(replay.tally, { scored: 21, passed: 20, invalidRoutes: 0, planned: 21 });
  assert.ok(replay.observations.every(row => row.selectedArchitecture === fixtures[row.taskId]));
  const [failure] = replay.observations.filter(row => !row.grade.passed);
  assert.equal(failure.taskId, 'judge-queued-dispatch');
  assert.equal(failure.profile.expertise, 'none');
  const usage = JSON.parse((await cli('audit-usage', [output])).stdout);
  assert.equal(usage.completedActors, counts.sessionCreations);
  assert.equal(replay.actorAssignmentsVerified, usage.completedActors);
  assert.equal(usage.attributedUsage.receipts, counts.gatewaySteps);
  assert.equal(usage.unattributedUsage.receipts, 0);
  assert.ok(counts.workflowCallbacks >= usage.completedActors && counts.eventStreams >= usage.completedActors);
  const journal = (await readFile(join(output, 'events.jsonl'), 'utf8')).trim().split('\n').map(JSON.parse);
  const completed = journal.flatMap(entry => entry.completedCapabilities ?? []);
  assert.equal(completed.filter(item => item.kind === 'skill').length, counts.skillLoads);
  assert.equal(completed.filter(item => item.kind === 'tool').length, counts.evidenceReads);
  assert.deepEqual(fixtureErrors, []);
  assert.deepEqual(rejectedNetwork, []);
  console.log(JSON.stringify({ model, planSha256: replay.planSha256, compilePreset: 'node-middleware', tasks: ids,
    selectedRoutes: fixtures, tally: replay.tally, authenticationStatus: unauthenticated.status, verifiedUsage: usage.attributedUsage,
    actorAssignmentsVerified: replay.actorAssignmentsVerified, unassignedUsage: usage.unattributedUsage.receipts,
    graderControl: { task: failure.taskId, expertise: failure.profile.expertise }, ...counts, externalRequests: rejectedNetwork.length }, null, 2));
} catch (error) {
  console.error(JSON.stringify({ fixtureErrors, rejectedNetwork, counts, childError: error.stderr }));
  throw error;
} finally {
  try { await app?.hooks.callHook('close'); }
  finally {
    server.close();
    server.closeAllConnections();
  }
}

function gatewayStream(id, content, reason) {
  const events = [
    { type: 'stream-start', warnings: [] },
    { type: 'response-metadata', id, modelId: model },
    ...content,
    { type: 'finish', finishReason: { unified: reason, raw: reason },
      usage: { inputTokens: { total: 20, noCache: 20, cacheRead: 0, cacheWrite: 0 },
        outputTokens: { total: 4, text: 4, reasoning: 0 } } },
  ];
  return new Response(events.map(event => 'data: ' + JSON.stringify(event) + '\n\n').join('') + 'data: [DONE]\n\n',
    { headers: { 'content-type': 'text/event-stream' } });
}
