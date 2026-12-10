import { AsyncLocalStorage } from 'node:async_hooks';
import { Agent, OpenAIProvider, Runner, tool } from '@openai/agents';
import OpenAI from 'openai';
import { z } from 'zod';
import { choiceOperation, skills } from './graph-contract.mjs';

const bases = { openai: 'https://api.openai.com/v1', gateway: 'https://ai-gateway.vercel.sh/v1' };
const credentials = { openai: 'OPENAI_API_KEY', gateway: 'AI_GATEWAY_API_KEY' };
export const models = { openai: ['gpt-6.2-sol', 'gpt-6-luna'], gateway: ['google/gemini-4-hydrogen'] };
export const gatewayBackends = ['google', 'vertex'];
export const inputLimit = 8192;
export const outputLevels = { compact: 512, full: 1024 };
export const comparedTier = 'standard';
const datedPricing = {
  'gpt-6.2-sol': [2, 10], 'gpt-6-luna': [0.1, 0.5], 'google/gemini-4-hydrogen': [1.5, 7.5],
};
// December 2026 envelope includes headroom above the standard list rate.
const bookingRates = { 'gpt-6.2-sol': [6, 30], 'gpt-6-luna': [0.3, 1.5], 'google/gemini-4-hydrogen': [2, 10] };
export const pricedAt = '2026-12-03';
export function quote(provider, model, input, output, reservation = false, endpoint = 'responses') {
  if (!models[provider]?.includes(model)) throw new Error('Model is outside the dated provider catalog');
  if (endpoint === 'decisions') {
    if (provider !== 'openai' || model !== 'gpt-6-luna') throw new Error('Decisions requires direct Luna');
    return Math.ceil(input * (reservation ? 0.3 : 0.1));
  }
  const [a, b] = (reservation ? bookingRates : datedPricing)[model];
  return Math.ceil(a * input + b * output);
}

export async function inspectProvider(provider, model, transport = fetch) {
  if (!models[provider]?.includes(model)) throw new Error('Unknown provider model');
  const key = process.env[credentials[provider]];
  if (!key) return { provider, model, accessible: false, error: 'missing-personal-key' };
  const get = path => transport(bases[provider] + path, { method: 'GET', redirect: 'error',
    headers: { authorization: 'Bearer ' + key }, signal: AbortSignal.timeout(8000) });
  const result = async (path, read) => {
    try {
      const response = await get(path);
      return { status: response.status, ...(response.ok ? read(await response.json()) : {}) };
    } catch (error) {
      return { error: error.cause?.code ?? error.code ?? error.name };
    }
  };
  const modelPath = provider === 'gateway' ? '/models' : '/models/' + model;
  const modelResult = result(modelPath, data => ({
    accessible: provider === 'gateway' ? Array.isArray(data.data) && data.data.some(item => item?.id === model) : data.id === model,
  }));
  if (provider === 'openai') return { provider, model, accessible: false, ...await modelResult };
  // The models list does not authenticate the billed wallet.
  const [access, credits] = await Promise.all([modelResult, result('/credits', data => {
    const balance = data.balance;
    const dollars = typeof balance === 'number' || typeof balance === 'string' && /^-?\d+(\.\d+)?$/.test(balance) ? Number(balance) : NaN;
    const micros = Math.floor(dollars * 1_000_000);
    return { balanceMicrousd: Number.isSafeInteger(micros) ? micros : null };
  })]);
  return { provider, model, accessible: false, ...access, balanceMicrousd: credits.balanceMicrousd ?? null,
    ...(credits.status !== undefined ? { creditsStatus: credits.status } : {}), ...(credits.error ? { creditsError: credits.error } : {}) };
}

export function gatewayRoute(data) {
  const routing = data.providerMetadata?.gateway?.routing ?? data.provider_metadata?.gateway?.routing;
  if (!Array.isArray(routing?.modelAttempts)) return null;
  const attempts = routing.modelAttempts.flatMap(entry => Array.isArray(entry?.providerAttempts) ? entry.providerAttempts : [null]);
  if (attempts.length !== 1) return null;
  const [attempt] = attempts;
  if (attempt?.credentialType !== 'system' || attempt.success !== true ||
      typeof attempt.provider !== 'string' || (routing.resolvedProvider && routing.resolvedProvider !== attempt.provider)) return null;
  return attempt.provider;
}

const resultSchema = z.strictObject({ proposal: z.array(z.string()), confidence: z.number(), continue: z.boolean() });
const failed = (benchmarkReason, uncertain = false, retryable = true) => Object.assign(new Error(benchmarkReason),
  { benchmarkReason, uncertain, retryable });

export function actorModel(trial, nodeId) {
  return trial.mixedActors?.includes(nodeId) ? trial.mixedModel : trial.model;
}

export function liveRunner(ledger, manifest, transport = fetch) {
  if (manifest.mixedModel) {
    const { mixedModel, mixedActors, ...uniform } = manifest;
    const runners = new Map([uniform.model, mixedModel].map(model =>
      [model, liveRunner(ledger, { ...uniform, model }, transport)]));
    return context => runners.get(actorModel(manifest, context.node.id))(context);
  }
  const { model, provider, outputTokens: outputCap } = manifest;
  const scope = new AsyncLocalStorage();
  const key = process.env[credentials[provider]];
  if (!key) throw new Error('Personal provider API key is required');
  const client = new OpenAI({ apiKey: key, baseURL: bases[provider], maxRetries: 0, timeout: 45_000,
    fetch: async (target, init) => {
      const actor = scope.getStore();
      if (!actor || String(target) !== bases[provider] + '/' + actor.endpoint || init.method !== 'POST' || typeof init.body !== 'string') {
        throw failed('unexpected-live-transport');
      }
      const body = JSON.parse(init.body);
      const decision = actor.endpoint === 'decisions';
      const gatewayOptions = body.providerOptions?.gateway;
      if (body.model !== model || (!decision && (body.max_output_tokens !== outputCap || body.store !== false ||
          (provider === 'openai' && body.service_tier !== 'default') ||
          (provider === 'gateway' && (gatewayOptions?.only?.length !== 1 || gatewayOptions.only[0] !== manifest.gatewayBackend ||
            !gatewayOptions.byok || Object.keys(gatewayOptions.byok).length !== 0 || gatewayOptions.models)) ||
          body.stream || body.background || body.previous_response_id || body.tools?.some(entry =>
            entry.type !== 'function' || entry.name !== 'read_facts' || !actor.allowed))) ||
          (decision && (body.questions?.length !== 1 || body.questions[0].type !== 'choice' ||
            body.prompt_cache_options?.mode !== 'explicit' || body.questions[0].choices?.some(candidate => !actor.choices.includes(candidate.value))))) {
        throw failed('provider-request-outside-manifest');
      }
      // The pinned SDK emits a serialized textual request. Bound the text by bytes
      // and reserve additional room for provider message framing.
      const inputBound = Buffer.byteLength(init.body) + 2048;
      if (inputBound > inputLimit) throw failed('request-too-large');
      const started = new Date().toISOString();
      const id = actor.id + (decision ? '/request-decisions-' : '/request-') + ++actor.calls;
      const boundedOutput = decision ? 0 : outputCap;
      if (!ledger.reserve({ id, trial: manifest.id, node: actor.id, quote: quote(provider, model, inputBound, boundedOutput, true, actor.endpoint),
        request: body, inputBound, outputBound: boundedOutput, started })) throw failed('deduplicated-uncertain-dispatch', true);
      let response, data;
      try {
        response = await transport(target, { ...init, redirect: 'error' });
        data = await response.clone().json();
      } catch {
        ledger.note({ id, requestId: response?.headers.get('x-request-id') ?? null, note: 'transport-uncertain', ended: new Date().toISOString() });
        throw failed('provider-transport-uncertain', true);
      }
      const ended = new Date().toISOString();
      const requestId = response.headers.get('x-request-id');
      // The Decisions response exposes usage and answers without a body ID.
      // Its provider request ID binds the receipt in a separate namespace.
      const responseId = typeof data.id === 'string' ? data.id : decision && requestId ? 'decision-request:' + requestId : null;
      const backend = provider === 'openai' ? (decision ? 'openai-decisions' : 'openai') : gatewayRoute(data);
      const inputTokens = data.usage?.input_tokens, outputTokens = decision ? 0 : data.usage?.output_tokens;
      if (!response.ok || data.model !== model || !backend ||
          (provider === 'openai' && data.service_tier && data.service_tier !== 'default') ||
          !responseId || ![inputTokens, outputTokens].every(value => Number.isSafeInteger(value) && value >= 0)) {
        const note = response.ok ? 'unverified-provider-receipt' : 'http-' + response.status;
        ledger.note({ id, requestId, responseId, note, ended });
        throw failed(note, true);
      }
      const actual = quote(provider, model, inputTokens, outputTokens, false, actor.endpoint);
      const mismatch = provider === 'gateway' && manifest.gatewayBackend && backend !== manifest.gatewayBackend;
      const settlement = ledger.settle({ id, requestId, responseId, inputTokens, outputTokens, actual, backend, ended,
        note: mismatch ? 'unmatched-backend' : null });
      if (settlement === 'provider-overrun') throw failed(settlement, true);
      if (mismatch) throw failed('unmatched-backend', false, false);
      return response;
    },
  });
  const runner = new Runner({ modelProvider: new OpenAIProvider({ openAIClient: client, useResponses: true }), tracingDisabled: true });
  return async ({ node, request, task, signal }) => {
    if (node.kind === 'decision' && node.policy === 'decisions') {
      if (provider !== 'openai' || model !== 'gpt-6-luna' || !client.decisions?.create) throw failed('decisions-not-eligible');
      const result = await scope.run({ id: request.id, calls: 0, endpoint: 'decisions', choices: node.choices }, () =>
        client.decisions.create({ model, input: JSON.stringify({ facts: request.facts, messages: request.messages }),
          questions: [{ type: 'choice', name: 'route', instructions: 'Select one workflow from the registered menu.',
            choices: node.choices.map(value => ({ value, description: value === 'solo' ? 'One solver for an integrated task.' :
              value === 'group' ? 'Parallel specialists for separate evidence, then synthesis.' : 'Use the named workflow bundle.' })) }],
          prompt_cache_options: { mode: 'explicit' } }, { signal }));
      const answer = result.answers?.[0];
      if (answer?.type !== 'choice') throw failed('missing-structured-reply');
      return { choice: { operation: choiceOperation(node.action), key: answer.choice } };
    }
    const allowed = request.tools.includes('facts');
    const toolEvents = [];
    const tools = allowed ? [tool({
      name: 'read_facts', description: 'Read the fictional facts allocated to this role.',
      parameters: z.strictObject({}),
      execute: async () => {
        toolEvents.push('read_facts');
        return JSON.stringify(Object.fromEntries(node.scopes.map(scope => [scope, task.state[scope]])));
      },
    })] : [];
    const menu = node.kind === 'decision';
    const prompt = menu ? 'Select one registered workflow key for this fictional task.' : [
      request.prompt === 'uniform' ? 'Follow the supplied benchmark question.' :
        'Perform the ' + node.action + ' stage for this fictional benchmark. Return only your work product.',
      ...(request.prompt === 'specialized' ? ['Use the evidence and procedures allocated to the ' + request.role + ' role.'] : []),
      'Use proposal for leg IDs, activity IDs, or id:label pairs as the question specifies. Check the original constraints.',
      'Continue is true only if another bounded revision is needed.',
      ...request.skills.map(id => skills[id]),
    ].join('\n');
    const agent = new Agent({
      name: 'architecture-study-' + node.id, model, instructions: prompt, tools,
      outputType: menu ? z.strictObject({ key: z.enum(node.choices) }) : resultSchema,
      modelSettings: { store: false, maxTokens: outputCap,
        ...(provider === 'openai' ? { providerData: { service_tier: 'default' }, reasoning: { effort: 'low' } } :
          { providerData: { providerOptions: { gateway: { only: [manifest.gatewayBackend], byok: {} } } } }) },
    });
    const result = await scope.run({ id: request.id, calls: 0, allowed, endpoint: 'responses' }, () => runner.run(agent,
      JSON.stringify({ facts: request.facts, messages: request.messages, history: request.history,
        board: request.board, remaining: request.remaining, ...(menu ? { menu: node.choices } : {}) }),
      { maxTurns: allowed ? 2 : 1, signal }));
    if (!result.finalOutput) throw failed('missing-structured-reply');
    if (menu) return { choice: { operation: choiceOperation(node.action),
      key: result.finalOutput.key } };
    const { continue: another, ...answer } = resultSchema.parse(result.finalOutput);
    return { answer, continue: node.repeat > 1 && another, toolEvents };
  };
}
