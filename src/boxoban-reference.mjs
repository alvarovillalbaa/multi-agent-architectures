import { boxoban } from './public-benchmarks.mjs';

const directions = ['U', 'R', 'D', 'L'];
const point = (index, width) => [Math.floor(index / width) + 1, index % width + 1];

function positions(board) {
  const cells = board.join(''), width = board[0].length;
  const delta = [-width, 1, width, -1];
  const step = (index, direction) => {
    const to = index + delta[direction];
    if (to < 0 || to >= cells.length || cells[to] === '#' ||
        (direction % 2 && Math.floor(index / width) !== Math.floor(to / width))) return -1;
    return to;
  };
  const boxes = [], targets = [];
  for (let i = 0; i < cells.length; i++) {
    if ('$*'.includes(cells[i])) boxes.push(i);
    if ('.*+'.includes(cells[i])) targets.push(i);
  }
  return { player: cells.search(/[@+]/), step, boxes, targets, width };
}

function walking(start, blocked, step) {
  const paths = new Map([[start, '']]);
  const seen = [start];
  for (const index of seen) for (let dir = 0; dir < directions.length; dir++) {
    const next = step(index, dir);
    if (next < 0 || blocked.has(next) || paths.has(next)) continue;
    paths.set(next, paths.get(index) + directions[dir]);
    seen.push(next);
  }
  return paths;
}

function pushes(boxes, player, step) {
  const blocked = new Set(boxes);
  const paths = walking(player, blocked, step);
  return { paths, choices: boxes.flatMap((box, i) => directions.flatMap((letter, dir) => {
    const stance = step(box, (dir + 2) % 4), destination = step(box, dir);
    if (destination < 0 || blocked.has(destination) || !paths.has(stance)) return [];
    return [{ box, destination, i, letter, moves: paths.get(stance) + letter }];
  })) };
}

function reachableTargets(targets, step) {
  const reachable = new Set(targets);
  const queue = [...targets];
  for (const index of queue) for (let dir = 0; dir < directions.length; dir++) {
    const previous = step(index, dir);
    if (previous < 0 || step(previous, dir) < 0 || reachable.has(previous)) continue;
    reachable.add(previous);
    queue.push(previous);
  }
  return reachable;
}

export function solveBoxoban(board, stateLimit = 80000) {
  const { player, step, boxes, targets } = positions(board);
  const liveCells = reachableTargets(targets, step);
  const goal = targets.join(',');
  const states = [{ player, boxes, previous: -1, moves: '' }];
  const seen = new Set();
  for (let i = 0; i < states.length && seen.size < stateLimit; i++) {
    const state = states[i];
    const key = state.boxes.join(',');
    if (key === goal) {
      const path = [];
      for (let p = i; p !== -1; p = states[p].previous) path.push(states[p].moves);
      return { moves: path.reverse().join(''), pushes: path.length - 1, explored: seen.size };
    }
    const { paths, choices } = pushes(state.boxes, state.player, step);
    const positionKey = key + '/' + Math.min(...paths.keys());
    if (seen.has(positionKey)) continue;
    seen.add(positionKey);
    for (const choice of choices) {
      if (!liveCells.has(choice.destination)) continue;
      const next = state.boxes.map((old,j) => j === choice.i ? choice.destination : old).sort((a,b) => a - b);
      states.push({ player: choice.box, boxes: next, previous: i, moves: choice.moves });
    }
  }
  return { moves: null, pushes: null, explored: seen.size };
}

export function pushOptions(board) {
  const { player, boxes, targets, width, step } = positions(board);
  const liveCells = reachableTargets(targets, step);
  return pushes(boxes, player, step).choices.filter(c => liveCells.has(c.destination))
    .map(choice => ({ command: `push:${point(choice.box, width).join(',')},${choice.letter}`, moves: choice.moves }));
}

export function applyPushBatch(board, commands) {
  let state = board, moves = '', error = null;
  for (const command of commands) {
    const choice = pushOptions(state).find(option => option.command === command);
    if (!choice) { error = command; break; }
    state = boxoban(state, choice.moves).state;
    moves += choice.moves;
  }
  return { ...boxoban(board, moves), moves, rejected: error };
}
