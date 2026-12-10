import { seal } from './graph-contract.mjs';

const protocol = (id, title, family, run, witness) => ({ id, title, family, run, witness });
const majority = size => Math.floor(size / 2) + 1;

export const coordinationProtocols = [
  protocol('topic-pubsub', 'Subscription-based broker routing', 'communication', (failure, emit) => {
    const subscriptions = { analyst: ['facts'], reviewer: failure ? [] : ['facts'], planner: ['schedule'] };
    const topic = 'facts';
    emit('publish', 'writer', { topic });
    const recipients = Object.entries(subscriptions).filter(([, topics]) => topics.includes(topic)).map(([actor]) => actor);
    for (const to of recipients) emit('deliver-topic', 'broker', { to, topic });
    return { recipients };
  }, (trace, fault) => trace.result.recipients.join() === (fault ? 'analyst' : 'analyst,reviewer')),

  protocol('durable-mailbox', 'Asynchronous mailbox with deduplicated delivery', 'communication', (failure, emit) => {
    const mailbox = [1, 2];
    if (failure) mailbox.unshift(1);
    for (const id of mailbox) emit('enqueue', 'sender', { id });
    const seen = new Set();
    for (const id of mailbox) {
      emit(seen.has(id) ? 'suppress-retry' : 'consume', 'receiver', { id });
      seen.add(id);
    }
    return { processed: [...seen] };
  }, (trace, fault) => trace.result.processed.join() === '1,2' && trace.events.filter(e => e.type === 'suppress-retry').length === Number(fault)),

  protocol('tuple-space', 'Associative tuple-space coordination', 'shared-state', (failure, emit) => {
    const tuples = [{ type: 'plan', id: 1 }, { type: 'quote', id: 2 }];
    tuples.forEach(tuple => emit('out', 'producer', tuple));
    const read = type => tuples.find(tuple => tuple.type === type)?.id ?? null;
    emit('read-nondestructive', 'observer', { id: read('quote') });
    const seen = [];
    for (const actor of failure ? ['takerA', 'takerB'] : ['takerA']) {
      const index = tuples.findIndex(tuple => tuple.type === 'quote');
      const taken = index < 0 ? null : tuples.splice(index, 1)[0].id;
      emit('take', actor, { id: taken });
      seen.push(taken);
    }
    return { seen, remaining: tuples.map(tuple => tuple.id) };
  }, (trace, fault) => trace.result.seen.join() === (fault ? '2,' : '2') && trace.result.remaining.join() === '1'),

  protocol('bounded-gossip', 'Decentralized gossip dissemination', 'communication', (failure, emit) => {
    let informed = new Set(['a']);
    const channels = [['a', 'b'], ['b', 'c'], ['c', 'd']];
    for (let round = 1; round <= 3; round++) {
      const delivered = new Set(informed);
      for (const [from, to] of channels.filter(([from]) => informed.has(from))) {
        const dropped = failure && to === 'c' && round === 2;
        emit(dropped ? 'gossip-drop' : 'gossip-send', from, { to, round });
        if (!dropped) delivered.add(to);
      }
      informed = delivered;
    }
    return { reached: [...informed] };
  }, (trace, fault) => trace.result.reached.join() === (fault ? 'a,b,c' : 'a,b,c,d') && trace.events.some(e => e.by === 'b')),

  protocol('token-ring-exclusion', 'Token ring for exclusive ownership', 'allocation', (failure, emit) => {
    const ring = ['a', 'b', 'c'];
    let owner = ring[0];
    const holders = [];
    for (const next of [...ring.slice(1), ring[0]]) {
      emit('enter-critical-section', owner);
      holders.push(owner);
      const lost = failure && next === 'c';
      emit(lost ? 'token-lost' : 'leave-and-transfer', owner, { next });
      if (lost) break;
      owner = next;
    }
    return { holders };
  }, (trace, fault) => trace.result.holders.join() === (fault ? 'a,b' : 'a,b,c')),

  protocol('term-fenced-election', 'Leader election with stale-term fencing', 'governance', (failure, emit) => {
    const term = 2;
    const votes = new Map();
    for (const voter of ['a', 'b', 'c']) {
      const candidate = failure && voter === 'c' ? 'a' : 'b';
      votes.set(voter, candidate);
      emit('vote-in-term', voter, { candidate, term });
    }
    const leader = [...votes.values()].find(candidate => [...votes.values()].filter(vote => vote === candidate).length >= majority(votes.size));
    const accepted = [{ from: 'a', term: 1 }, { from: leader, term }].filter(command => {
      const valid = command.from === leader && command.term === term;
      emit(valid ? 'apply-command' : 'reject-stale-command', 'state-owner', command);
      return valid;
    });
    return { leader, accepted };
  }, trace => trace.result.leader === 'b' && trace.result.accepted.length === 1 && trace.events.some(e => e.type === 'reject-stale-command')),

  protocol('replicated-commit', 'Leader and followers with majority log commit', 'shared-state', (failure, emit) => {
    const replicas = ['leader', 'followerA', 'followerB'];
    const acknowledged = replicas.filter(actor => !failure || actor === 'leader');
    emit('append-log', 'leader', { index: 1 });
    for (const replica of replicas.slice(1)) emit(acknowledged.includes(replica) ? 'ack-log' : 'timeout-log', replica, { index: 1 });
    const committed = acknowledged.length >= majority(replicas.length);
    emit(committed ? 'commit-log' : 'leave-uncommitted', 'leader', { index: 1 });
    return { committed, acknowledged };
  }, (trace, fault) => trace.result.committed === !fault && trace.result.acknowledged.length === (fault ? 1 : 3)),

  protocol('two-phase-commit', 'Coordinator with two-phase commit', 'governance', (failure, emit) => {
    const participants = ['inventory', 'finance'];
    const prepared = new Set();
    for (const participant of participants) {
      emit('prepare-request', 'coordinator', { participant });
      const yes = !failure || participant !== 'finance';
      emit(yes ? 'prepared' : 'vote-abort', participant);
      if (yes) prepared.add(participant);
    }
    const commit = prepared.size === participants.length;
    const applied = [];
    for (const actor of prepared) {
      emit(commit ? 'apply-commit' : 'release-prepare', actor);
      if (commit) applied.push(actor);
    }
    return { applied, commit };
  }, (trace, fault) => trace.result.applied.length === (fault ? 0 : 2) && trace.result.commit === !fault),

  protocol('compensating-saga', 'Distributed workflow with compensating transactions', 'resilience', (failure, emit) => {
    const steps = ['inventory', 'booking', 'payment'];
    const applied = [];
    const undone = [];
    for (const actor of steps) {
      const failed = failure && actor === 'payment';
      emit(failed ? 'effect-failed' : 'effect-applied', actor);
      if (failed) {
        while (applied.length) {
          const previous = applied.pop();
          emit('compensate', previous);
          undone.push(previous);
        }
        break;
      }
      applied.push(actor);
    }
    return { applied, undone };
  }, (trace, fault) => fault ? trace.result.undone.join() === 'booking,inventory' && !trace.result.applied.length : trace.result.applied.length === 3),

  protocol('expiring-task-lease', 'Task ownership with lease expiry and reassignment', 'allocation', (failure, emit) => {
    let lease = { owner: 'a', expires: 3, epoch: 1 };
    emit('assign-lease', 'broker', lease);
    if (failure) {
      emit('lease-expired', 'broker', lease);
      lease = { owner: 'b', expires: 6, epoch: 2 };
      emit('reassign-lease', 'broker', lease);
      emit('stale-submit', 'a', { epoch: 1 });
    }
    const submissions = failure ? [{ from: 'a', epoch: 1, at: 4 }, { from: 'b', epoch: 2, at: 5 }] : [{ from: 'a', epoch: 1, at: 2 }];
    const accepted = submissions.filter(result => result.epoch === lease.epoch && result.from === lease.owner && result.at < lease.expires);
    for (const result of accepted) emit('accept-result', result.from, result);
    return { accepted: accepted.map(row => row.from) };
  }, (trace, fault) => trace.result.accepted.join() === (fault ? 'b' : 'a')),

  protocol('supervisor-circuit-breaker', 'Supervisor with a circuit breaker and recovery probe', 'resilience', (failure, emit) => {
    let failures = 0;
    let nextProbe = 0;
    let skipped = 0;
    for (let tick = 1; tick <= 5; tick++) {
      if (tick < nextProbe) { emit('circuit-open', 'supervisor', { tick }); skipped++; continue; }
      const probe = nextProbe === tick;
      emit(probe ? 'half-open-probe' : 'dispatch', 'supervisor', { tick });
      const failed = failure && tick <= 2;
      emit(failed ? 'worker-failure' : 'worker-success', 'worker', { tick });
      failures = failed ? failures + 1 : 0;
      nextProbe = failures >= 2 ? tick + 2 : 0;
    }
    return { skipped, closed: nextProbe === 0 };
  }, (trace, fault) => trace.result.closed && trace.result.skipped === Number(fault)),

  protocol('checkpoint-standby', 'Active-passive agents with checkpoint recovery', 'resilience', (failure, emit) => {
    const history = [2, 4, 8];
    const checkpoint = { offset: 2, accumulated: history[0] + history[1] };
    emit('checkpoint', 'active', checkpoint);
    const owner = failure ? 'standby' : 'active';
    emit(failure ? 'restore-checkpoint' : 'ack-checkpoint', 'standby', checkpoint);
    let accumulated = checkpoint.accumulated;
    for (const step of history.slice(checkpoint.offset)) {
      accumulated += step;
      emit('apply-suffix', owner, { step, accumulated });
    }
    return { owner, accumulated };
  }, (trace, fault) => trace.result.accumulated === 14 && trace.result.owner === (fault ? 'standby' : 'active')),

  protocol('crdt-replicas', 'Active-active replicas with convergent merge', 'shared-state', (failure, emit) => {
    const a = { a: 2, b: 0 }, b = { a: 0, b: 3 };
    emit('increment', 'a', a);
    emit('increment', 'b', b);
    const merge = (current, update) => Object.fromEntries(Object.keys(current).map(key => [key, Math.max(current[key], update[key])]));
    const updates = failure ? [b, a, b] : [b];
    const left = updates.reduce((state, update) => {
      const next = merge(state, update);
      emit('merge-counter', 'a', next);
      return next;
    }, a);
    const right = merge(b, a);
    emit('merge-counter', 'b', right);
    return { left, right, value: left.a + left.b };
  }, trace => trace.result.value === 5 && JSON.stringify(trace.result.left) === JSON.stringify(trace.result.right)),

  protocol('coalition-formation', 'Coalition selection by joint value', 'allocation', (failure, emit) => {
    const actors = ['a', 'b', 'c'];
    const values = { ab: 7, ac: 5, bc: 4 };
    const eligible = failure ? actors.slice(1) : actors;
    for (const actor of eligible) emit('declare-available', actor);
    const pairs = eligible.flatMap((actor, index) => eligible.slice(index + 1).map(peer => actor + peer));
    const best = pairs.sort((a, b) => values[b] - values[a])[0];
    emit('form-coalition', 'allocator', { best, value: values[best] });
    return { members: [...best], value: values[best] };
  }, (trace, fault) => trace.result.members.join('') === (fault ? 'bc' : 'ab')),

  protocol('bilateral-negotiation', 'Bilateral negotiation by bounded counteroffers', 'allocation', (failure, emit) => {
    const buyerMax = failure ? 6 : 8;
    const sellerMin = 7;
    let low = 5, high = 10;
    let agreement = null;
    while (low <= buyerMax && high >= sellerMin) {
      emit('offer', 'buyer', { price: low });
      if (low >= sellerMin) { agreement = low; emit('accept', 'seller', { price: low }); break; }
      emit('counteroffer', 'seller', { price: high });
      if (high <= buyerMax) { agreement = high; emit('accept', 'buyer', { price: high }); break; }
      low++; high--;
    }
    return { agreement };
  }, (trace, fault) => fault ? trace.result.agreement === null : trace.result.agreement >= 7 && trace.result.agreement <= 8),

  protocol('contract-net', 'Contract Net announcement, bid, award, and acceptance', 'allocation', (failure, emit) => {
    const bidders = [{ actor: 'a', price: 2 }, { actor: 'b', price: 4 }];
    emit('announce-work', 'manager', { work: 1 });
    for (const bid of bidders) emit('bid', bid.actor, { price: bid.price });
    let owner = null;
    const offers = [...bidders].sort((a, b) => a.price - b.price);
    for (const offer of offers) {
      emit('award', 'manager', { to: offer.actor });
      const declines = failure && offer.actor === 'a';
      emit(declines ? 'award-declined' : 'award-accepted', offer.actor);
      if (!declines) { owner = offer.actor; break; }
    }
    return { owner };
  }, (trace, fault) => trace.result.owner === (fault ? 'b' : 'a') && trace.events.filter(e => e.type === 'award-accepted').length === 1),

  protocol('double-auction', 'Two-sided market clearing', 'allocation', (failure, emit) => {
    const bids = [{ id: 'buyerA', price: 8 }, { id: 'buyerB', price: 5 }];
    const asks = failure ? [{ id: 'sellerB', price: 9 }] : [{ id: 'sellerA', price: 6 }, { id: 'sellerB', price: 9 }];
    for (const bid of bids) emit('buy-order', bid.id, { price: bid.price });
    for (const ask of asks) emit('sell-order', ask.id, { price: ask.price });
    const offers = [...asks].sort((a, b) => a.price - b.price);
    const paired = [];
    for (const [index, bid] of [...bids].sort((a, b) => b.price - a.price).entries()) {
      const ask = offers[index];
      if (!ask || ask.price > bid.price) break;
      const match = { buyer: bid.id, seller: ask.id, price: (bid.price + ask.price) / 2 };
      emit('clear-trade', 'market', match);
      paired.push(match);
    }
    return { paired };
  }, (trace, fault) => fault ? !trace.result.paired.length : trace.result.paired.length === 1 && trace.result.paired[0].price === 7),

  protocol('stigmergic-routing', 'Stigmergic work through environment traces', 'shared-state', (failure, emit) => {
    const trail = { left: 1, right: 0 };
    const moves = [];
    for (const actor of ['foragerA', 'foragerB']) {
      const allowed = Object.keys(trail).filter(path => !failure || path !== 'left');
      const path = allowed.sort((a, b) => trail[b] - trail[a])[0];
      emit('follow-trail', actor, { path, previous: trail[path] });
      trail[path] += 2;
      emit('deposit-trail', actor, { path, strength: trail[path] });
      moves.push(path);
    }
    return { moves, trail };
  }, (trace, fault) => trace.result.moves.join() === (fault ? 'right,right' : 'left,left') &&
    trace.events[2].previous === (fault ? 2 : 3)),

  protocol('federated-statistics', 'Federated aggregation of local sufficient statistics', 'aggregation', (failure, emit) => {
    const shards = { left: [2, 4], right: [3, 5, 6, 8] };
    const received = [];
    for (const [actor, values] of Object.entries(shards)) {
      if (failure && actor === 'right') { emit('shard-unavailable', actor); continue; }
      const report = { count: values.length, sum: values.reduce((a, b) => a + b, 0) };
      emit('submit-statistics', actor, report);
      received.push(report);
    }
    const sum = received.reduce((a, b) => a + b.sum, 0);
    const count = received.reduce((a, b) => a + b.count, 0);
    emit('merge-statistics', 'coordinator', { count, sum });
    return { mean: sum / count, count };
  }, (trace, fault) => trace.result.count === (fault ? 2 : 6) && trace.result.mean === (fault ? 3 : 28 / 6) &&
    trace.events.filter(e => e.type === 'submit-statistics').every(e => !Object.hasOwn(e, 'values'))),

  protocol('event-projection', 'Event-sourced producer and replaying projection', 'shared-state', (failure, emit) => {
    const log = [{ offset: 1, delta: 3 }, { offset: 2, delta: -1 }, { offset: 3, delta: 5 }];
    for (const entry of log) emit('append-event', 'producer', entry);
    const delivery = failure ? [log[0], log[1], log[1], log[2]] : log;
    let last = 0, balance = 0;
    for (const item of delivery) {
      const use = item.offset === last + 1;
      emit(use ? 'apply-offset' : 'discard-applied-offset', 'projection', item);
      if (use) { last = item.offset; balance += item.delta; }
    }
    return { last, balance };
  }, (trace, fault) => trace.result.last === 3 && trace.result.balance === 7 &&
    trace.events.filter(e => e.type === 'discard-applied-offset').length === Number(fault)),

  protocol('work-stealing', 'Distributed queues with work stealing', 'allocation', (failure, emit) => {
    const queues = { a: ['job1', 'job2', 'job3'], b: failure ? ['job4'] : [] };
    const completed = [];
    for (const actor of ['b', 'a']) {
      const stolen = queues[actor].length === 0;
      const selected = stolen ? queues.a.pop() : queues[actor].shift();
      emit(stolen ? 'steal-tail' : 'claim-local', actor, { job: selected });
      completed.push(selected);
    }
    for (const job of queues.a) { emit('claim-local', 'a', { job }); completed.push(job); }
    return { completed };
  }, (trace, fault) => new Set(trace.result.completed).size === (fault ? 4 : 3) &&
    trace.events.filter(e => e.type === 'steal-tail').length === Number(!fault)),
];

export function executeProtocol(pattern, perturbation) {
  const events = [];
  const result = pattern.run(perturbation, (type, by, details) => events.push({ seq: events.length + 1, type, by, ...details }));
  return seal({ version: 'CoordinationProtocolTrace/v1', pattern: pattern.id, perturbation, events, result });
}
