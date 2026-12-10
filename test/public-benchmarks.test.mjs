import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { applyPushBatch, pushOptions, solveBoxoban } from '../src/boxoban-reference.mjs';
import { benchmarkOracle, benchmarkTask, boxoban, gradeBenchmark } from '../src/public-benchmarks.mjs';
import { pickRows } from '../src/public-study.mjs';
import { scorePublicAnswer } from '../src/public-score-v2.mjs';
import { Ledger } from '../src/graph-ledger.mjs';
import { liveRunner } from '../src/graph-live.mjs';

const data = JSON.parse(await readFile(new URL('../fixtures/public-benchmarks-v1.json', import.meta.url), 'utf8'));

test('public benchmark cohorts are disjoint and never carry the answer into the actor task', () => {
  const cohorts = ['pilot', 'breadth', 'main'].map(key => pickRows(data.rows, key));
  assert.deepEqual(cohorts.map(rows => rows.length), [8, 8, 32]);
  const ids = cohorts.flat().map(row => row.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const row of data.rows.filter(record => record.suite !== 'boxoban')) {
    const task = benchmarkTask(row);
    assert.deepEqual(Object.keys(task.state.public), ['question']);
    assert.equal(gradeBenchmark(row, benchmarkOracle(row)).success, true);
    assert.equal(gradeBenchmark(row, { proposal: ['answer:INVALID'], confidence: 1 }).success, false);
  }
});

test('Boxoban grades the entire legal trace and refuses a move into a wall', () => {
  const row = data.rows.find(record => record.id === 'boxoban-hard-5');
  const reference = solveBoxoban(row.board);
  assert.equal(reference.moves.length, 122);
  assert.equal(reference.pushes, 21);
  assert.equal(gradeBenchmark(row, benchmarkOracle(row, reference.moves)).success, true);
  const invalid = boxoban(row.board, 'L');
  assert.equal(invalid.accepted, 0);
  assert.equal(invalid.blocked, 'L');
  assert.equal(gradeBenchmark(row, benchmarkOracle(row, 'L' + reference.moves)).success, false);
});

test('push commands preserve legal prefixes and report the exact next state', () => {
  const row = data.rows.find(record => record.id === 'boxoban-medium-7');
  const [first] = pushOptions(row.board);
  assert(first);
  const result = applyPushBatch(row.board, [first.command, 'push:99,99,U']);
  const single = boxoban(row.board, first.moves);
  assert.deepEqual(result.state, single.state);
  assert.equal(result.moves, first.moves);
  assert.equal(result.rejected, 'push:99,99,U');
  assert.equal(result.pushes, 1);
});

test('ordering regrade accepts explicit equivalent choices without accepting ambiguous output', () => {
  const row = { suite: 'ordering', answer: '(D)', question: 'Options:\n(A) one\n(D) four' };
  const score = (...proposal) => scorePublicAnswer(row, { proposal });
  assert(score('answer: D').success);
  assert(score('answer: (D) four').success);
  assert(score('(D)').success);
  assert(!score('answer:(A)').success);
  assert(!score('answer:(D) one').valid);
  assert(!score('answer:A or D').valid);
  assert(!score('answer:A','answer:D').valid);
});

test('a Decisions receipt uses the provider request ID when its response has no ID', async () => {
  const priorKey = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'test-fixture';
  const ledger = new Ledger(':memory:');
  try {
    const now = new Date().toISOString();
    ledger.bind('decisions-fixture', { total: 10_000, openai: 10_000, gateway: 0, offline: 0 });
    assert(ledger.claim({ id: 'trial', cycle: 'decisions-fixture', provider: 'openai',
      phase: 'exploration', plan: 'plan', cap: 10_000, started: now }));
    const run = liveRunner(ledger, { provider: 'openai', model: 'gpt-6-luna', outputTokens: 1024, id: 'trial' },
      async target => {
        assert.equal(String(target), 'https://api.openai.com/v1/decisions');
        return Response.json({ model: 'gpt-6-luna', answers: [{ type: 'choice', choice: 'group' }], usage: { input_tokens: 17 } },
          { headers: { 'x-request-id': 'req-fixture' } });
      });
    const observed = await run({ node: { id: 'choose', kind: 'decision', policy: 'decisions', action: 'route', choices: ['solo','group'] },
      request: { id: 'trial/choose/1/1', facts: {}, messages: [] } });
    assert.equal(observed.choice.key, 'group');
    const receipt = ledger.calls('plan')[0];
    assert.equal(receipt.status, 'estimated');
    assert.equal(receipt.response_id, 'decision-request:req-fixture');
    assert.equal(receipt.actual, 2);
  } finally {
    ledger.close();
    if (priorKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = priorKey;
  }
});
