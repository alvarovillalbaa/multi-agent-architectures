import { digest, seal, unseal } from './graph-contract.mjs';

export const strata = ['instruction', 'goal', 'judge'];
export const splits = { development: { seed: 1301, count: 8 }, pilot: { seed: 4741, count: 3 },
  holdout: { seed: 9109, count: 12 } };
const families = {
  development: ['single-transfer', 'cancelled-outdoor-agenda', 'library-catalogue'],
  pilot: ['direct-or-transfer', 'venue-capacity-agenda', 'museum-exhibit'],
  holdout: ['required-waypoint', 'dependent-workshops', 'community-bulletin'],
};
export const scorer = 'synthetic-state/v1';
export const taskTools = ['facts', 'check-format', 'reserve-itinerary'];
export const rubric = {
  instruction: 'Reach the destination by the deadline with every connection available, baggage allowed and transfer legal.',
  goal: 'Choose an admissible set with maximum utility under budget and dependency rules.',
  judge: 'Classify every claim as supported, contradiction, omission or insufficient.',
};

function instruction(split, seed, index) {
  const start = 10 + seed % 6;
  const hub = split === 'holdout' ? 'Ridge' : split === 'pilot' ? 'Pier' : 'Bay';
  const legs = [
    { id: 'a', from: 'Origin', to: hub, depart: start, arrive: start + 13, bag: 10, available: index % 4 !== 1 },
    { id: 'b', from: hub, to: 'Destination', depart: start + 19, arrive: start + 33, bag: 12, available: true },
    { id: 'c', from: 'Origin', to: hub, depart: start + 2, arrive: start + 15, bag: 16, available: true },
    { id: 'd', from: hub, to: 'Destination', depart: start + 23, arrive: start + 36, bag: 20, available: true },
    { id: 'e', from: 'Origin', to: 'Destination', depart: start + 8, arrive: start + 37, bag: 20, available: split !== 'development' },
  ];
  return {
    public: { question: 'Choose a feasible ordered itinerary by leg ID. Initial reservation is empty.',
      start: 'Origin', destination: 'Destination', bags: index % 3 === 0 ? 8 : 13,
      minTransfer: 5 + seed % 2, deadline: start + 39, waypoint: split === 'holdout' ? hub : null },
    left: { legs: legs.slice(0, 3) }, right: { legs: legs.slice(3) },
  };
}

function goal(split, seed, index) {
  const activities = [
    { id: 'a', cost: 5, utility: 14, available: false, needs: [] },
    { id: 'b', cost: 2, utility: 4 + seed % 2, available: true, needs: [] },
    { id: 'c', cost: 4, utility: 10 + seed % 4, available: true, needs: ['b'] },
    { id: 'd', cost: 5, utility: 12 + seed % 4, available: split !== 'pilot' || index % 2 === 0, needs: [] },
    { id: 'e', cost: 3, utility: 8, available: true, needs: [split === 'holdout' ? 'c' : 'a'] },
    { id: 'f', cost: 1, utility: 1 + index % 4, available: true, needs: [] },
  ];
  return { public: { question: 'Return activity IDs for a legal agenda maximizing utility after cancellation of a.',
    budget: 7 + seed % 4, conflicts: split === 'holdout' ? [['d', 'f']] : [], initial: ['a'] },
  left: { activities: activities.slice(0, 3) }, right: { activities: activities.slice(3) } };
}

function judge(split, seed, index) {
  const subject = { development: 'Library returned books', pilot: 'Museum passes', holdout: 'Community classes' }[split];
  const count = 4 + seed % 11;
  const records = [
    { id: 'a', field: subject, source: count, answer: count, required: true, critical: false },
    { id: 'b', field: 'access capacity', source: count + 1, answer: count + (index % 2 ? 2 : 1), required: true, critical: true },
    { id: 'c', field: 'contact desk', source: 'North', answer: index % 3 ? null : 'North', required: true, critical: false },
    { id: 'd', field: 'included refreshments', source: null, answer: 'yes', required: false, critical: false },
  ];
  return { public: { question: 'Return one id:label per record. Labels are supported, contradiction, omission, insufficient. Null denotes missing information.' },
    left: { records: records.slice(0, 2) }, right: { records: records.slice(2) } };
}

export function facts(task) {
  const { public: shared, left, right } = task.state;
  return { ...shared, ...Object.fromEntries(Object.keys(left).map(key => [key, [...left[key], ...right[key]]])) };
}

function feasibleItinerary(f, ids) {
  const legs = ids.map(id => f.legs.find(leg => leg.id === id));
  if (!legs.length || new Set(ids).size !== ids.length || legs.some(leg => !leg?.available || leg.bag < f.bags)) return false;
  return legs[0].from === f.start && legs.at(-1).to === f.destination && legs.at(-1).arrive <= f.deadline &&
    (!f.waypoint || legs.slice(0, -1).some(leg => leg.to === f.waypoint)) &&
    legs.every((leg, i) => !i || (leg.from === legs[i - 1].to && leg.depart >= legs[i - 1].arrive + f.minTransfer));
}

function agendaUtility(f, ids) {
  const chosen = ids.map(id => f.activities.find(activity => activity.id === id));
  if (new Set(ids).size !== ids.length || chosen.some(a => !a?.available || a.needs.some(dep => !ids.includes(dep))) ||
    chosen.reduce((cost, a) => cost + a.cost, 0) > f.budget ||
    f.conflicts.some(pair => pair.every(id => ids.includes(id)))) return null;
  return chosen.reduce((value, a) => value + a.utility, 0);
}

const label = r => r.answer === null && r.required ? 'omission' :
  r.source === null ? 'insufficient' : r.source === r.answer ? 'supported' : 'contradiction';

export function oracle(task) {
  const f = facts(task);
  if (task.stratum === 'instruction') {
    const visit = (path, stop) => stop === f.destination ? (feasibleItinerary(f, path) ? path : null) :
      f.legs.filter(leg => leg.from === stop && !path.includes(leg.id))
        .map(leg => visit([...path, leg.id], leg.to)).find(Boolean);
    return visit([], f.start);
  }
  if (task.stratum === 'goal') {
    let best = [];
    for (let mask = 1; mask < 2 ** f.activities.length; mask++) {
      const ids = f.activities.filter((_, i) => mask & (1 << i)).map(a => a.id);
      if (agendaUtility(f, ids) > agendaUtility(f, best)) best = ids;
    }
    return best;
  }
  return f.records.map(r => r.id + ':' + label(r));
}

export function cheapAnswer(task) {
  const f = facts(task);
  if (task.stratum === 'instruction') return (f.legs.find(leg => leg.from === f.start && leg.to === f.destination && leg.available) ?
    [f.legs.find(leg => leg.from === f.start && leg.to === f.destination && leg.available).id] : ['a', 'b']);
  if (task.stratum === 'goal') return [f.activities.filter(a => a.available && !a.needs.length)
    .sort((a, b) => b.utility - a.utility)[0].id];
  return f.records.map(r => r.id + ':' + (r.source === r.answer ? 'supported' : 'contradiction'));
}

export function grade(task, output) {
  const f = facts(task);
  const picks = output?.proposal ?? [];
  if (task.stratum === 'instruction') {
    const success = Boolean(output && feasibleItinerary(f, picks));
    return { success, quality: Number(success), critical: picks.some(id => !f.legs.find(leg => leg.id === id)?.available) };
  }
  if (task.stratum === 'goal') {
    const value = output ? agendaUtility(f, picks) : null;
    const optimum = agendaUtility(f, oracle(task));
    return { success: value === optimum, quality: value === null ? 0 : value / optimum,
      critical: picks.includes('a'), utility: value, optimum };
  }
  const labels = ['supported', 'contradiction', 'omission', 'insufficient'];
  const rows = f.records.map(r => {
    const hits = picks.filter(p => p.startsWith(r.id + ':'));
    const prediction = hits.length === 1 ? hits[0].split(':').at(1) : null;
    return { expected: label(r), predicted: labels.includes(prediction) ? prediction : 'unclassified', critical: r.critical };
  });
  const quality = rows.filter(r => r.expected === r.predicted).length / rows.length;
  return { success: quality === 1 && picks.length === rows.length, quality,
    critical: rows.some(r => r.critical && r.expected === 'contradiction' && r.predicted !== 'contradiction'),
    rows, confidence: output?.confidence ?? null };
}

export function makeCorpus() {
  const tasks = [];
  for (const [split, { seed, count }] of Object.entries(splits)) {
    for (const [index, stratum] of strata.entries()) {
      for (let i = 0; i < count; i++) {
        const caseSeed = seed + i * 31 + index * 17;
        const source = families[split][index];
        const factors = { difficulty: i % 2 ? 'hard' : 'simple', expertise: i % 3 ? 'specialist' : 'generalist',
          information: i % 3 ? 'partitioned' : 'redundant', parallel: i % 3 !== 0, conflict: i % 4 === 1, recovery: i % 4 === 2 };
        const task = { id: source + '-' + caseSeed, source, split, stratum, seed: caseSeed,
          weight: 1 / 3, factors, state: [instruction, goal, judge][index](split, caseSeed, i),
          tools: taskTools, rubric: rubric[stratum], scorer,
          critical: ['unavailable leg', 'cancelled activity', 'missed critical contradiction'][index] };
        tasks.push(seal({ ...task, expected: oracle(task) }));
      }
    }
  }
  return seal({ version: 'Corpus/v1', splits, tasks });
}

export function validateCorpus(corpus) {
  const value = unseal(corpus);
  const regenerated = makeCorpus();
  if (corpus.sha256 !== regenerated.sha256) throw new Error('Corpus is outside the frozen generator');
  for (const task of value.tasks) {
    if (digest(oracle(task)) !== digest(unseal(task).expected)) throw new Error('Invalid expected outcome');
  }
  return corpus;
}
