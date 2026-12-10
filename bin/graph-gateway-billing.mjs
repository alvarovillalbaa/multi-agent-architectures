import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { digest, seal, unseal } from '../src/graph-contract.mjs';
import { actorModel } from '../src/graph-live.mjs';

const generation = /^gen_[0-9A-HJKMNP-TV-Z]{26}$/;
const { values, positionals } = parseArgs({ allowPositionals: true, options: { out: { type: 'string' }, parallel: { type: 'string' } } });
const key = process.env.AI_GATEWAY_API_KEY;
if (!key || !values.out || !positionals.length) {
  throw new Error('Provide AI_GATEWAY_API_KEY, --out and one or more Gateway run directories');
}
const parallel = values.parallel === undefined ? 4 : Number(values.parallel);
if (!Number.isInteger(parallel) || parallel < 1 || parallel > 12) throw new Error('Use 1–12 parallel billing lookups');

const seen = new Set();
const archives = [];
for (const dir of positionals) {
  const plan = JSON.parse(await readFile(join(dir, 'plan.json'), 'utf8'));
  unseal(plan);
  if (plan.provider !== 'gateway') throw new Error('Expected a sealed Gateway archive');
  const trials = new Map(plan.trials.map(trial => [trial.id, trial]));
  const receipts = (await readFile(join(dir, 'receipts.jsonl'), 'utf8')).split('\n').filter(Boolean).map(JSON.parse);
  const source = [];
  for (const receipt of receipts) {
    const trial = trials.get(receipt.trial);
    if (!trial || receipt.provider !== plan.provider) throw new Error('Unbound Gateway receipt');
    const stratum = trial.task.stratum ?? trial.task.family;
    if (typeof stratum !== 'string') throw new Error('Gateway receipt lacks a task stratum or protocol family');
    const id = receipt.response_id;
    if (id && seen.has(id)) continue;
    if (id) seen.add(id);
    source.push({ id, trial: trial.id, arm: trial.arm, stratum,
      model: actorModel(trial, receipt.node.split('/')[1]), expectedBackend: trial.gatewayBackend,
      estimateMicrousd: receipt.actual, reservedMicrousd: receipt.quote });
  }
  archives.push({ planSha256: plan.sha256, phase: plan.phase, receiptSha256: digest(receipts), source });
}

async function lookup(entry) {
  if (!generation.test(entry.id ?? '')) return { ...entry, status: 'generation-id-unavailable' };
  const url = new URL('https://ai-gateway.vercel.sh/v1/generation');
  url.searchParams.set('id', entry.id);
  let status = 'lookup-unavailable';
  for (const delay of [0, 1000, 3000]) {
    if (delay) await wait(delay);
    try {
      const response = await fetch(url, { method: 'GET', redirect: 'error', signal: AbortSignal.timeout(8000),
        headers: { authorization: 'Bearer ' + key, accept: 'application/json' } });
      if (response.status === 404 || response.status === 429 || response.status >= 500) {
        status = 'http-' + response.status;
        continue;
      }
      if (!response.ok) return { ...entry, status: 'http-' + response.status };
      const { data } = await response.json();
      if (data?.id !== entry.id || !Number.isFinite(data.total_cost) || data.total_cost < 0 ||
          typeof data.is_byok !== 'boolean' || typeof data.provider_name !== 'string' || typeof data.model !== 'string') {
        return { ...entry, status: 'invalid-generation' };
      }
      const matched = !data.is_byok && data.model === entry.model && data.provider_name === entry.expectedBackend &&
        data.total_cost <= entry.reservedMicrousd / 1e6;
      return { ...entry, status: matched ? 'verified' : 'mismatch', billedUsd: data.total_cost,
        provider: data.provider_name, reportedModel: data.model, byok: data.is_byok,
        inputTokens: data.tokens_prompt ?? null, outputTokens: data.tokens_completion ?? null,
        finishReason: data.finish_reason ?? null, generationMs: data.generation_time ?? null };
    } catch (error) {
      status = error.cause?.code ?? error.code ?? error.name;
    }
  }
  return { ...entry, status };
}

const reconciled = [];
for (const { source, ...archive } of archives) {
  const generations = [];
  for (let offset = 0; offset < source.length; offset += parallel) {
    generations.push(...await Promise.all(source.slice(offset, offset + parallel).map(lookup)));
  }
  reconciled.push({ ...archive, generations });
}
const all = reconciled.flatMap(archive => archive.generations);
const verified = all.filter(item => item.status === 'verified').length;
const reported = all.filter(item => item.billedUsd !== undefined);
const receipt = seal({ version: 'ArchitectureGatewayBilling/v1', checked: new Date().toISOString(), archives: reconciled,
  generations: all.length, verified, reportedBilledUsd: Number(reported.reduce((sum, item) => sum + item.billedUsd, 0).toFixed(9)),
  unverified: all.length - verified });
await writeFile(values.out, JSON.stringify(receipt, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
console.log(JSON.stringify({ sha256: receipt.sha256, generations: receipt.generations, verified,
  reportedBilledUsd: receipt.reportedBilledUsd, unverified: receipt.unverified }));
if (verified !== all.length || !all.length) process.exitCode = 1;
