# Coordination under matched budgets

## Questions and order

1. On which task families does coordination change accuracy relative to a direct call?
2. At equal tool access and budget, which gains survive a held-out comparison?
3. What latency and cost accompany each confirmed change?

## Hypotheses

An independent check may help when a task has separable, verifiable steps. When the base workflow already solves each case, extra stages may only add cost. Both propositions remain conditional.

## Reasoning

The [first confirmation](../../results/2026/12-03/architecture-live-gateway/README.md) found an accuracy tie. The [public benchmark](../../results/2026/12-04/public-benchmarks-v1/README.md) reports different leaders by family. Pooling them could hide where a change helps.

## Method

Follow the [graph protocol](../../references/architecture-plan03.md) and [matched contrasts](../../references/factorial-contrasts.md). Preselect tasks, budgets and comparisons before looking at holdouts. Report paired outcomes, latency, cost and missing cases per family. Stop a comparison if task identities, exposure or budget cannot be matched.

## Evidence and status

The linked studies are historical. The next comparison needs the original [campaign archives](../../../SOURCES.md) or an independently identified cohort. A synthetic replay alone cannot establish live performance.
