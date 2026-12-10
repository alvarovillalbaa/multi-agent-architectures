import { defineDynamic, defineTool } from 'eve/tools';
import { z } from 'zod';
import { readEveActor } from '../../src/eve-actor.mjs';
import { findResearchTask } from '../../src/research-tasks.mjs';

export default defineDynamic(async ctx => {
  const { input, evidenceIds } = readEveActor(await ctx.messages());
  const records = findResearchTask(input?.taskId)?.evidence.filter(item => evidenceIds.includes(item.id));
  if (!records?.length) return null;
  return defineTool({
    description: 'Read an allocated evidence record for the current research task.',
    inputSchema: z.object({ id: z.enum(records.map(item => item.id)) }),
    execute({ id }) {
      const record = records.find(item => item.id === id);
      return record ? { found: true, id, content: record.content } : { found: false };
    },
  });
});
