import { AsyncLocalStorage } from 'node:async_hooks';
import { Agent, OpenAIProvider, Runner, tool } from '@openai/agents';
import OpenAI from 'openai';
import { z } from 'zod';
import { usageQuote } from './openai-usage.mjs';

export const supportsStrictOutputSchema = true;

export function openaiRuntime({ model, budgetMicrousd, append = async () => {}, transport = fetch }) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error('Set OPENAI_API_KEY for the credited OpenAI project');
  const quote = usageQuote(model);
  if (!quote || !Number.isSafeInteger(budgetMicrousd) || budgetMicrousd <= 0 || budgetMicrousd > 12_000_000) {
    throw new Error('Choose a catalog model and a budget of up to 12 USD');
  }
  let liability = 0;
  const actorScope = new AsyncLocalStorage();
  const client = new OpenAI({ apiKey, maxRetries: 0, timeout: 65_000, fetch: async (url, init) => {
    if (String(url) !== 'https://api.openai.com/v1/responses' || init?.method !== 'POST' || typeof init?.body !== 'string') {
      throw new Error('Only the OpenAI Responses endpoint is available in this benchmark');
    }
    const body = JSON.parse(init.body);
    const cap = body.max_output_tokens;
    if (body.model !== model || body.store !== false || !Number.isSafeInteger(cap) || cap < 1 || cap > 2048) {
      throw new Error('Unbounded OpenAI inference request');
    }
    const ceiling = Buffer.byteLength(init.body) + 2048;
    const amount = quote(ceiling, cap);
    if (liability + amount > budgetMicrousd) throw new Error('OpenAI campaign budget would be exceeded');
    liability += amount;
    const id = crypto.randomUUID();
    const actorTrace = actorScope.getStore();
    const attribution = actorTrace ? { actorTrace } : {};
    const tokenBounds = { inputTokens: ceiling, outputTokens: cap };
    await append({ type: 'provider-reservation', id, model, amount, liability, tokenBounds, ...attribution });
    const response = await transport(url, init);
    if (!response.ok) {
      await append({ type: 'provider-failure', id, status: response.status, ...attribution });
      return response;
    }
    const data = await response.clone().json();
    const inputTokens = data?.usage?.input_tokens, outputTokens = data?.usage?.output_tokens;
    const hasUsage = [inputTokens, outputTokens].every(value => Number.isSafeInteger(value) && value >= 0);
    if (data?.model !== model) {
      await append({ type: 'provider-unverified-model', id,
        reportedModel: typeof data?.model === 'string' && data.model ? data.model : null,
        requestId: response.headers.get('x-request-id'), responseId: typeof data?.id === 'string' && data.id ? data.id : null,
        ...(hasUsage ? { reportedUsage: { inputTokens, outputTokens } } : {}), ...attribution });
      throw new Error('OpenAI reported a model different from the campaign model');
    }
    if (!hasUsage) {
      throw new Error('OpenAI response lacks usage');
    }
    const estimatedMicrousd = quote(inputTokens, outputTokens);
    const settledLiability = liability - amount + estimatedMicrousd;
    if (!Number.isSafeInteger(settledLiability)) throw new Error('OpenAI usage exceeds the exact accounting range');
    liability = settledLiability;
    await append({ type: 'provider-usage', id, model: data.model, requestId: response.headers.get('x-request-id'), responseId: data.id,
      inputTokens, outputTokens, estimatedMicrousd, liability, ...attribution });
    if (liability > budgetMicrousd || inputTokens > ceiling || outputTokens > cap) throw new Error('OpenAI usage exceeded the campaign reservation');
    return response;
  } });
  const runner = new Runner({ modelProvider: new OpenAIProvider({ openAIClient: client, useResponses: true }), tracingDisabled: true });

  return {
    identity: { provider: 'openai', model, runtime: 'OpenAI Agents SDK', budgetMicrousd },
    get liabilityMicrousd() { return liability; },
    async call({ role, instructions, input, tools = [], skills = [], signal, outputEnum, outputSchema, actorTrace, maxOutputTokens = 2048 }) {
      if (outputSchema && (outputEnum || outputSchema.type !== 'json_schema' || outputSchema.strict !== true)) {
        throw new Error('Specify one strict JSON schema or one routing enum');
      }
      const capabilities = tools.map(spec => tool({ name: spec.name, description: spec.description,
        parameters: spec.parameters ?? z.object({}), execute: spec.invoke }));
      const skillText = skills.map(skill => `Skill ${skill.id}\n${skill.text}`).join('\n\n');
      const useLowReasoning = model.startsWith('gpt-5') || model.startsWith('gpt-6.2-');
      const agent = new Agent({ name: `${role}-research-agent`, model,
        instructions: [instructions, skillText].filter(Boolean).join('\n\n'), tools: capabilities,
        outputType: outputSchema ?? (outputEnum ? z.object({ architecture: z.enum(outputEnum) }) : 'text'),
        modelSettings: { maxTokens: maxOutputTokens, store: false, ...(useLowReasoning ? { reasoning: { effort: 'low' } } : {}) } });
      let rejectedOutput;
      const errorHandlers = outputSchema ? {
        invalidFinalOutput({ error, runData }) {
          // Keep the original completed response for the caller's deterministic grader.
          if (runData.rawResponses.length) rejectedOutput = { error, rawResponses: [...runData.rawResponses] };
        },
      } : undefined;
      const result = await actorScope.run(actorTrace, () =>
        runner.run(agent, typeof input === 'string' ? input : JSON.stringify(input), { maxTurns: 4, signal, errorHandlers }))
        .catch(error => {
          if (rejectedOutput?.error !== error) throw error;
          const { rawResponses } = rejectedOutput;
          return { rawResponses, lastResponseId: rawResponses.at(-1).responseId };
        });
      const outputMessages = outputSchema ? result.rawResponses.at(-1)?.output
        .filter(item => item.type === 'message' && item.role === 'assistant')
        .map(item => item.content.filter(part => part.type === 'output_text').map(part => part.text)) : undefined;
      const answer = outputSchema ? outputMessages?.flat().join('') : outputEnum ? result.finalOutput?.architecture : result.finalOutput;
      if (typeof answer !== 'string') throw new Error('OpenAI agent did not return text');
      const usage = result.rawResponses.map(response => ({ inputTokens: response.usage.inputTokens, outputTokens: response.usage.outputTokens,
        requestId: response.requestId ?? null, responseId: response.responseId ?? null }));
      return { text: answer, requestId: result.lastResponseId, usage, ...(outputMessages ? { outputMessages } : {}) };
    },
  };
}
