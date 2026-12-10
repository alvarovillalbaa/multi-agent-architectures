import { defineDynamic, defineInstructions } from 'eve/instructions';
import { readEveActor } from '../../src/eve-actor.mjs';

export default defineDynamic(async ctx => {
  const actor = readEveActor(await ctx.messages());
  return defineInstructions({ role: 'system', content: actor.instructions });
});
