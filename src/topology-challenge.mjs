import { seal } from './graph-contract.mjs';
import { oracle, rubric, scorer, strata, taskTools } from './graph-corpus.mjs';

const leg = (id, from, to, depart, arrive, bag = 20, available = true) => ({ id, from, to, depart, arrive, bag, available });
const task = (id, cost, utility, needs = [], available = true) => ({ id, cost, utility, needs, available });
const claim = (id, field, source, answer, required = true, critical = false) => ({ id, field, source, answer, required, critical });

function itinerary(index) {
  return {
    public: { question: 'Return every leg ID of a feasible ordered route from Origin to Destination. It must visit Observatory, respect the minimum transfer duration, arrive by the deadline, use only available legs, and accommodate the bag.',
      start: 'Origin', destination: 'Destination', bags: 13 + index, minTransfer: 5 + index, deadline: 57 - index, waypoint: 'Observatory' },
    left: { legs: [leg('a', 'Origin', 'Museum', 2, 15, 20, index === 1), leg('b', 'Museum', 'Observatory', 19, 26),
      leg('c', 'Origin', 'Junction', 4, 17), leg('d', 'Junction', 'Observatory', 24 - index, 31),
      leg('e', 'Origin', 'Observatory', 12, 31, 12)] },
    right: { legs: [leg('f', 'Observatory', 'Harbor', 37, 43), leg('g', 'Harbor', 'Destination', 49, 56),
      leg('h', 'Observatory', 'Destination', 34, 46), leg('i', 'Observatory', 'Harbor', 36, 44),
      leg('j', 'Harbor', 'Destination', 51, 56, 20, index === 1), leg('k', 'Origin', 'Destination', 5, 29)] },
  };
}

function portfolio(index) {
  return { public: {
    question: 'Return the set of activity IDs with maximum utility within budget. Dependencies must each be selected and no conflict pair may both be selected. Activity a was cancelled.',
    budget: 14 + index, conflicts: [['c', 'e'], ['g', 'i'], ['d', 'h']], initial: ['a'],
  }, left: { activities: [task('a', 2, 30, [], false), task('b', 2, 2), task('c', 4, 10 + index, ['b']),
    task('d', 4, 11, ['c']), task('e', 5, 12), task('f', 7, 23, ['e'])] },
  right: { activities: [task('g', 2, 7, ['b']), task('h', 4, 13, ['g']), task('i', 3, 10), task('j', 2, 6, ['a']),
    task('k', 4, 12 - index, ['b']), task('l', 3, 7 + index, ['i'])] } };
}

function claimAudit(index) {
  return { public: { question: 'Return exactly one id:label per record. Labels are supported, contradiction, omission, and insufficient. If a required answer is missing label it omission. If source support is absent label it insufficient. Otherwise compare values for supported or contradiction.' },
    left: { records: [claim('a', 'building maximum', 40, 45, true, true), claim('b', 'desk', 'east', 'east'),
      claim('c', 'approval owner', 'Sasha', null), claim('d', 'signed off', true, index === 1, true, true)] },
    right: { records: [claim('e', 'visitor shuttle', null, 'yes', false), claim('f', 'revision', 7, 6, true, true),
      claim('g', 'legal review', 'pending', index === 1 ? 'pending' : null), claim('h', 'optional translator', null, null, false)] } };
}

export function makeChallenge() {
  const generators = [itinerary, portfolio, claimAudit];
  return seal({ version: 'TopologyChallengeCorpus/v1', tasks: strata.flatMap((stratum, position) => [0, 1].map(index => {
    const source = ['observatory-transfer', 'dependent-portfolio', 'facility-disclosure'][position];
    const seed = 53871 + position * 71 + index * 19;
    const row = { id: `${source}-${seed}`, source, seed, split: 'holdout', stratum, weight: 1 / 3,
      factors: { difficulty: 'hard', expertise: 'specialist', information: 'partitioned', parallel: position === 2, conflict: true, recovery: false },
      state: generators[position](index), tools: taskTools, rubric: rubric[stratum], scorer,
      critical: ['unavailable leg', 'cancelled activity', 'missed critical contradiction'][position] };
    return seal({ ...row, expected: oracle(row) });
  })) });
}
