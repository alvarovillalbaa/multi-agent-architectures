import { defineDynamic, defineTool } from 'eve/tools';
import { always } from 'eve/tools/approval';
import { z } from 'zod';
import { readEveActor } from '../../src/eve-actor.mjs';

export default defineDynamic(async ctx => {
  const actor = readEveActor(await ctx.messages());
  if (actor.role !== 'turn-lab' || actor.draftApproval !== true) return null;
  return defineTool({
    description: 'Save an exact draft in this Turn Lab conversation only when the user explicitly asks. Use once per turn.',
    inputSchema: z.object({ draft: z.string().max(6000).refine(text => Boolean(text.trim())) }),
    approval: { request: always(), prompt: ({ input }) => input.draft },
    execute({ draft }) { return { draft }; },
  });
});
