import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { applyPushBatch, pushOptions, solveBoxoban } from '../src/boxoban-reference.mjs';
import { benchmarkTask, boxoban } from '../src/public-benchmarks.mjs';
import { digest, seal, unseal } from '../src/graph-contract.mjs';
import { realtimeDriver } from '../src/graph-engine.mjs';
import { Ledger } from '../src/graph-ledger.mjs';
import { inputLimit, inspectProvider, liveRunner, models, quote } from '../src/graph-live.mjs';
import { createTaskPlan, executeTaskPlan, taskAuthority } from '../src/task-plan.mjs';
import { fromModelActions } from '../src/task-plan-design.mjs';

const { values, positionals: [operation] } = parseArgs({ allowPositionals: true, options: {
  out: { type: 'string' }, ledger: { type: 'string' }, live: { type: 'boolean' }, extended: { type: 'boolean' },
} });
assert(values.out, 'Provide --out');
const out = values.out;
const read = async file => JSON.parse(await readFile(file, 'utf8'));
const write = (file, value) => writeFile(join(out, file), JSON.stringify(value, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
const provider = 'openai', model = models.openai[0], outputTokens = 1536, calls = 8;
const priorCycle = 'public-boxoban-checkpoints-openai-2026-12-04';
const extendedCycle = 'public-boxoban-checkpoints-v2-openai-2026-12-04';
const phase = 'exploration';
const requestCapMicrousd = quote(provider, model, inputLimit, outputTokens, true);
const authority = taskAuthority({ revisionLimit: 7, phaseLimit: 16, requestLimit: calls, scopes: ['public'],
  tools: [], skills: [], operators: { 'boxoban-step': 'v1' } });
const solo = ['task:solver:solve', 'brief:solver:Plan legal pushes toward four occupied targets'];
const team = ['task:planner:solve', 'task:checker:review', 'needs:planner>checker',
  'brief:planner:Plan a batch of pushes; preserve future access',
  'brief:checker:Return the best complete batch of legal pushes'];
const rowIds = ['boxoban-medium-7', 'boxoban-medium-2', 'boxoban-medium-6', 'boxoban-hard-4', 'boxoban-hard-0', 'boxoban-hard-5'];
const extendedRows = ['boxoban-medium-3', 'boxoban-medium-4', 'boxoban-medium-8', 'boxoban-unfiltered-0',
  'boxoban-unfiltered-3', 'boxoban-unfiltered-5', 'boxoban-hard-3', 'boxoban-hard-6', 'boxoban-hard-7'];
const studyArms = ['solo', 'delegated', 'adaptive'];
const now = () => new Date().toISOString();

function staticInstructions(board) {
  return ['Solve Sokoban. Coordinates are one-based (row,column). # wall, space floor, @ player, $ box, . target, * box on target, + player on target.',
    'Use the most recent checkpoint board if provided, plus its available push options. The executor walks to the correct side automatically.',
    'Return one to six consecutive push:r,c,D commands in proposal, where D is U,R,D,L. Only the first command must be legal from the current board; each later command uses the result of the previous push.',
    'Keep boxes movable until they reach targets. The executor checks each push in sequence, stops on the first invalid command, and reports the resulting public state.',
    'You may move boxes off targets if needed. Return actions only, no commentary.',
    'Initial board:\n' + board.join('\n'), 'Initial available pushes: ' + pushOptions(board).map(o => o.command).join(' ')].join('\n');
}

function turn(index, commands, board, previous) {
  const stage = `plan-${index}`;
  const authored = fromModelActions(commands, stage, { publicOnly: true, requireBriefs: true });
  const graph = { ...authored, inputs: previous ? authored.tasks.filter(node => node.kind === 'agent').map(node =>
    ({ phase: previous, task: node.id, projection: 'value' })) : [] };
  const simulation = { id: `check-${index}`, kind: 'operation', operator: 'boxoban-step', version: 'v1',
    references: [stage, ...(previous ? [previous] : [])], input: { stage, previous, board, index },
    checkpoint: true, outputScopes: ['public'] };
  return [graph, simulation];
}

function advance({ artifacts, input }) {
  const prior = input.previous ? artifacts[input.previous].value : null;
  const board = prior?.board ?? input.board;
  const proposed = artifacts[input.stage].proposal?.proposal ?? [];
  const outcome = applyPushBatch(board, proposed.slice(0, 6));
  const history = [...(prior?.recent ?? []), digest(board)].slice(-4);
  return { turn: input.index, board: outcome.state, solved: boxoban(outcome.state, '').solved,
    targets: outcome.targets, acceptedMoves: outcome.moves, acceptedPushes: outcome.pushes,
    rejected: outcome.rejected ?? (proposed.length ? null : 'no-plan'),
    repeated: history.includes(digest(outcome.state)), recent: history,
    choices: pushOptions(outcome.state).map(option => option.command) };
}
const operators = new Map([['boxoban-step', { version: 'v1', run: advance, replay: advance }]]);

function setup(trial) {
  const initial = createTaskPlan({ id: 'public-boxoban', phases: turn(1, trial.arm === 'delegated' ? team : solo, trial.row.board, null) }, authority);
  const modelTask = benchmarkTask(trial.row, staticInstructions(trial.row.board));
  return { initial, modelTask };
}

function canonicalTaskNames(commands) {
  const normalize = name => name.replaceAll('_', '-');
  return commands.map(line => {
    const name = /^(task|brief):([a-z][a-z0-9_-]*):(.*)$/.exec(line);
    if (name) return `${name[1]}:${normalize(name[2])}:${name[3]}`;
    const link = /^needs:([a-z][a-z0-9_-]*)>([a-z][a-z0-9_-]*)$/.exec(line);
    return link ? `needs:${normalize(link[1])}>${normalize(link[2])}` : line;
  });
}

function outcome(row, run) {
  const turns = run.history.filter(entry => entry.evidence.turn).map(entry => entry.evidence);
  const moves = turns.map(item => item.acceptedMoves).join('');
  const replay = boxoban(row.board, moves);
  assert(replay.blocked === null, 'The independently replayed movement sequence is invalid');
  if (turns.length) assert.deepEqual(replay.state, turns.at(-1).board);
  return { success: replay.solved, acceptedMoves: replay.accepted, acceptedPushes: replay.pushes,
    targets: replay.targets, turns: turns.length, rejectedBatches: turns.filter(item => item.rejected).length,
    revisions: run.revisions, traceSha256: run.sha256 };
}

async function episode(trial, ledger, extended) {
  const { initial, modelTask } = setup(trial);
  const modelCall = liveRunner(ledger, trial);
  const authored = [], failures = [];
  let spent = trial.arm === 'delegated' ? 2 : 1;
  let graphCommands = trial.arm === 'delegated' ? team : solo;
  const run = await executeTaskPlan(initial, { authority, modelTask, runId: trial.id, operators, requestCapMicrousd,
    makeDriver: () => realtimeDriver(async context => {
      try { return await modelCall(context); }
      catch (error) {
        failures.push({ request: context.request.id, reason: error.benchmarkReason ?? error.name });
        return { answer: { proposal: [], confidence: 0 } };
      }
    }),
    propose: async checkpoint => {
      const state = checkpoint.artifact.value;
      if (state.solved || spent >= calls) return null;
      if (trial.arm === 'adaptive' && !authored.length && (state.repeated || state.rejected || state.turn === 2)) {
        const node = { id: 'author', kind: 'agent', action: 'solve', scopes: ['public'] };
        const authorQuestion = ['Create an architecture for the next turn of a Sokoban solver whose latest plan needs further work.',
          'Use exactly two worker task commands in proposal with names that describe what they do. Use task:name:solve or task:name:review.',
          'Add one needs:name1>name2 dependency. Add brief:name:instruction of up to 60 characters for each worker.',
          'The final worker must return up to six legal push commands. Return only architecture commands.',
          ...(extended ? ['Use hyphens in names, for example task:plan-pushes:solve and needs:plan-pushes>check-pushes.'] : []),
          'Board:\n' + state.board.join('\n'), 'Rejected: ' + state.rejected, 'Boxes on targets: ' + state.targets].join('\n');
        const request = { id: trial.id + '/author/1/1', facts: { public: { question: authorQuestion } }, tools: [],
          skills: [], role: 'author', prompt: 'uniform', messages: [], history: [], board: [], remaining: { calls: calls - spent } };
        let proposal = [], commands = [], admitted = false;
        spent++;
        try {
          proposal = (await modelCall({ node, request, task: modelTask, signal: AbortSignal.timeout(55000) })).answer.proposal;
          commands = extended ? canonicalTaskNames(proposal) : proposal;
          const draft = turn(state.turn + 1, commands, trial.row.board, checkpoint.checkpoint)[0];
          admitted = draft.tasks.filter(task => task.kind === 'agent').length === 2;
        } catch { /* Continue with the fixed graph and retain the authoring outcome. */ }
        authored.push({ turn: state.turn, proposal, admitted, ...(extended ? { commands } : {}) });
        if (admitted) graphCommands = commands;
      }
      if (calls - spent < (graphCommands === solo ? 1 : 2)) return null;
      const [graph, sim] = turn(state.turn + 1, graphCommands, trial.row.board, checkpoint.checkpoint);
      spent += graph.tasks.filter(task => task.kind === 'agent').length;
      return { version: 'TaskPlanPatch/v1', baseSha256: checkpoint.baseSha256, checkpoint: checkpoint.checkpoint, operations: [
        { op: 'insert-phase', after: checkpoint.checkpoint, phase: graph }, { op: 'insert-phase', after: graph.id, phase: sim }] };
    } });
  return seal({ id: trial.id, arm: trial.arm, row: trial.row.id, authored, failures, outcome: outcome(trial.row, run), run });
}

if (operation === 'design') {
  const fixture = await read('fixtures/public-benchmarks-v1.json');
  const extended = values.extended === true;
  const cycle = extended ? extendedCycle : priorCycle;
  const rows = (extended ? extendedRows : rowIds).map(id => fixture.rows.find(row => row.id === id));
  const references = rows.map(row => {
    const solved = solveBoxoban(row.board);
    assert(solved.moves && solved.moves.length >= 28 && boxoban(row.board, solved.moves).solved);
    return { row: row.id, ...solved };
  });
  const trials = rows.flatMap(row => studyArms.map(arm => seal({ version: 'BoxobanTrial/v1', id: digest([cycle,row.id,arm]),
    rowId: row.id, row, task: { stratum: 'boxoban' }, arm, provider, model, outputTokens })));
  const plan = seal({ version: 'BoxobanCheckpointStudy/v1', provider, model, cycle, phase, references, trials,
    ...(extended ? { extended } : {}) });
  await mkdir(out, { recursive: true, mode: 0o700 });
  await write('plan.json', plan);
  console.log(JSON.stringify({ plan: plan.sha256, trials: plan.trials.length, witnessLengths: references.map(ref => ref.moves.length) }));
} else if (operation === 'run') {
  assert(values.live && values.ledger);
  const plan = await read(join(out, 'plan.json'));
  unseal(plan);
  const { cycle } = plan;
  assert(cycle === (plan.extended ? extendedCycle : priorCycle));
  assert((await inspectProvider(provider, model)).accessible);
  const ledger = new Ledger(values.ledger);
  try {
    const limit = plan.extended ? 8_000_000 : 10_000_000;
    ledger.bind(cycle, { total: limit, gateway: 0, openai: limit, offline: 0 });
    const prior = new Set(ledger.rows(plan.sha256).map(row => row.id));
    const queue = plan.trials.filter(trial => !prior.has(trial.id));
    const workers = Array.from({ length: 5 }, async () => {
      while (queue.length) {
        const trial = queue.shift();
        if (!ledger.claim({ id: trial.id, cycle, phase, provider, plan: plan.sha256, cap: calls * requestCapMicrousd, started: now() })) continue;
        const result = await episode(trial, ledger, plan.extended === true);
        ledger.finish(trial.id, result, now());
        console.log(JSON.stringify({ row: trial.rowId, arm: trial.arm, ...result.outcome }));
      }
    });
    const outcomes = await Promise.allSettled(workers);
    const results = ledger.rows(plan.sha256).filter(row => row.ended).map(row => JSON.parse(row.trace));
    await write('results.json', results);
    const receipts = ledger.calls(plan.sha256);
    await write('receipts.json', receipts);
    console.log(JSON.stringify({ trials: results.length, requests: receipts.length, costMicrousd: receipts.reduce((sum,row) => sum + (row.actual ?? 0), 0) }));
    for (const failed of outcomes.filter(item => item.status === 'rejected')) console.error(String(failed.reason));
    if (outcomes.some(item => item.status === 'rejected')) process.exitCode = 1;
  } finally { ledger.close(); }
} else if (operation === 'replay') {
  const plan = await read(join(out, 'plan.json'));
  unseal(plan);
  const results = await read(join(out, 'results.json'));
  const receipts = await read(join(out, 'receipts.json'));
  assert.equal(new Set(results.map(result => result.id)).size, results.length);
  for (const result of results) {
    unseal(result);
    const trial = plan.trials.find(record => record.id === result.id);
    const { initial, modelTask } = setup(trial);
    const run = await executeTaskPlan(initial, { authority, modelTask, runId: trial.id, operators, requestCapMicrousd, replay: result.run });
    assert.deepEqual(outcome(trial.row, run), result.outcome);
    assert(receipts.filter(receipt => receipt.trial === trial.id).length <= calls);
    for (const authored of result.authored.filter(item => item.admitted)) {
      if (plan.extended) assert.deepEqual(authored.commands, canonicalTaskNames(authored.proposal));
      const phase = turn(authored.turn + 1, authored.commands ?? authored.proposal, trial.row.board, 'check-' + authored.turn)[0];
      const patch = run.history.find(entry => entry.patch?.admitted && entry.patch.candidate.operations[0].phase.id === phase.id);
      if (patch) assert.deepEqual(patch.patch.candidate.operations[0].phase, phase);
    }
  }
  console.log(JSON.stringify({ trials: results.length, replayed: digest(results) }));
} else throw new Error('Use design, run, or replay');
