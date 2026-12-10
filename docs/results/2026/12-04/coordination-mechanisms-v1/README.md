# Audit of multi-agent coordination mechanisms

The follow-on study addresses the optimization, agreement, workflow durability, and live evaluation gaps recorded below. [Coordination protocol and model benchmark](../coordination-benchmark-v2/README.md)

This audit covers **59 executable coordination patterns**, including 38 graphs in the benchmark executor and 21 bounded protocol simulations. The earlier census covered graph shapes. This inventory measures the additional behavior that a graph shape alone cannot express, including ownership, admission, routing, state, and recovery. Each counted pattern has a trace that demonstrates its defining behavior. [Architecture-space report](../topology-universe-v1/README.md) · [Manifest](manifest.json) · [Machine-readable results](report.json)

## Inventory

| Family | Native graphs | Protocol simulations | Counted mechanisms |
| --- | ---: | ---: | --- |
| Delegation | 3 | 0 | Sequential ownership handoff, nested agents as tools, specialist handoff with return to original owner. |
| Aggregation | 5 | 1 | Specialist council, hybrid weighted committee, independent majority ensemble, hierarchical map and reduce, layered jury, federated sufficient statistics. |
| Scheduling | 5 | 0 | Required-subset join, cancelling quorum, sequential message pipeline, full dependency diamond, first-success race. |
| Review and feedback | 5 | 0 | Debate and arbitration, bounded critic loop, automatic referee on disagreement, blind review, alternating author–critic refinement. |
| Communication | 3 | 3 | Fixed-neighbor exchange, all-to-all exchange, scope-filtered broker, topic subscriptions, durable mailbox, bounded gossip. |
| Shared state | 2 | 5 | Versioned blackboard, team-memory relay, associative tuple space, majority log commit, convergent replicas, stigmergic routing, event-sourced projection. |
| Adaptation | 3 | 0 | Upfront routing, post-result revision activation, dynamic team formation and retirement. |
| Allocation | 1 | 7 | First-claim queue, exclusive token ring, expiring lease, coalition selection, bilateral negotiation, Contract Net, double auction, work stealing. |
| Governance | 5 | 2 | Human escalation, tool-mediated stages, post-answer audit, two-signature release, authorized tool effect, term-fenced election, two-phase commit. |
| Resilience | 6 | 3 | All-settled collection, cold standby, retry before failover, race then independent verification, repair after rejection, retained draft, compensating saga, circuit breaker, active-passive checkpoint recovery. |
| **Total** | **38** | **21** | **59** |

The audit accounted for all 29 entries in the original registry. Seventeen count directly. Five group under another entry because they vary routing policy, whiteboard behavior, or the bid-and-award mechanism. Seven are single-agent controls or support scenarios. The new implementation adds 21 native graph compositions and 21 protocol simulations. For native graphs, the runner verifies at least two distinct agent roles, a distinct structural signature with normalized global limits, and a behavior-specific assertion. [Registry crosswalk and graph definitions](manifest.json)

## What ran and what it showed

- **Native graphs:** 220 common-fixture comparisons and 38 mechanism-specific demonstrations. The common run uses six synthetic tasks across instruction, goal, and judge strata. The two itinerary-side-effect designs run the two applicable instruction fixtures. All 220 trials produced artifacts and 180 met their fixture scorers. Scripted actors make those scores evidence about graph execution and grading under fixture assumptions.
- **Protocol simulations:** 42 runs across nominal and perturbed settings. Contract Net reassigned a declined award. An expired task lease rejected the previous owner’s submission. The replicated commit withheld a log entry when it lacked a majority, while two-phase commit released a prepared participant when the other voted to abort. The saga unwound effects already applied, in reverse order. These are bounded models of the specified mechanisms.
- **Scheduler evidence:** The required-subset join began at logical tick 3 while the optional predecessor continued through tick 14. The first-success race accepted its first result at tick 1 and recorded the cancelled worker’s late result at tick 50. The quorum waited for two results and kept the third worker’s late evidence. The background audit finished after the main answer was available. [Compressed traces](traces.jsonl.gz)

No provider calls were made for this audit. The 21 protocol simulators exercise coordination transitions with scripted participants. The 38 native designs use the ordinary graph engine and can be exported from the manifest for `graph-bench.mjs plan --graph`. The prior live evidence covers a narrower sample and is indexed separately. [Live comparisons](../topology-universe-v1/README.md)

## Coverage limits

This is a catalog of tested mechanisms, with examples and variants grouped by execution behavior. Larger compositions, learned routing, belief–desire–intention agents, distributed constraint optimization, Byzantine consensus, and durable multi-user workflows remain outside this audit. Protocol deployment would also require evidence for longer partitions, process restarts, and external state. [Architecture-space boundary and model-design grammar](../../../../references/topology-universe.md)

The workflow patterns draw on the original project brief, production coordination modes, and the published mechanisms relevant to the tested constructs. The protocol simulations implement the transitions listed above. [Token Spend brief](https://app.notion.com/p/41ba1ee8bd0680e3889dcc61a28a0df5) · [Clous coordination](https://github.com/clous-ai/cloush-server/blob/0b6957bc53dbd5815a19263d0910610ae2b588fc/docs/cookbooks/agents/agentic_coordination.md) · [Anthropic workflow patterns](https://www.anthropic.com/research/building-effective-agents) · [MapReduce](https://research.google/pubs/mapreduce-simplified-data-processing-on-large-clusters/) · [Contract Net](https://reidgsmith.com/The_Contract_Net_Protocol_Dec-1980.pdf) · [Linda](https://cseweb.ucsd.edu/groups/csag/html/teaching/cse291s03/Readings/p80-gelernter.pdf) · [Epidemic dissemination](https://doi.org/10.1145/41840.41841) · [Raft](https://raft.github.io/raft.pdf) · [CRDTs](https://asc.di.fct.unl.pt/~nmp/pubs/tr-inria-2011.pdf) · [Sagas](https://www.cs.princeton.edu/techreports/1987/070.pdf)

## Reproduce locally

```bash
archive=docs/results/2026/12-04/coordination-mechanisms-v1
env -i PATH="$PATH" node bin/coordination-audit.mjs verify "$archive"
```

Verification reran the fixtures, invoked native replay on every graph trial, and matched the sealed manifest, compressed trace archive, and result bytes. All 73 project tests passed. Storage Guard measured 1.6 GiB free with a 31 GiB requirement for the 1 GiB preflight. LAB’s standing exception covered the run. The archive uses under 1 MiB and the run reused the installed dependencies. [LAB authorization](../../../../../../lab/docs/runbooks/lab-storage-exceptions.md)
