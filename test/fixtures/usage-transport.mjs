import assert from 'node:assert/strict';

let sequence = 0;
const reply = '{"remaining":75}';
const usage = { inputTokens: 9, outputTokens: 7, cacheReadTokens: 0, cacheWriteTokens: 0 };
const unavailable = () => Response.json({ error: { message: 'Fixture unavailable' } }, { status: 503 });

globalThis.fetch = async (input, options) => {
  const url = new URL(input);
  if (url.href === 'https://api.openai.com/v1/responses') {
    const id = ++sequence;
    const mismatch = process.env.ARCHITECTURE_FIXTURE_WRONG_MODEL === '1';
    const overrun = process.env.ARCHITECTURE_FIXTURE_OPENAI_OVERRUN;
    if (!mismatch && !overrun && id === 2) return unavailable();
    const { model, max_output_tokens: cap } = JSON.parse(options.body);
    const inputTokens = overrun === 'campaign' && id === 1 ? 4_000_001 : 9;
    const outputTokens = overrun === 'cap' && id === 1 ? cap + 1 : 7;
    const output = [{ id: `msg_${id}`, type: 'message', role: 'assistant', status: 'completed',
      content: [{ type: 'output_text', text: !mismatch && !overrun && id === 1 ? ' ' : reply, annotations: [] }] }];
    const reportedModel = mismatch && id === 1 ? 'gpt-6-luna' : model;
    return Response.json({ id: `resp_${id}`, model: reportedModel, object: 'response', created_at: 0, status: 'completed', output,
      usage: { input_tokens: inputTokens, output_tokens: outputTokens, total_tokens: inputTokens + outputTokens,
        input_tokens_details: { cached_tokens: 0 }, output_tokens_details: { reasoning_tokens: 0 } } });
  }
  assert.equal(url.origin, 'http://127.0.0.1:2000');
  if (url.pathname === '/eve/v1/session') {
    const id = ++sequence;
    if (id === 2) return unavailable();
    return Response.json({ ok: true, status: 'accepted', sessionId: `session_${id}`, deliveryId: `delivery_${id}` }, { status: 202 });
  }
  const match = url.pathname.match(/^\/eve\/v1\/session\/session_(\d+)\/stream$/);
  assert.ok(match, `Unexpected fixture request to ${url.pathname}`);
  const id = Number(match[1]);
  const deliveryId = `delivery_${id}`, turnId = `turn_${id}`, runId = `run_${id}`, partId = `part_${id}`;
  const facts = [
    { type: 'delivery.admitted', data: { deliveryId } },
    { type: 'turn.started', data: { turnId, cause: { deliveryId }, follows: null } },
    { type: 'delivery.consumed', data: { deliveryId, turnId, parts: [] } },
    { type: 'model.requested', data: { runId, owner: { turnId } } },
    { type: 'model.started', data: { modelId: 'google/gemini-2.5-flash', runId, attempt: 0 } },
    { type: 'usage.recorded', data: { owner: { runId }, kind: 'model', usage } },
    { type: 'model.settled', data: { runId, outcome: 'completed', finishReason: 'stop' } },
    { type: 'content.completed', data: { partId, kind: 'text', phase: 'reply', value: id === 1 ? ' ' : reply } },
    { type: 'turn.settled', data: { turnId, outcome: 'completed', reply: [partId] } },
    { type: 'delivery.settled', data: { deliveryId, outcome: 'handled', turnId } },
  ];
  return new Response(`${JSON.stringify({ at: '2026-11-18T00:00:00.000Z', facts })}\n`, { headers: { 'x-eve-stream-version': '27' } });
};
