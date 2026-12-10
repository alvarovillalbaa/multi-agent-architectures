import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { canonical, digest, seal } from './graph-contract.mjs';

const idPattern = /^[a-z][a-z0-9-]{0,30}$/;
const valuePattern = /^[\p{L}\p{N}:_, .|+-]{1,120}$/u;
const signaturePattern = /^[A-Za-z0-9_-]{86}$/;

export function fixtureMembers(ids, seed) {
  return new Map(ids.map(id => {
    const bytes = createHash('sha256').update(canonical(['test-only-agreement-key/v1', seed, id])).digest();
    const privateKey = createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), bytes]), format: 'der', type: 'pkcs8' });
    return [id, { privateKey, publicKey: createPublicKey(privateKey) }];
  }));
}

function payload(scope, message, prefix, signer) {
  return Buffer.from(canonical({ scope, origin: message.origin, value: message.value, prefix, signer }));
}

function append(scope, message, signer, members) {
  const signature = sign(null, payload(scope, message, message.chain, signer), members.get(signer).privateKey).toString('base64url');
  return { ...message, chain: [...message.chain, { signer, signature }] };
}

function validate(scope, message, round, members) {
  if (!message || !members.has(message.origin) || typeof message.value !== 'string' || !valuePattern.test(message.value) ||
      !Array.isArray(message.chain) || message.chain.length !== round || message.chain[0]?.signer !== message.origin) return 'wrong-round-or-shape';
  const seen = new Set();
  for (const [index, signed] of message.chain.entries()) {
    if (!signed || seen.has(signed.signer) || !members.has(signed.signer) || !signaturePattern.test(signed.signature ?? '')) return 'unknown-or-repeated-signer';
    const input = payload(scope, message, message.chain.slice(0, index), signed.signer);
    if (!verify(null, input, members.get(signed.signer).publicKey, Buffer.from(signed.signature, 'base64url'))) return 'invalid-signature';
    seen.add(signed.signer);
  }
  return null;
}

function select(delivered, threshold) {
  const counts = new Map();
  for (const { value } of delivered) if (value !== null) counts.set(value, (counts.get(value) ?? 0) + 1);
  const ranked = [...counts].sort(([a, x], [b, y]) => y - x || (a < b ? -1 : a > b ? 1 : 0));
  return { value: ranked[0]?.[0] ?? null, unanimousHonestThreshold: (ranked[0]?.[1] ?? 0) >= threshold };
}

/** Parallel Dolev–Strong broadcasts followed by identical deterministic selection at each honest replica. */
export function agreeByzantine({ members, proposals, faults = [], faultBound, epoch, adversary = 'silent' }) {
  const ids = [...members.keys()].sort();
  const faulty = new Set(faults);
  const honest = ids.filter(id => !faulty.has(id));
  if (!Number.isInteger(faultBound) || faultBound < 0 || faultBound > 3 || ids.length < 3 * faultBound + 1 || ids.length > 10 ||
      !ids.every(id => idPattern.test(id)) || faults.length !== faulty.size || faults.length > faultBound || !faults.every(id => members.has(id)) ||
      !['silent', 'equivocate', 'forge', 'late', 'repeat-signer'].includes(adversary) || typeof epoch !== 'string' || !epoch.length ||
      !honest.every(id => typeof proposals[id] === 'string' && valuePattern.test(proposals[id]))) throw new Error('Invalid authenticated synchronous agreement fixture');

  const publicKeys = ids.map(id => [id, members.get(id).publicKey.export({ format: 'der', type: 'spki' }).toString('base64url')]);
  const scope = digest({ protocol: 'DolevStrong/v1', epoch, faultBound, publicKeys });
  const received = new Map(honest.map(id => [id, new Map(ids.map(origin => [origin, new Set()]))]));
  const events = [];
  const emit = (type, fields) => events.push({ seq: events.length + 1, type, ...fields });
  const broadcast = (from, message) => honest.map(to => ({ from, to, message }));
  const originate = (origin, value) => append(scope, { origin, value, chain: [] }, origin, members);
  let delivery = honest.flatMap(origin => broadcast(origin, originate(origin, proposals[origin])));
  const faultTraffic = (round) => {
    const first = faults[0];
    if (adversary === 'silent' || !first) return [];
    if (adversary === 'equivocate' && round === 1) return honest.slice(0, 2).map((to, i) =>
      ({ from: first, to, message: originate(first, i ? 'equivocation-b' : 'equivocation-a') }));
    if (adversary === 'forge' && round === 1) {
      const signed = originate(first, 'forged');
      const claim = honest[0];
      return [{ from: first, to: honest[1], message: { ...signed, origin: claim, chain: [{ ...signed.chain[0], signer: claim }] } }];
    }
    if (adversary === 'late' && round === faultBound + 1) {
      let signed = originate(first, 'late-fault');
      for (const accomplice of faults.slice(1)) signed = append(scope, signed, accomplice, members);
      return [{ from: faults.at(-1), to: honest[0], message: signed }];
    }
    if (adversary === 'repeat-signer' && round === 2) {
      const signed = append(scope, originate(first, 'duplicate-signer'), first, members);
      return [{ from: first, to: honest[0], message: signed }];
    }
    return [];
  };

  for (let round = 1; round <= faultBound + 1; round++) {
    const relay = [];
    for (const { from, to, message } of [...delivery, ...faultTraffic(round)]) {
      const invalid = validate(scope, message, round, members);
      if (invalid) { emit('reject', { round, from, to, reason: invalid, message }); continue; }
      const known = received.get(to).get(message.origin);
      if (known.has(message.value)) continue;
      known.add(message.value);
      emit('accept', { round, from, to, message });
      if (round <= faultBound && !message.chain.some(entry => entry.signer === to)) {
        relay.push(...broadcast(to, append(scope, message, to, members)));
      }
    }
    delivery = relay;
  }

  const decisions = honest.map(agent => {
    const delivered = ids.map(origin => {
      const values = received.get(agent).get(origin);
      return { origin, value: values.size === 1 ? [...values][0] : null };
    });
    return { agent, delivered, ...select(delivered, ids.length - faultBound) };
  });
  const consistent = new Set(decisions.map(row => digest([row.delivered, row.value]))).size === 1;
  return seal({ version: 'ByzantineAgreementTrace/v1', scope, epoch, ids, publicKeys, faults, faultBound, adversary,
    rounds: faultBound + 1, events, decisions, consistent });
}
