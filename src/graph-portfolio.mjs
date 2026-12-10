import { seal, unseal } from './graph-contract.mjs';

const cent = 10_000;
const limitCents = 15_000;
const providerOrder = ['gateway', 'openai'];
const rosters = {
  first: { cpo: 65, hrbench: 40, architectures: 30, apis: 15 },
  monthly: { cpo: 60, hrbench: 40, architectures: 35, apis: 15 },
};

function balance(credits, pending) {
  if ([credits, pending].some(amount => !Number.isSafeInteger(amount) || amount < 0)) throw new Error('Invalid credit or unresolved liability');
  return Math.floor(Math.max(0, credits - pending) / cent);
}

export function allocatePortfolio({ cycle, schedule = 'first', credits, pending = { gateway: 0, openai: 0 } }) {
  if (!Object.hasOwn(rosters, schedule) || typeof cycle !== 'string' || !/^[a-zA-Z0-9_-]+$/.test(cycle)) {
    throw new Error('Invalid portfolio cycle');
  }
  const roster = rosters[schedule];
  const available = Object.fromEntries(providerOrder.map(provider => [provider, balance(credits[provider], pending[provider])]));
  const funded = Math.min(limitCents, available.gateway + available.openai);
  const caps = Object.fromEntries(Object.entries(roster).map(([name, weight]) => [name, Math.floor(funded * weight / 150)]));
  const shares = Object.fromEntries(Object.keys(roster).map(name => [name, { gateway: 0, openai: 0 }]));
  const apis = Math.min(caps.apis, available.openai);
  shares.apis.openai = apis;
  const gateway = Math.min(available.gateway, funded - apis);
  const pools = { gateway, openai: Math.min(available.openai - apis, funded - apis - gateway) };
  const weighted = Object.entries(roster).filter(([name]) => name !== 'apis');
  const weightTotal = weighted.reduce((sum, [, weight]) => sum + weight, 0);
  for (const provider of providerOrder) {
    for (const [name, weight] of weighted) {
      const current = shares[name].gateway + shares[name].openai;
      shares[name][provider] = Math.min(caps[name] - current, Math.floor(pools[provider] * weight / weightTotal));
    }
  }
  const plans = Object.fromEntries(Object.entries(shares).map(([name, split]) => [name, {
    cap: caps[name] * cent, gateway: split.gateway * cent, openai: split.openai * cent,
    total: (split.gateway + split.openai) * cent,
  }]));
  const unallocated = Object.fromEntries(providerOrder.map(provider => [provider,
    available[provider] * cent - Object.values(plans).reduce((sum, plan) => sum + plan[provider], 0)]));
  return seal({ version: 'ArchitecturePortfolio/v1', cycle, schedule, credits, pending, fundedMicrousd: funded * cent, plans, unallocated });
}

export function validatePortfolio(value) {
  const { cycle, schedule, credits, pending } = unseal(value);
  if (value.sha256 !== allocatePortfolio({ cycle, schedule, credits, pending }).sha256) throw new Error('Portfolio allocation differs from its fixed inputs');
  return value;
}

export function architectureEnvelope(allocation, cycle) {
  const { plans: { architectures }, cycle: bindings } = validatePortfolio(allocation);
  if (cycle !== bindings) throw new Error('Portfolio allocation belongs to another cycle');
  const { total, gateway, openai } = architectures;
  return { total, gateway, openai, offline: 0, portfolioSha256: allocation.sha256 };
}
