import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { solveDpop, solveMaxSum } from '../src/distributed-optimization.mjs';
import { seal } from '../src/graph-contract.mjs';

const source = 'https://mat.tepper.cmu.edu/COLOR/instances/myciel3.col';
const file = await readFile(new URL('../fixtures/myciel3.col', import.meta.url), 'utf8');
const rows = file.trim().split('\n').map(line => line.split(/\s+/));
const [header] = rows.filter(row => row[0] === 'p');
const [vertices, expectedEdges] = header.slice(2).map(Number);
const edges = rows.filter(row => row[0] === 'e').map(row => row.slice(1).map(Number));
assert.equal(edges.length, expectedEdges);
const node = i => 'v' + i;
const verticesTo = n => Array.from({ length: n }, (_, i) => i + 1);
const free = verticesTo(vertices).slice(2);
const acceptable = (assignment, size) => Object.keys(assignment).length === vertices &&
  verticesTo(vertices).every(i => Number.isInteger(assignment[node(i)]) &&
    assignment[node(i)] >= 0 && assignment[node(i)] < size) &&
  edges.every(([a,b]) => assignment[node(a)] !== assignment[node(b)]);

function conditional(size, a, b) {
  const fixed = { v1: a, v2: b };
  const choices = Array.from({ length: size }, (_, i) => i);
  const utility = choices.map(i => choices.map(j => i === j ? null : 0));
  const instance = {
    agents: free.map(i => ({ id: node(i), utility: choices.map(color =>
      edges.some(([left,right]) => (left === i && fixed[node(right)] === color) ||
        (right === i && fixed[node(left)] === color)) ? null : 0) })),
    constraints: edges.filter(([left,right]) => left > 2 && right > 2)
      .map(([left,right]) => ({ a: node(left), b: node(right), utility })),
  };
  const result = {};
  for (const [algorithm, solve] of Object.entries({ dpop: solveDpop, maxSum: solveMaxSum })) {
    const trace = solve(instance);
    const assignment = trace.result.assignment ? { ...fixed, ...trace.result.assignment } : null;
    const status = trace.result.status ?? (trace.result.feasible ? 'feasible' : 'infeasible-decoding');
    result[algorithm] = { status, valid: Boolean(assignment && acceptable(assignment, size)),
      assignment, traceSha256: trace.sha256 };
  }
  return { fixed, ...result };
}

// Vertices 1 and 2 are adjacent. Enumerating their distinct colors preserves
// the original problem while keeping each solver subproblem within nine variables.
const trials = [2,3,4].map(size => {
  const runs = verticesTo(size).flatMap(a => verticesTo(size).filter(b => a !== b).map(b => conditional(size,a-1,b-1)));
  return { colors: size, dpopFeasible: runs.some(run => run.dpop.valid),
    maxSumFeasible: runs.some(run => run.maxSum.valid), subproblems: runs };
});
assert.deepEqual(trials.map(trial => trial.dpopFeasible), [false,false,true]);
console.log(JSON.stringify(seal({ version: 'PublicColoringStudy/v1', source, vertices, edges: expectedEdges, trials }), null, 2));
