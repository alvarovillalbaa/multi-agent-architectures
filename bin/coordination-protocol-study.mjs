import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { agreeByzantine, fixtureMembers } from '../src/byzantine-agreement.mjs';
import { signWorkflowCommand } from '../src/durable-coordination.mjs';
import { exhaustiveOptimum, scoreAssignment, solveDpop, solveMaxSum } from '../src/distributed-optimization.mjs';
import { digest, seal, unseal } from '../src/graph-contract.mjs';

const [action, out] = process.argv.slice(2);
if (!out || !['run', 'verify'].includes(action)) throw new Error('Usage: node bin/coordination-protocol-study.mjs run|verify <existing archive directory>');
const json = value => JSON.stringify(value, null, 2) + '\n';
const read = async file => JSON.parse(await readFile(join(out, file), 'utf8'));
const save = (file, contents) => writeFile(join(out, file), contents, { flag: 'wx', mode: 0o600 });
const archive = [];

function fixture(seed, width, topology) {
  let state = seed;
  const draw = limit => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) >>> 12) % limit;
  const ids = Array.from({ length: width }, (_, index) => `a${index}`);
  const target = ids.map(() => draw(3));
  const links = [];
  for (let to = 1; to < width; to++) if (topology !== 'two-components' || to !== Math.ceil(width / 2)) links.push([topology === 'tree' ? draw(to) : to - 1, to]);
  if (topology === 'loopy') links.push([0, width - 1], [1, width - 1], [0, 2]);
  const factors = [...new Map(links.map(([a, b]) => [`${a}/${b}`, [a, b]])).values()];
  return {
    agents: ids.map(id => ({ id, utility: Array.from({ length: 3 }, () => draw(13) - 5) })),
    constraints: factors.map(([a, b]) => ({ a: ids[a], b: ids[b], utility: [0, 1, 2].map(x => [0, 1, 2].map(y =>
      (x !== target[a] || y !== target[b]) && draw(5) === 0 ? null : draw(21) - 12)) })),
  };
}

const optimization = [];
for (const topology of ['tree', 'loopy', 'two-components']) for (let seed = 0; seed < 32; seed++) {
  const input = fixture(751 + seed * 31, 4 + seed % 4, topology);
  const oracle = exhaustiveOptimum(input);
  const exact = solveDpop(input);
  const approximate = solveMaxSum(input);
  assert.equal(exact.result.status, 'optimal');
  assert.equal(exact.result.utility, oracle.utility);
  assert.equal(scoreAssignment(input, exact.result.assignment), oracle.utility);
  assert(approximate.result.utility === null || approximate.result.utility <= oracle.utility);
  const utility = exact.events.filter(event => event.type === 'utility');
  const stats = { topology, seed, optimum: oracle.utility, utilityPackets: utility.length,
    largestUtilityPacket: Math.max(...utility.map(event => event.table.length)), maxSum: approximate.result.utility,
    stable: approximate.result.stable, rounds: approximate.rounds.length, ties: approximate.result.ties.length };
  optimization.push(stats);
  archive.push({ kind: 'optimization', input, oracle, exact, approximate });
}
const tied = { agents: [{ id: 'a', utility: [0, 0] }, { id: 'b', utility: [0, 0] }], constraints: [
  { a: 'a', b: 'b', utility: [[null, 0], [0, null]] },
] };
const tieExact = solveDpop(tied), tieMaxSum = solveMaxSum(tied);
assert.equal(tieExact.result.utility, 0);
assert.equal(tieMaxSum.result.feasible, false);
const undelivered = solveDpop(tied, { dropUtilityFrom: 'b' });
assert.deepEqual(undelivered.result, { status: 'incomplete', utility: null, assignment: null });
const infeasibleInput = { ...tied, constraints: [{ a: 'a', b: 'b', utility: [[null, null], [null, null]] }] };
const infeasible = solveDpop(infeasibleInput);
assert.equal(infeasible.result.status, 'infeasible');
archive.push({ kind: 'tie', input: tied, exact: tieExact, approximate: tieMaxSum },
  { kind: 'dropped-utility', input: tied, trace: undelivered }, { kind: 'infeasible', input: infeasibleInput, trace: infeasible });

const consensus = [];
const adversaries = ['silent', 'equivocate', 'forge', 'late', 'repeat-signer'];
for (const faultBound of [1, 2]) {
  const ids = Array.from({ length: 3 * faultBound + 1 }, (_, index) => `r${index}`);
  const members = fixtureMembers(ids, `benchmark-f${faultBound}`);
  const configurations = ids.map((_, start) => Array.from({ length: faultBound }, (_, offset) => ids[(start + offset) % ids.length]));
  for (const faults of configurations) for (const adversary of adversaries) for (const unanimous of [false, true]) {
    const proposals = Object.fromEntries(ids.filter(id => !faults.includes(id)).map((id, i) => [id, unanimous || i % 2 ? 'approve' : 'revise']));
    const epoch = `f${faultBound}-${faults.join('-')}-${adversary}-${unanimous}`;
    const scenario = { faults, adversary, faultBound, proposals, epoch };
    const trace = agreeByzantine({ members, ...scenario });
    assert(trace.consistent);
    if (unanimous) assert(trace.decisions.every(row => row.value === 'approve' && row.unanimousHonestThreshold));
    if (adversary === 'equivocate') assert(trace.decisions.every(row => row.delivered.find(item => item.origin === faults[0]).value === null));
    if (['forge', 'late', 'repeat-signer'].includes(adversary)) assert(trace.events.some(event => event.type === 'reject'));
    consensus.push({ epoch, faultBound, adversary, unanimous, decisions: trace.decisions.length, winning: trace.decisions[0].value,
      rejections: trace.events.filter(event => event.type === 'reject').length, authenticatedDeliveries: trace.events.filter(event => event.type === 'accept').length });
    archive.push({ kind: 'agreement', scenario, trace });
  }
}

const durableEntry = fileURLToPath(new URL('./durable-coordination.mjs', import.meta.url));
const users = ['requester', 'risk', 'operations', 'observer'];
const credentials = fixtureMembers(users, 'test-only-workflow-v1');
const participants = users.map(actor => ({ actor, role: actor, publicKey: credentials.get(actor).publicKey
  .export({ format: 'der', type: 'spki' }).toString('base64url') }));

function processRun(file, operation, input, at, crash = false) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [durableEntry, operation, file], { env: {
      WORKFLOW_LOCAL_FIXTURE_TIME: String(at), ...(crash ? { WORKFLOW_LOCAL_FIXTURE_CRASH: 'after-delivery' } : {}),
    } });
    let output = '', error = '';
    child.stdout.on('data', chunk => { output += chunk; });
    child.stderr.on('data', chunk => { error += chunk; });
    child.once('error', reject);
    child.once('close', code => resolve({ code, ...(code === 0 ? { result: JSON.parse(output) } : { error: error.trim() }) }));
    child.stdin.end(JSON.stringify(input));
  });
}

function inputFor(workflow, actor, nonce, base, action) {
  return signWorkflowCommand({ workflow, actor, nonce, base, action }, credentials.get(actor).privateKey);
}

async function durable() {
  const directory = await mkdtemp(join(tmpdir(), 'coordination-durable-'));
  const file = join(directory, 'simulation.sqlite');
  const invoke = async (operation, input, at) => {
    const result = await processRun(file, operation, input, at);
    assert.equal(result.code, 0, result.error);
    return result.result;
  };
  const create = (workflow, deadline) => invoke('create', { workflow, deadline, effect: 'allocate-fixture', participants }, 0);
  const apply = (command, at) => invoke('apply', command, at);
  const inspect = workflow => invoke('view', { workflow }, 99);
  try {
    const workflow = 'durable-two-approvals';
    await create(workflow, 50);
    await apply(inputFor(workflow, 'requester', 'submit', 0, 'submit'), 1);
    const forged = inputFor(workflow, 'observer', 'spoof', 1, 'approve');
    const forgery = await processRun(file, 'apply', { ...forged, actor: 'risk' }, 2);
    assert.equal(forgery.code, 1);
    assert.match(forgery.error, /authorization failed/);
    const unauthorized = await processRun(file, 'apply', forged, 2);
    assert.equal(unauthorized.code, 1);
    assert.match(unauthorized.error, /eligible role/);
    const partial = { workflow };
    const contenders = ['risk', 'operations'].map(actor => inputFor(workflow, actor, `approval-${actor}`, 1, 'approve'));
    const race = await Promise.all(contenders.map(command => processRun(file, 'apply', command, 3)));
    assert.deepEqual(race.map(row => row.code).sort(), [0, 1]);
    assert.match(race.find(row => row.code === 1).error, /version conflict/);
    const approvedIndex = race.findIndex(row => row.code === 0);
    const repeated = await apply(contenders[approvedIndex], 4);
    assert(repeated.replayed);
    assert.equal(repeated.record.sha256, race[approvedIndex].result.record.sha256);
    const revised = inputFor(workflow, contenders[approvedIndex].actor, contenders[approvedIndex].nonce, 2, 'reject');
    assert.match((await processRun(file, 'apply', revised, 4)).error, /idempotency conflict/);
    const before = await inspect(workflow);
    assert.equal(before.state.status, 'pending');
    assert.equal(Object.keys(before.state.approvals).length, 1);
    assert.equal((await invoke('effects', partial, 4)).outbox, null);
    const other = contenders[1 - approvedIndex].actor;
    await apply(inputFor(workflow, other, `second-${other}`, 2, 'approve'), 5);
    const lease = await invoke('claim', { workflow, owner: 'worker-a', ttl: 5 }, 6);
    assert(lease);
    assert.equal(await invoke('claim', { workflow, owner: 'worker-b', ttl: 5 }, 8), null);
    const crashed = await processRun(file, 'deliver', lease, 8, true);
    assert.equal(crashed.code, 53);
    const persisted = await invoke('effects', partial, 9);
    assert.equal(persisted.outbox.ack, 0);
    assert.equal(persisted.delivered.length, 1);
    const reclaimed = await invoke('claim', { workflow, owner: 'worker-b', ttl: 5 }, 12);
    assert.equal(reclaimed.fence, lease.fence + 1);
    assert.match((await processRun(file, 'deliver', lease, 12)).error, /Stale or unknown/);
    const redelivery = await invoke('deliver', reclaimed, 13);
    assert(redelivery.replayed);
    assert.equal(redelivery.record.sha256, persisted.delivered[0].sha256);
    await invoke('acknowledge', reclaimed, 14);
    const settled = await invoke('effects', partial, 15);
    assert.equal(settled.outbox.ack, 1);
    assert.equal(settled.delivered.length, 1);
    assert.equal(await invoke('claim', { workflow, owner: 'worker-c', ttl: 5 }, 20), null);
    const snapshots = [await inspect(workflow)];
    for (const final of ['withdrawn', 'rejected', 'expired']) {
      const name = `durable-${final}`;
      await create(name, 10);
      await apply(inputFor(name, 'requester', 'submit', 0, 'submit'), 1);
      await apply(inputFor(name, 'risk', 'first-vote', 1, 'approve'), 2);
      if (final === 'expired') {
        assert.match((await processRun(file, 'apply', inputFor(name, 'operations', 'late', 2, 'approve'), 10)).error, /deadline elapsed/);
        await invoke('expire', { workflow: name }, 10);
      } else {
        await apply(inputFor(name, final === 'withdrawn' ? 'requester' : 'operations', 'stop', 2,
          final === 'withdrawn' ? 'withdraw' : 'reject'), 3);
      }
      const snapshot = await inspect(name);
      assert.equal(snapshot.state.status, final);
      assert.equal((await invoke('effects', { workflow: name }, 11)).outbox, null);
      snapshots.push(snapshot);
    }
    return seal({ version: 'DurableProcessEvidence/v1', snapshots, contention: race.map(row => row.code).sort(),
      forgedRejected: true, observerRejected: true, idempotencyConflictRejected: true, crashExit: crashed.code,
      lease, reclaimed, persisted, settled, repeatedAcceptedCommand: repeated.record.sha256, lateAndTerminalCannotDispatch: true });
  } finally { await rm(directory, { recursive: true, force: true }); }
}

async function replayDurable(evidence) {
  unseal(evidence);
  const directory = await mkdtemp(join(tmpdir(), 'coordination-verify-'));
  const file = join(directory, 'simulation.sqlite');
  try {
    for (const expected of evidence.snapshots) {
      const { workflow } = expected.definition;
      assert.equal((await processRun(file, 'create', unseal(expected.definition), 0)).code, 0);
      for (const event of expected.history) {
        const observed = await processRun(file, event.command ? 'apply' : 'expire', event.command ?? { workflow }, event.at);
        assert.deepEqual(event.command ? observed.result.record : observed.result, event);
      }
      assert.deepEqual((await processRun(file, 'view', { workflow }, 99)).result, expected);
    }
  } finally { await rm(directory, { recursive: true, force: true }); }
}

const processEvidence = action === 'run' ? await durable() : await read('workflow-process-evidence.json');
await replayDurable(processEvidence);
if (action === 'verify') {
  const fresh = await durable();
  assert.deepEqual(fresh.snapshots.map(row => row.state.status), processEvidence.snapshots.map(row => row.state.status));
  assert.deepEqual(fresh.contention, processEvidence.contention);
  assert.equal(fresh.settled.delivered.length, processEvidence.settled.delivered.length);
}

const paths = ['bin/coordination-protocol-study.mjs', 'bin/durable-coordination.mjs', 'src/distributed-optimization.mjs',
  'src/byzantine-agreement.mjs', 'src/durable-coordination.mjs', 'src/graph-contract.mjs'];
const sources = Object.fromEntries(await Promise.all(paths.map(async path => [path,
  createHash('sha256').update(await readFile(new URL('../' + path, import.meta.url))).digest('hex')])));
const body = gzipSync(archive.map(row => JSON.stringify(row) + '\n').join(''));
const report = seal({ version: 'CoordinationProtocolResults/v1', sources, archiveSha256: createHash('sha256').update(body).digest('hex'),
  optimization, consensus, oracleCases: optimization.length, agreementCases: consensus.length, optimizationAdversarialCases: 3,
  workflowCases: processEvidence.snapshots.length, workflowSha256: processEvidence.sha256, fixtureProviderCalls: 0 });
if (action === 'run') {
  await save('protocol-traces.jsonl.gz', body);
  await save('workflow-process-evidence.json', json(processEvidence));
  await save('protocol-report.json', json(report));
} else {
  assert(body.equals(await readFile(join(out, 'protocol-traces.jsonl.gz'))));
  assert.equal(await readFile(join(out, 'protocol-report.json'), 'utf8'), json(report));
}
console.log(JSON.stringify({ operation: action, oracleCases: report.oracleCases, agreementCases: report.agreementCases,
  workflowCases: report.workflowCases, sha256: report.sha256, inputSha256: digest(paths) }));
