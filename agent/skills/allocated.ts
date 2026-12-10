import { defineDynamic, defineSkill } from 'eve/skills';
import { readEveActor } from '../../src/eve-actor.mjs';
import { eveSkillContent } from '../../src/eve-skills.mjs';

export default defineDynamic(async ctx => {
  const { role, input, skillIds } = readEveActor(await ctx.messages());
  if (!skillIds.length) return null;
  return Object.fromEntries(skillIds.map((id: string) => {
    const content = eveSkillContent(role, input, id);
    if (!content) throw new Error(`Unknown allocated skill ${id}`);
    return [id, defineSkill({ description: `Apply this procedure for ${id.replace(/[-_]/g, ' ')} in the current exercise.`, content })];
  }));
});
