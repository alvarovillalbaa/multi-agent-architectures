import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readEveActor } from './eve-actor.mjs';
import { eveRuntime as createResearchRuntime } from './eve-runtime.mjs';

const require = createRequire(import.meta.url);
const evePackage = require.resolve('eve/package.json');
const eveVersion = require('eve/package.json').version;
const load = file => import(pathToFileURL(join(dirname(evePackage), 'dist/src', file)).href);

export function createCompiledEveClient({ root, createModel }) {
  if (eveVersion !== '1.0.2') throw new Error(`Unsupported compiled Eve runtime ${eveVersion}`);
  const loaded = loadAgent(root);

  async function run({ sessionId, message, outputSchema, signal }) {
    const { agent, ContextContainer, contextStorage, AuthKey, SessionIdKey, SessionKey, SessionAgentKey,
      createKernel, tools, sessionProvider, restoreDefinitions, installDefinitions, foldPublication } = await loaded;
    signal.throwIfAborted();
    const actor = readEveActor([{ role: 'user', content: message }]);
    const model = createModel(actor, sessionId, outputSchema);
    const context = new ContextContainer();
    context.set(AuthKey, null);
    context.set(SessionIdKey, sessionId);
    context.set(SessionAgentKey, agent);
    const facts = [];
    const step = createKernel({
      tools, abortSignal: signal, runtimeIdentity: { agentId: agent.id, eveVersion },
      resolveModel: async reference => {
        if (reference.id !== actor.model) throw new Error('Compiled Eve selected an unexpected model');
        return model;
      },
      handleEvent: async publication => {
        foldPublication(context, publication);
        if (Array.isArray(publication)) facts.push(...publication);
      },
    });
    const session = { compaction: {}, continuationToken: randomUUID(), sessionId, history: [],
      ...(outputSchema ? { outputSchema } : {}) };
    const result = await contextStorage.run(context, async () => {
      const installSession = value => context.setVirtualContext(SessionKey, sessionProvider.create(context, value).value);
      installSession(session);
      await restoreDefinitions(context, { conversation: session.history, revision: await agent.revision() });
      await installDefinitions(context);
      let result = await step(session, { message });
      while (typeof result.next === 'function') {
        signal.throwIfAborted();
        installSession(result.session);
        result = await result.next(result.session);
      }
      return result;
    });
    signal.throwIfAborted();
    const owners = new Set(facts.filter(event => event.type === 'model.requested').map(event => event.data.owner.turnId));
    if (result.next !== null || !result.settledTurn || result.settledTurn.isError || owners.size !== 1 || ![...owners][0]) {
      throw new Error('Compiled Eve did not complete one research turn');
    }
    const [turnId] = owners;
    return { turnId, facts, output: result.settledTurn.output };
  }

  return { sessions: { async create({ message, signal, outputSchema }) {
    const sessionId = randomUUID();
    const deliveryId = randomUUID();
    const deadline = AbortSignal.timeout(60_000);
    const lifetime = signal ? AbortSignal.any([signal, deadline]) : deadline;
    const completed = run({ sessionId, message, outputSchema, signal: lifetime });
    const delivery = {
      deliveryId,
      async result({ signal }) {
        const { output } = await completed;
        signal.throwIfAborted();
        return { sessionId, status: 'completed', interactions: [], ...(outputSchema ? { data: output } : { reply: output }) };
      },
      async *stream({ signal }) {
        const { turnId, facts } = await completed;
        signal.throwIfAborted();
        yield { type: 'delivery.consumed', data: { deliveryId, turnId } };
        yield* facts;
        yield { type: 'delivery.settled', data: { deliveryId, turnId, outcome: 'handled' } };
      },
    };
    return { session: { id: sessionId }, delivery };
  } } };
}

async function loadAgent(root) {
  const [
    { createDiskRuntimeCompiledArtifactsSource }, { loadCompiledSessionAgent }, { ContextContainer, contextStorage },
    { AuthKey, SessionIdKey, SessionKey }, { SessionAgentKey }, { createKernel }, { createNodeHarnessTools },
    { sessionProvider }, { restoreDefinitions, installDefinitions }, { foldPublication },
  ] = await Promise.all([
    load('runtime/compiled-artifacts-source.js'), load('runtime/sessions/compiled-session-agent.js'), load('context/container.js'),
    load('context/keys.js'), load('runtime/sessions/runtime-context-keys.js'), load('harness/kernel.js'), load('execution/node-step.js'),
    load('context/providers/session.js'), load('definitions/kernel.js'), load('harness/session-machine/current.js'),
  ]);
  const agent = await loadCompiledSessionAgent({ compiledArtifactsSource: createDiskRuntimeCompiledArtifactsSource(root) });
  const tools = createNodeHarnessTools({ node: { ...agent.compiled.graph.root, turnAgent: agent.compiled.turnAgent } });
  return { agent, ContextContainer, contextStorage, AuthKey, SessionIdKey, SessionKey, SessionAgentKey,
    createKernel, tools, sessionProvider, restoreDefinitions, installDefinitions, foldPublication };
}

export function eveRuntime({ root = resolve(import.meta.dirname, '..'), fetch, ...options }) {
  const apiKey = process.env.AI_GATEWAY_API_KEY;
  if (!apiKey) throw new Error('Set AI_GATEWAY_API_KEY for the compiled Eve runtime');
  // Resolve the AI SDK peer installed for the pinned Eve version.
  const { createGateway } = createRequire(evePackage)('ai');
  const createModel = (actor, sessionId, outputSchema) => {
    const gateway = createGateway({ apiKey, ...(fetch ? { fetch: (url, request) => fetch(url, request, actor, sessionId) } : {}) });
    const native = gateway.languageModel(actor.model);
    let calls = 0;
    const invoke = (method, request) => {
      if (++calls > 4) throw new Error('Compiled Eve actor exhausted its four model requests');
      const chooseTool = outputSchema && actor.role === 'decide' && (!request.toolChoice || request.toolChoice.type === 'auto') &&
        request.tools?.some(tool => tool.name === 'eve__reply');
      return native[method]({ ...request, maxOutputTokens: Math.min(request.maxOutputTokens ?? 1024, 1024),
        ...(chooseTool ? { toolChoice: { type: 'required' } } : {}) });
    };
    return { specificationVersion: native.specificationVersion, provider: native.provider, modelId: native.modelId,
      supportedUrls: native.supportedUrls, doStream: request => invoke('doStream', request), doGenerate: request => invoke('doGenerate', request) };
  };
  return createResearchRuntime({ ...options, runtime: 'Vercel Eve local kernel', client: createCompiledEveClient({ root, createModel }) });
}
