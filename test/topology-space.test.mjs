import assert from 'node:assert/strict';
import { test } from 'node:test';
import { seal } from '../src/graph-contract.mjs';
import { grade, makeCorpus } from '../src/graph-corpus.mjs';
import { executeGraph, replayGraph } from '../src/graph-engine.mjs';
import { fixtureDriver } from '../src/graph-fixtures.mjs';
import { makeChallenge } from '../src/topology-challenge.mjs';
import { admitDesign, compileTopology, enumerateTopologies, topology } from '../src/topology-space.mjs';

test('census has exactly one representative per relabeling with both DAG and cyclic coverage', () => {
  const all = enumerateTopologies();
  assert.deepEqual([1, 2, 3, 4, 5].map(size => all.filter(shape => shape.size === size).length), [1, 3, 16, 218, 302]);
  assert.equal(new Set(all.map(shape => shape.id)).size, 540);
  assert.equal(all.filter(shape => shape.cyclic).length, 198);
  assert.deepEqual(topology(4, [[0, 1], [1, 2], [2, 0]]), topology(4, [[3, 2], [2, 1], [1, 3]]));
});

test('designer admits new adjacency, applies role policy, and rejects arbitrary or unbounded operations', () => {
  const design = admitDesign(['n:3', 'edges:0>1,1>0,1>2', 'roles:specialized', 'visibility:partitioned', 'skills:role', 'memory:board']);
  assert.equal(design.shape.cyclic, true);
  assert.equal(design.graph.nodes.filter(node => node.kind === 'agent').length, 6);
  assert.equal(design.graph.nodes.filter(node => node.board === 'write').length, 6);
  assert(design.graph.nodes.some(node => node.scopes.length === 2 && node.skills.length === 1));
  for (const payload of [
    ['n:2', 'edges:0>0'], ['n:2', 'edges:0>1,0>1'], ['n:2', 'edges:0>2'],
    ['n:3', 'edges:0>1', 'tool:run'], ['n:3', 'edges:0>1', 'n:2'],
    ['n:4', 'edges:0>1,1>0', 'rounds:3'], ['n:3', 'edges:0>1', 'memory:arbitrary'],
  ]) assert.throws(() => admitDesign(payload));
});

test('new cyclic graph executes finite rounds and replays with the same actual edges', async () => {
  const shape = topology(2, [[0, 1], [1, 0]]);
  const graph = seal(compileTopology(shape, { rounds: 3, memory: 'private' }));
  const task = makeCorpus().tasks[0];
  const trial = seal({ id: 'test-feedback', task, taskSha256: task.sha256, architectureSha256: graph.sha256,
    repetition: 0, level: 'full', requestCapMicrousd: 0, episodeCapMicrousd: 0 });
  const trace = await executeGraph(graph, trial, fixtureDriver('perfect'));
  assert.equal(trace.result.grade.success, true);
  assert.equal(trace.result.calls, 6);
  assert.equal(trace.actual.filter(edge => edge.from.startsWith('agent') && edge.to.startsWith('agent')).length, 8);
  assert.equal((await replayGraph(graph, trial, trace)).sha256, trace.sha256);
});

test('challenge templates are disjoint from design tasks and accept the frozen oracle in each stratum', () => {
  const designFamilies = new Set(makeCorpus().tasks.map(task => task.source));
  const holdout = makeChallenge();
  assert.equal(holdout.tasks.length, 6);
  for (const task of holdout.tasks) {
    assert(!designFamilies.has(task.source));
    assert.equal(task.split, 'holdout');
    assert.equal(grade(task, { proposal: task.expected, confidence: 1 }).success, true);
    assert.equal(grade(task, { proposal: [], confidence: 1 }).success, false);
  }
});
