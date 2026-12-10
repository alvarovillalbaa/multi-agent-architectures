// T2. The real Agents SDK receives fictional Responses API objects through an injected transport.
import assert from 'node:assert/strict';
import test from 'node:test';
import { openaiRuntime } from '../src/openai-runtime.mjs';

const sample = { type: 'json_schema', name: 'record_action', strict: true,
  schema: { type: 'object', properties: { action: { type: 'string' } }, required: ['action'], additionalProperties: false } };

test('the actual Agents SDK retains strict-schema messages even when it rejects the final output', async t => {
  const previous = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'sk-local-fixture';
  t.after(() => {
    if (previous === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = previous;
  });
  const model = 'gpt-5.4-mini-2026-03-17';
  const events = [];
  const raw = ['{"action":"read"}', '{"action":"finish"}'];
  let rejectProvider = false;
  const runtime = openaiRuntime({ model, budgetMicrousd: 100_000, append: async event => events.push(event),
    transport: async (url, init) => {
      assert.equal(String(url), 'https://api.openai.com/v1/responses');
      const body = JSON.parse(init.body);
      assert.deepEqual(body.text.format, sample);
      assert.equal(body.store, false);
      if (rejectProvider) return Response.json({ error: { message: 'Fictional provider unavailable' } }, { status: 503 });
      // GPT-5.4 mini emitted this segmented response shape during the paired benchmark.
      const output = [{ id: 'rs_fixture', type: 'reasoning', summary: [] }, ...raw.map((text, index) => ({
        id: 'msg_fixture_' + index, type: 'message', role: 'assistant', status: 'completed',
        phase: index ? 'final_answer' : 'commentary', content: [{ type: 'output_text', text, annotations: [] }],
      }))];
      return Response.json({ id: 'resp_fixture', model, object: 'response', created_at: 0, status: 'completed', output,
        usage: { input_tokens: 9, output_tokens: 7, total_tokens: 16,
          input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } },
      }, { headers: { 'x-request-id': 'req_fixture' } });
    },
  });
  const result = await runtime.call({ role: 'test', instructions: 'Return one fictional action.',
    input: 'Use the fictional record.', outputSchema: sample });
  assert.deepEqual(result.outputMessages, raw.map(text => [text]));
  assert.equal(result.text, raw.join(''));
  assert.equal(result.requestId, 'resp_fixture');
  assert.deepEqual(events.map(event => event.type), ['provider-reservation', 'provider-usage']);
  await assert.rejects(runtime.call({ role: 'test', instructions: 'Return one action.', input: 'Fictional',
    outputSchema: sample, outputEnum: ['single'] }), /Specify one strict JSON schema or one routing enum/);
  assert.equal(events.length, 2);
  rejectProvider = true;
  await assert.rejects(runtime.call({ role: 'test', instructions: 'Return one action.', input: 'Fictional',
    outputSchema: sample }), /503/);
  assert.deepEqual(events.slice(2).map(event => event.type), ['provider-reservation', 'provider-failure']);
});
