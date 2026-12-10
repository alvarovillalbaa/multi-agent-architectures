import { defineAgent, defineDynamic } from 'eve';
import { eveModelContexts, readEveActor } from '../src/eve-actor.mjs';

export default defineAgent({
  model: defineDynamic(async ctx => {
    const { model } = readEveActor(await ctx.messages());
    return { model, modelContextWindowTokens: eveModelContexts[model as keyof typeof eveModelContexts] };
  }),
  defaultTools: false,
  limits: {
    sessionTimeoutMs: 60_000,
    sessionUsage: ({ window }) => window.inputTokens >= 12_000 || window.outputTokens >= 3000 || (window.costUsd ?? 0) > 0.05,
  },
});
