export const eveActorSchema = 'research-actor-v2';
export const eveSessionReservationMicrousd = 80_000;
export const eveModelContexts = Object.freeze({
  'google/gemini-2.5-flash': 1_000_000,
  'anthropic/claude-haiku-4.5': 200_000,
  'openai/gpt-5-mini': 400_000,
  'anthropic/claude-haiku-5.5': 1_000_000,
  'anthropic/claude-fable-5.2': 1_000_000,
  'google/gemini-4-hydrogen': 1_000_000,
  'google/gemini-4-carbon': 1_000_000,
  'spacexai/grok-4.7': 500_000,
});

export function readEveActor(messages) {
  // Eve can prepend its own user-role announcements after the first model step.
  for (const message of messages) {
    if (message.role !== 'user') continue;
    const text = typeof message.content === 'string' ? message.content
      : Array.isArray(message.content) ? message.content.filter(part => part.type === 'text').map(part => part.text).join('') : '';
    let actor;
    try { actor = JSON.parse(text); } catch { continue; }
    if (actor?.schema !== eveActorSchema) continue;
    if (typeof actor.model !== 'string' || !Object.hasOwn(eveModelContexts, actor.model) ||
        typeof actor.role !== 'string' || !actor.role || typeof actor.instructions !== 'string' || !actor.instructions.trim() || actor.instructions.length > 16_000 ||
        !Array.isArray(actor.evidenceIds) || !actor.evidenceIds.every(id => typeof id === 'string' && /^[a-z_]+$/.test(id)) ||
        !Array.isArray(actor.skillIds) || !actor.skillIds.every(id => typeof id === 'string' && /^[a-z0-9][a-z0-9_-]{0,63}$/.test(id))) {
      throw new Error('Invalid research actor request');
    }
    return actor;
  }
  throw new Error('Expected a research actor request');
}
