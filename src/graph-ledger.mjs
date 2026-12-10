import { DatabaseSync } from 'node:sqlite';
import { canonical, digest } from './graph-contract.mjs';

export const phaseCeilings = { calibration: 3_000_000, exploration: 12_000_000, confirmation: 15_000_000 };
export const cycleCeiling = 30_000_000;
const amount = value => Number.isSafeInteger(value) && value >= 0;

export class Ledger {
  constructor(file) {
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA busy_timeout = 5000;
      PRAGMA foreign_keys = ON;
      PRAGMA synchronous = FULL;
      CREATE TABLE IF NOT EXISTS architecture_cycles (
        cycle TEXT PRIMARY KEY, envelope TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS architecture_trials (
        id TEXT PRIMARY KEY, cycle TEXT NOT NULL REFERENCES architecture_cycles(cycle), phase TEXT NOT NULL,
        provider TEXT NOT NULL, plan TEXT NOT NULL, cap INTEGER NOT NULL, remaining INTEGER NOT NULL,
        started TEXT NOT NULL, ended TEXT, trace TEXT
      );
      CREATE TABLE IF NOT EXISTS architecture_calls (
        id TEXT PRIMARY KEY, trial TEXT NOT NULL REFERENCES architecture_trials(id),
        node TEXT NOT NULL, quote INTEGER NOT NULL, status TEXT NOT NULL, request_sha256 TEXT NOT NULL,
        input_bound INTEGER NOT NULL, output_bound INTEGER NOT NULL, started TEXT NOT NULL, ended TEXT,
        request_id TEXT, response_id TEXT, input_tokens INTEGER, output_tokens INTEGER,
        actual INTEGER, backend TEXT, note TEXT
      );
      CREATE INDEX IF NOT EXISTS architecture_trials_cycle ON architecture_trials(cycle, phase, provider);
      CREATE INDEX IF NOT EXISTS architecture_calls_trial ON architecture_calls(trial);
      CREATE INDEX IF NOT EXISTS architecture_calls_response ON architecture_calls(response_id);
      CREATE TABLE IF NOT EXISTS architecture_events (
        trial TEXT NOT NULL REFERENCES architecture_trials(id), seq INTEGER NOT NULL,
        event TEXT NOT NULL, PRIMARY KEY (trial, seq)
      );
      CREATE TABLE IF NOT EXISTS architecture_confirmations (
        cycle TEXT NOT NULL REFERENCES architecture_cycles(cycle), provider TEXT NOT NULL, model TEXT NOT NULL,
        corpus TEXT NOT NULL, plan TEXT NOT NULL, PRIMARY KEY (cycle, provider, model, corpus)
      );
    `);
  }

  transaction(run) {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = run();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  bind(cycle, envelope) {
    if (!cycle || !amount(envelope.total) || !['gateway', 'openai', 'offline'].every(provider => amount(envelope[provider])) ||
        envelope.total > cycleCeiling || envelope.gateway + envelope.openai > envelope.total || envelope.offline !== 0) {
      throw new Error('Invalid fixed cycle envelope');
    }
    this.transaction(() => {
      const bytes = canonical(envelope);
      this.db.prepare('INSERT OR IGNORE INTO architecture_cycles VALUES (?,?)').run(cycle, bytes);
      if (this.db.prepare('SELECT envelope FROM architecture_cycles WHERE cycle=?').get(cycle).envelope !== bytes) {
        throw new Error('Cycle envelope is already frozen');
      }
    });
  }

  claim({ id, cycle, phase, provider, plan, cap, started }) {
    if (!Object.hasOwn(phaseCeilings, phase) || !['offline', 'gateway', 'openai'].includes(provider) || !amount(cap)) {
      throw new Error('Invalid episode reservation');
    }
    return this.transaction(() => {
      const prior = this.db.prepare('SELECT plan FROM architecture_trials WHERE id=?').get(id);
      if (prior) {
        if (prior.plan !== plan) throw new Error('Episode ID already belongs to a different plan');
        return false;
      }
      const row = this.db.prepare('SELECT envelope FROM architecture_cycles WHERE cycle=?').get(cycle);
      if (!row) throw new Error('Cycle envelope was never bound');
      const envelope = JSON.parse(row.envelope);
      const liabilities = this.liability(cycle);
      const sum = predicate => liabilities.filter(predicate).reduce((total, item) => total + item.amount, 0);
      if (cap + sum(() => true) > envelope.total || cap + sum(x => x.provider === provider) > envelope[provider] ||
          cap + sum(x => x.phase === phase) > phaseCeilings[phase]) throw new Error('Episode ceiling exceeds remaining funds');
      this.db.prepare(`INSERT INTO architecture_trials (id, cycle, phase, provider, plan, cap, remaining, started)
        VALUES (?,?,?,?,?,?,?,?)`).run(id, cycle, phase, provider, plan, cap, cap, started);
      return true;
    });
  }

  reserve({ id, trial, node, quote, request, inputBound, outputBound, started }) {
    if (!amount(quote) || quote === 0 || !amount(inputBound) || !amount(outputBound)) throw new Error('Invalid request reservation');
    return this.transaction(() => {
      const requestHash = digest(request);
      const seen = this.db.prepare('SELECT request_sha256 FROM architecture_calls WHERE id=?').get(id);
      if (seen) {
        if (seen.request_sha256 !== requestHash) throw new Error('Request ID reused with changed payload');
        return false;
      }
      const updated = this.db.prepare(`UPDATE architecture_trials SET remaining=remaining-?
        WHERE id=? AND remaining>=? AND ended IS NULL`).run(quote, trial, quote);
      if (updated.changes !== 1) throw new Error('Branch cannot reserve from the episode ceiling');
      this.db.prepare(`INSERT INTO architecture_calls
        (id, trial, node, quote, status, request_sha256, input_bound, output_bound, started)
        VALUES (?,?,?,?,?,?,?,?,?)`).run(id, trial, node, quote, 'pending', requestHash, inputBound, outputBound, started);
      return true;
    });
  }

  note({ id, requestId = null, responseId = null, note, ended }) {
    this.db.prepare(`UPDATE architecture_calls SET request_id=?,response_id=?,note=?,ended=?
      WHERE id=? AND status='pending'`).run(requestId, responseId, note, ended, id);
  }

  settle({ id, requestId, responseId, inputTokens, outputTokens, actual, backend, ended, note = null }) {
    if (!responseId || ![inputTokens, outputTokens, actual].every(amount) || !backend) throw new Error('Incomplete provider receipt');
    return this.transaction(() => {
      const row = this.db.prepare(`SELECT c.*,t.cycle,t.provider FROM architecture_calls c
        JOIN architecture_trials t ON c.trial=t.id WHERE c.id=?`).get(id);
      if (!row) throw new Error('Unknown reservation');
      if (row.status !== 'pending') {
        if (row.response_id !== responseId || (row.status === 'estimated' && row.actual !== actual)) throw new Error('Conflicting settled receipt');
        return row.status;
      }
      const duplicate = this.db.prepare(`SELECT c.actual FROM architecture_calls c JOIN architecture_trials t ON c.trial=t.id
        WHERE t.provider=? AND c.response_id=? AND c.status='estimated'`).get(row.provider, responseId);
      if (duplicate && duplicate.actual !== actual) throw new Error('Duplicate response has conflicting usage');
      const status = duplicate ? 'duplicate' : 'estimated';
      const debited = duplicate ? 0 : actual;
      const overrun = inputTokens > row.input_bound || outputTokens > row.output_bound || actual > row.quote;
      this.db.prepare(`UPDATE architecture_calls SET status=?,request_id=?,response_id=?,input_tokens=?,output_tokens=?,
        actual=?,backend=?,ended=?,note=? WHERE id=?`).run(status, requestId, responseId, inputTokens, outputTokens,
        debited, backend, ended, overrun ? 'provider-overrun' : note, id);
      return overrun ? 'provider-overrun' : status;
    });
  }

  finish(id, trace, ended) {
    const updated = this.db.prepare('UPDATE architecture_trials SET remaining=0,ended=?,trace=? WHERE id=? AND ended IS NULL')
      .run(ended, JSON.stringify(trace), id);
    if (updated.changes !== 1) throw new Error('Episode was already final');
  }

  append(id, event) {
    this.db.prepare('INSERT INTO architecture_events VALUES (?,?,?)').run(id, event.seq, JSON.stringify(event));
  }

  partialEvents(plan) {
    return this.db.prepare(`SELECT t.id AS trial, e.event FROM architecture_events e
      JOIN architecture_trials t ON e.trial=t.id WHERE t.plan=? AND t.ended IS NULL ORDER BY t.rowid,e.seq`).all(plan)
      .map(row => ({ trial: row.trial, event: JSON.parse(row.event) }));
  }

  confirm(cycle, provider, model, corpus, plan) {
    this.transaction(() => {
      this.db.prepare('INSERT OR IGNORE INTO architecture_confirmations VALUES (?,?,?,?,?)').run(cycle, provider, model, corpus, plan);
      if (this.db.prepare(`SELECT plan FROM architecture_confirmations WHERE cycle=? AND provider=? AND model=? AND corpus=?`)
        .get(cycle, provider, model, corpus).plan !== plan) throw new Error('This live holdout already has a frozen confirmation schedule');
    });
  }

  liability(cycle) {
    return this.db.prepare(`SELECT t.phase,t.provider,SUM(t.remaining+COALESCE((SELECT SUM(
      CASE WHEN status='pending' THEN quote ELSE actual END) FROM architecture_calls WHERE trial=t.id),0)) AS amount
      FROM architecture_trials t WHERE cycle=? GROUP BY t.phase,t.provider`).all(cycle);
  }

  unsettled(cycle, provider) {
    return this.db.prepare(`SELECT COALESCE(SUM(t.remaining+COALESCE((SELECT SUM(c.quote)
      FROM architecture_calls c WHERE c.trial=t.id AND c.status='pending'),0)),0) AS amount
      FROM architecture_trials t WHERE t.cycle=? AND t.provider=?`).get(cycle, provider).amount;
  }

  rows(plan) {
    return this.db.prepare('SELECT * FROM architecture_trials WHERE plan=? ORDER BY rowid').all(plan);
  }

  calls(plan) {
    return this.db.prepare(`SELECT t.phase,t.provider,c.* FROM architecture_calls c JOIN architecture_trials t
      ON c.trial=t.id WHERE t.plan=? ORDER BY c.rowid`).all(plan);
  }

  close() { this.db.close(); }
}
