import { createPublicKey, sign, verify } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { z } from 'zod';
import { canonical, digest, seal, unseal } from './graph-contract.mjs';

const id = z.string().regex(/^[a-z][a-z0-9-]{0,62}$/);
const time = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const key = z.string().regex(/^[A-Za-z0-9_-]{59}$/);
const commandSchema = z.strictObject({ version: z.literal('WorkflowUserCommand/v1'), workflow: id, actor: id,
  nonce: id, base: time, action: z.enum(['submit', 'approve', 'reject', 'withdraw']), signature: z.string().regex(/^[A-Za-z0-9_-]{86}$/) });
const definitionSchema = z.strictObject({ workflow: id, deadline: time, effect: id, participants: z.array(z.strictObject({
  actor: id, role: z.enum(['requester', 'risk', 'operations', 'observer']), publicKey: key,
})).min(3).max(12) });
const parse = row => JSON.parse(row.record);
const assert = (valid, error) => { if (!valid) throw new Error(error); };

export function signWorkflowCommand(command, privateKey) {
  const payload = { version: 'WorkflowUserCommand/v1', ...command };
  return commandSchema.parse({ ...payload, signature: sign(null, Buffer.from(canonical(payload)), privateKey).toString('base64url') });
}

function normalizedDefinition(value) {
  const definition = definitionSchema.parse(value);
  const { participants } = definition;
  assert(new Set(participants.map(actor => actor.actor)).size === participants.length &&
    new Set(participants.map(actor => actor.publicKey)).size === participants.length, 'Duplicate workflow principal or key');
  assert(participants.filter(actor => actor.role === 'requester').length === 1 &&
    ['risk', 'operations'].every(role => participants.some(actor => actor.role === role)), 'Two independent approval roles are required');
  for (const actor of participants) assert(publicKey(actor.publicKey).asymmetricKeyType === 'ed25519', 'Workflow approval keys must use Ed25519');
  return definition;
}

const publicKey = encoded => createPublicKey({ key: Buffer.from(encoded, 'base64url'), format: 'der', type: 'spki' });

function verifiedCommand(definition, raw) {
  const { signature, ...payload } = commandSchema.parse(raw);
  const principal = definition.participants.find(participant => participant.actor === payload.actor);
  assert(principal && payload.workflow === definition.workflow && verify(null, Buffer.from(canonical(payload)), publicKey(principal.publicKey),
    Buffer.from(signature, 'base64url')), 'Workflow actor authorization failed');
  return principal;
}

function transition(definition, state, command, acceptedAt) {
  time.parse(acceptedAt);
  assert(acceptedAt >= state.updatedAt, 'Workflow clock moved backwards');
  const { status, approvals, version } = state;
  if (command === null) {
    assert(['draft', 'pending'].includes(status) && acceptedAt >= definition.deadline, 'Workflow is not due for expiry');
    return { ...state, version: version + 1, status: 'expired', updatedAt: acceptedAt };
  }
  const { role, actor } = verifiedCommand(definition, command);
  assert(acceptedAt < definition.deadline, 'Workflow deadline elapsed');
  assert(command.base === version, 'Workflow version conflict');
  const next = { ...state, version: version + 1, updatedAt: acceptedAt };
  switch (command.action) {
    case 'submit':
      assert(status === 'draft' && role === 'requester', 'Only the requester can submit a draft');
      return { ...next, status: 'pending' };
    case 'withdraw':
      assert(status === 'pending' && role === 'requester', 'Only the requester can withdraw a pending workflow');
      return { ...next, status: 'withdrawn' };
    case 'reject':
    case 'approve': {
      assert(status === 'pending' && ['risk', 'operations'].includes(role), 'Workflow approval requires an eligible role');
      assert(!Object.hasOwn(approvals, role), 'This approval role has already decided');
      if (command.action === 'reject') return { ...next, status: 'rejected', rejectedBy: actor };
      const votes = { ...approvals, [role]: actor };
      return { ...next, approvals: votes, status: Object.keys(votes).length === 2 ? 'approved' : 'pending' };
    }
    default: throw new Error('Unsupported workflow action');
  }
}

export class DurableWorkflow {
  constructor(file, { clock = Date.now } = {}) {
    this.clock = clock;
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = FULL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS workflow_definition (id TEXT PRIMARY KEY, record TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS workflow_event (
        workflow TEXT NOT NULL REFERENCES workflow_definition(id), seq INTEGER NOT NULL,
        actor TEXT, nonce TEXT, input_hash TEXT, record TEXT NOT NULL,
        PRIMARY KEY (workflow, seq), UNIQUE (workflow, actor, nonce)
      );
      CREATE TABLE IF NOT EXISTS workflow_outbox (
        workflow TEXT PRIMARY KEY REFERENCES workflow_definition(id), effect_id TEXT NOT NULL UNIQUE,
        owner TEXT, fence INTEGER NOT NULL DEFAULT 0, expires INTEGER NOT NULL DEFAULT 0, ack INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE IF NOT EXISTS workflow_effect (
        id TEXT PRIMARY KEY, workflow TEXT NOT NULL UNIQUE REFERENCES workflow_definition(id), record TEXT NOT NULL
      );
    `);
  }

  transaction(run) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result = run(); this.db.exec('COMMIT'); return result; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }

  create(raw) {
    const definition = seal(normalizedDefinition(raw));
    return this.transaction(() => {
      const current = this.db.prepare('SELECT record FROM workflow_definition WHERE id=?').get(definition.workflow);
      if (current) { assert(parse(current).sha256 === definition.sha256, 'Workflow definition conflict'); return this.snapshot(definition.workflow); }
      this.db.prepare('INSERT INTO workflow_definition VALUES (?, ?)').run(definition.workflow, canonical(definition));
      return this.snapshot(definition.workflow);
    });
  }

  snapshot(workflow) {
    const row = this.db.prepare('SELECT record FROM workflow_definition WHERE id=?').get(workflow);
    assert(row, 'Unknown workflow');
    const definition = parse(row);
    normalizedDefinition(unseal(definition));
    let state = { version: 0, status: 'draft', approvals: {}, updatedAt: 0 };
    let prior = definition.sha256;
    const history = this.db.prepare('SELECT record FROM workflow_event WHERE workflow=? ORDER BY seq').all(workflow).map(parse);
    for (const record of history) {
      unseal(record);
      assert(record.workflow === workflow && record.prior === prior, 'Workflow journal chain mismatch');
      const next = transition(unseal(definition), state, record.command, record.at);
      assert(digest(next) === digest(record.state), 'Workflow event projection mismatch');
      prior = record.sha256;
      state = next;
    }
    return { definition, history, state, head: prior };
  }

  append(snapshot, command, at) {
    const { definition, head } = snapshot;
    const state = transition(unseal(definition), snapshot.state, command, at);
    const record = seal({ version: 'WorkflowEvent/v1', workflow: definition.workflow, prior: head, command, at, state });
    this.db.prepare('INSERT INTO workflow_event VALUES (?, ?, ?, ?, ?, ?)').run(definition.workflow, state.version,
      command?.actor ?? null, command?.nonce ?? null, command ? digest(command) : null, canonical(record));
    if (state.status === 'approved') {
      this.db.prepare('INSERT INTO workflow_outbox (workflow, effect_id) VALUES (?, ?)')
        .run(definition.workflow, digest([definition.sha256, record.sha256, definition.effect]));
    }
    return record;
  }

  apply(raw) {
    const command = commandSchema.parse(raw);
    return this.transaction(() => {
      const snapshot = this.snapshot(command.workflow);
      verifiedCommand(snapshot.definition, command);
      const prior = this.db.prepare('SELECT input_hash, record FROM workflow_event WHERE workflow=? AND actor=? AND nonce=?')
        .get(command.workflow, command.actor, command.nonce);
      if (prior) {
        assert(prior.input_hash === digest(command), 'Workflow idempotency conflict');
        return { replayed: true, record: parse(prior) };
      }
      return { replayed: false, record: this.append(snapshot, command, this.clock()) };
    });
  }

  expire(workflow) {
    return this.transaction(() => {
      const snapshot = this.snapshot(workflow);
      const now = this.clock();
      if (!['draft', 'pending'].includes(snapshot.state.status) || now < snapshot.definition.deadline) return null;
      return this.append(snapshot, null, now);
    });
  }

  claimEffect(workflow, owner, ttl) {
    id.parse(owner);
    assert(Number.isSafeInteger(ttl) && ttl > 0 && ttl <= 86400000, 'Invalid effect lease duration');
    return this.transaction(() => {
      const now = time.parse(this.clock());
      const expires = time.parse(now + ttl);
      const lease = this.db.prepare(`UPDATE workflow_outbox SET owner=?,expires=?,fence=fence+1
        WHERE workflow=? AND ack=0 AND expires<=? RETURNING *`).get(owner, expires, workflow, now);
      return lease ? { workflow, id: lease.effect_id, owner, fence: lease.fence, expires: lease.expires } : null;
    });
  }

  checkLease(lease) {
    const row = this.db.prepare('SELECT * FROM workflow_outbox WHERE workflow=?').get(lease.workflow);
    assert(row && !row.ack && row.effect_id === lease.id && row.owner === lease.owner && row.fence === lease.fence &&
      row.expires > this.clock(), 'Stale or unknown workflow effect lease');
  }

  deliverEffect(lease) {
    return this.transaction(() => {
      this.checkLease(lease);
      const prior = this.db.prepare('SELECT record FROM workflow_effect WHERE id=?').get(lease.id);
      if (prior) return { replayed: true, record: parse(prior) };
      const { state, definition } = this.snapshot(lease.workflow);
      assert(state.status === 'approved', 'Effects require durable approval');
      const record = seal({ version: 'WorkflowEffect/v1', id: lease.id, workflow: lease.workflow, effect: definition.effect, approvals: state.approvals });
      this.db.prepare('INSERT INTO workflow_effect VALUES (?, ?, ?)').run(lease.id, lease.workflow, canonical(record));
      return { replayed: false, record };
    });
  }

  acknowledgeEffect(lease) {
    return this.transaction(() => {
      this.checkLease(lease);
      assert(this.db.prepare('SELECT id FROM workflow_effect WHERE id=?').get(lease.id), 'An undelivered effect cannot be acknowledged');
      this.db.prepare('UPDATE workflow_outbox SET ack=1 WHERE workflow=?').run(lease.workflow);
    });
  }

  effects(workflow) {
    const outbox = this.db.prepare('SELECT * FROM workflow_outbox WHERE workflow=?').get(workflow) ?? null;
    return { outbox, delivered: this.db.prepare('SELECT record FROM workflow_effect WHERE workflow=?').all(workflow).map(parse) };
  }

  close() { this.db.close(); }
}
