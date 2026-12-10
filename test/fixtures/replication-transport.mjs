import assert from 'node:assert/strict';
import { findResearchTask } from '../../src/research-tasks.mjs';

let sequence = 0;
globalThis.fetch = async (url, options) => {
  assert.equal(String(url), 'https://api.openai.com/v1/responses');
  const { model, input, text } = JSON.parse(options.body);
  const task = findResearchTask(JSON.parse(input[0].content).taskId);
  assert.ok(task);
  const reply = text?.format?.name === 'architecture_decision' ? JSON.stringify(task.expected) : 'Recorded fixture contribution.';
  const id = ++sequence;
  return Response.json({ id: `response_${id}`, model, status: 'completed', output: [{ id: `message_${id}`,
    type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text: reply, annotations: [] }] }],
  usage: { input_tokens: 7, output_tokens: 5, total_tokens: 12,
    input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } } });
};

export function eveRuntime({ model }) {
  return { identity: { runtime: 'Scripted Eve adapter', model }, liabilityMicrousd: 0,
    async call({ role, input, skills }) {
      const task = findResearchTask(input.taskId);
      assert.ok(task);
      if (role !== 'decide') return { text: 'Recorded fixture contribution.' };
      const miss = task.id === 'judge-queued-dispatch' && input.contributions.length === 0 && skills.length === 0;
      return { text: JSON.stringify(miss ? { passed: true, reason: 'confirmed' } : task.expected) };
    },
  };
}
