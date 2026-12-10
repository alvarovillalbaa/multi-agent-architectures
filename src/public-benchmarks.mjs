import { digest, seal } from './graph-contract.mjs';

const directions = { U: [-1, 0], R: [0, 1], D: [1, 0], L: [0, -1] };

export function boxoban(board, moves) {
  const cells = board.join('');
  const width = board[0].length;
  const step = (p, move) => {
    const [dy, dx] = directions[move];
    const row = Math.floor(p / width) + dy, column = p % width + dx;
    return row < 0 || column < 0 || row >= board.length || column >= width ? -1 : row * width + column;
  };
  const boxes = new Set(), goals = new Set();
  let player = cells.search(/[@+]/), pushes = 0, accepted = 0, blocked = null;
  for (let i = 0; i < cells.length; i++) {
    if ('$*'.includes(cells[i])) boxes.add(i);
    if ('.*+'.includes(cells[i])) goals.add(i);
  }
  const wall = p => p < 0 || cells[p] === '#';
  for (const move of moves) {
    const next = Object.hasOwn(directions, move) ? step(player, move) : -1;
    if (wall(next)) { blocked = move; break; }
    if (boxes.has(next)) {
      const after = step(next, move);
      if (wall(after) || boxes.has(after)) { blocked = move; break; }
      boxes.delete(next);
      boxes.add(after);
      pushes++;
    }
    player = next;
    accepted++;
  }
  const targets = [...goals].filter(p => boxes.has(p)).length;
  const state = board.map((row, y) => [...row].map((cell, x) => {
    const p = y * width + x;
    return p === player ? (goals.has(p) ? '+' : '@') : boxes.has(p) ? (goals.has(p) ? '*' : '$') :
      goals.has(p) ? '.' : cell === '#' ? '#' : ' ';
  }).join(''));
  return { solved: blocked === null && targets === goals.size, accepted, blocked, pushes, targets, state };
}

const answerPrefix = 'answer:';
const actionPrefix = 'moves:';
const prefixed = (picks, prefix) => picks.length && picks.every(pick => typeof pick === 'string' && pick.startsWith(prefix)) ?
  picks.map(pick => pick.slice(prefix.length)).join('') : null;
const grid = /^\d{1,30}(?:\/\d{1,30}){0,29}$/;
const boxPrompt = 'Solve the Sokoban board. # wall, space floor, @ player, $ box, . target, * box on target, + player on target. Move one square with U,R,D,L. Only push a single box into free space. Put all four boxes on targets. Submit movement strings in order, each prefixed moves: and containing at most 70 letters. A wall collision or invalid push ends execution.';

export function benchmarkQuestion(row) {
  if (row.suite === 'arc') return [
    'Infer the transformation between the example grids and apply it to the test input. Digits are cells and / separates rows.',
    ...row.training.map(([input, output], i) => `Example ${i + 1}  ${input} -> ${output}`),
    `Test input  ${row.test}`,
    'Return the complete output grid only. Split its compact digits and slashes into chunks of at most 70 characters. Each proposal string must begin with answer:. Chunks are concatenated without spaces.',
  ].join('\n');
  if (row.suite === 'boxoban') return boxPrompt + '\n' + row.board.join('\n');
  return row.question + '\nReturn exactly one proposal string beginning with answer: followed by the exact choice or integer.';
}

export function gradeBenchmark(row, answer) {
  const picks = answer?.proposal ?? [];
  if (row.suite === 'boxoban') {
    const moves = prefixed(picks, actionPrefix);
    const valid = moves !== null && /^[URDL]{1,250}$/.test(moves);
    const replay = boxoban(row.board, valid ? moves : '');
    return { success: valid && replay.solved, valid, length: valid ? moves.length : 0, ...replay };
  }
  const value = prefixed(picks, answerPrefix);
  const valid = value !== null && (row.suite === 'arc' ? grid.test(value) :
    picks.length === 1 && (row.suite === 'arithmetic' ? /^-?\d+$/.test(value.trim()) : /^\([A-G]\)$/.test(value.trim())));
  return { success: valid && value.trim() === row.answer, valid };
}

export function benchmarkTask(row, question = benchmarkQuestion(row)) {
  // The graph runtime still requires its legacy judge envelope. Only the
  // external benchmark grader scores this task. Its answer stays out of the envelope.
  return seal({ id: digest(question), stratum: 'judge',
    factors: { parallel: row.suite === 'arc', conflict: row.suite === 'ordering', recovery: row.suite === 'boxoban' },
    state: { public: { question }, left: { records: [{ id: 'legacy', source: true, answer: true, required: true, critical: false }] },
      right: { records: [] } }, tools: ['facts', 'check-format'] });
}

export function benchmarkOracle(row, moves) {
  const answer = row.suite === 'boxoban' ? moves : row.answer;
  return { proposal: answer.match(/.{1,70}/g).map(chunk => (row.suite === 'boxoban' ? actionPrefix : answerPrefix) + chunk),
    confidence: 1 };
}
