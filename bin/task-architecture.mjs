import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import { parseArgs } from 'node:util';
import { solveDpop, solveMaxSum } from '../src/distributed-optimization.mjs';
import { fixtureDriver } from '../src/graph-fixtures.mjs';
import { executeTaskPlan, validateTaskPlan } from '../src/task-plan.mjs';

const { values, positionals: [operation] } = parseArgs({ allowPositionals: true, options: {
  input: { type: 'string' }, out: { type: 'string' }, evidence: { type: 'string' },
} });
const load = async path => JSON.parse(await readFile(path, 'utf8'));
if (!values.input || !['compile', 'run', 'replay'].includes(operation)) throw new Error('Use compile, run, or replay with --input. Replay also takes --evidence.');
const { authority, plan, task, patches = {} } = await load(values.input);
const compiled = validateTaskPlan(plan, authority);
const sealedOperators = new Map([['dpop', solveDpop], ['max-sum', solveMaxSum]].map(([id, solve]) => [id, {
  version: 'v1', run: ({ input }) => solve(input), replay: ({ input }) => solve(input),
}]));
let result;
if (operation === 'compile') result = { planSha256: plan.sha256, requestCeiling: compiled.requests, graphs: Object.fromEntries(compiled.graphs) };
else {
  assert(task, 'A sealed benchmark task is required');
  if (operation === 'replay') assert(values.evidence, 'Provide --evidence');
  result = await executeTaskPlan(plan, { authority, modelTask: task, makeDriver: () => fixtureDriver(),
    propose: ({ checkpoint }) => patches[checkpoint] ?? null, operators: sealedOperators,
    ...(operation === 'replay' ? { replay: await load(values.evidence) } : {}) });
}
const output = JSON.stringify(result, null, 2) + '\n';
if (values.out) await writeFile(values.out, output, { flag: 'wx', mode: 0o600 });
else process.stdout.write(output);
