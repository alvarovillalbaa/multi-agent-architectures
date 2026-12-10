import hrSkills from '../fixtures/hrbench-skills-v1.json' with { type: 'json' };
import { findResearchTask } from './research-tasks.mjs';

export function eveSkillContent(role, input, id) {
  if (role === 'hrbench') return Object.hasOwn(hrSkills, id) ? hrSkills[id] : undefined;
  return findResearchTask(input?.taskId)?.skills.find(skill => skill.id === id)?.text;
}
