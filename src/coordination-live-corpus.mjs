import { seal } from './graph-contract.mjs';
import { oracle, rubric, scorer, strata, taskTools } from './graph-corpus.mjs';

const splitItems = (key, rows) => ({ left: { [key]: rows.slice(0, Math.ceil(rows.length / 2)) },
  right: { [key]: rows.slice(Math.ceil(rows.length / 2)) } });
const leg = (id, from, to, depart, arrive, bag = 18, available = true) => ({ id, from, to, depart, arrive, bag, available });

function instruction(index, confirmation) {
  const [origin, destination] = confirmation ? ['Workshop', 'Station'] : ['Airport', 'Hotel'];
  const offset = index * 2;
  const waypoint = index % 2 ? 'Forum' : null;
  const legs = [
    leg('a', origin, 'Forum', offset, offset + 8, 18, index % 3 !== 2),
    leg('b', origin, 'Forum', offset + 1, offset + 11),
    leg('c', 'Forum', destination, offset + 15, offset + 30, 18, index % 3 !== 1),
    leg('d', 'Forum', 'Library', offset + 17, offset + 23),
    leg('e', 'Library', destination, offset + 29, offset + 35),
    leg('f', origin, destination, offset + 4, offset + 32, index % 3 ? 9 : 18),
    leg('g', 'Forum', destination, offset + 18, offset + 40),
  ];
  if (confirmation) legs.splice(3, 0, leg('h', origin, 'Library', offset + 7, offset + 21));
  return { public: { question: 'Return the leg IDs in order for any valid itinerary. Respect start, destination, deadline, availability, baggage, minimum transfer, and a required waypoint whenever it is listed.',
    start: origin, destination, bags: 12 + index % 3, minTransfer: 4 + index % 2, deadline: offset + 36, waypoint }, ...splitItems('legs', legs) };
}

function goal(index, confirmation) {
  const item = (id, cost, utility, needs = [], available = true) => ({ id, cost, utility, needs, available });
  const rows = [item('a', 1, 21, [], false), item('b', 2, 4), item('c', 4, 10 + index % 4, ['b']),
    item('d', 4 + index % 2, 12, confirmation ? ['c'] : ['b']), item('e', 5, 15 - index % 3),
    item('f', 3, 8, confirmation ? ['e'] : []), item('g', 2, 5 + index % 2), item('h', 2, 13, ['a'])];
  if (confirmation) rows.push(item('i', 3, 7 + index % 3, ['g']));
  return { public: { question: 'Return IDs maximizing total utility without exceeding the budget. Every dependency of a selected item must be selected. Never select unavailable items or both members of a conflict pair.',
    budget: 8 + index % 5, conflicts: confirmation ? [['d', 'f'], ['c', 'i']] : [['c', 'e']], initial: ['a'] }, ...splitItems('activities', rows) };
}

function judge(index, confirmation) {
  const record = (id, field, source, answer, required = true, critical = false) => ({ id, field, source, answer, required, critical });
  const rows = [record('a', 'quantity', 10 + index, 10 + index),
    record('b', 'approved access', true, index % 3 === 1, true, true),
    record('c', 'lead', 'Mar', index % 2 ? null : 'Mar'),
    record('d', 'external review', null, 'complete', false),
    record('e', 'venue category', 'temporary', index % 3 ? 'permanent' : 'temporary')];
  if (confirmation) rows.push(record('f', 'filing state', null, index % 2 ? null : 'filed', false), record('g', 'limit', 8, 6, true, true));
  return { public: { question: 'Return one id:label per row. Use omission for a missing required answer, insufficient when source is null and there is no omission, supported for equal non-null values, and contradiction for remaining mismatches.' },
    ...splitItems('records', rows) };
}

export function coordinationCorpus() {
  const generators = [instruction, goal, judge];
  const tasks = [false, true].flatMap(confirmation => strata.flatMap((stratum, position) => {
    const source = (confirmation ? ['conference-transfers', 'dependency-publishing', 'venue-compliance'] :
      ['airport-connections', 'activity-grants', 'facility-inventory'])[position];
    return Array.from({ length: confirmation ? 8 : 2 }, (_, index) => {
      const seed = (confirmation ? 71023 : 61823) + position * 191 + index * 13;
      const task = { id: `${source}-${seed}`, source, seed, split: confirmation ? 'holdout' : 'development', stratum, weight: 1 / 3,
        factors: { difficulty: index % 2 ? 'hard' : 'simple', expertise: 'specialist', information: 'partitioned',
          parallel: stratum === 'judge', conflict: index % 3 !== 0, recovery: false },
        state: generators[position](index, confirmation), tools: taskTools, rubric: rubric[stratum], scorer,
        critical: ['unavailable leg', 'cancelled activity', 'missed critical contradiction'][position] };
      return seal({ ...task, expected: oracle(task) });
    });
  }));
  return seal({ version: 'CoordinationLiveCorpus/v1', tasks });
}
