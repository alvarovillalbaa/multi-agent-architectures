# Multi-agent architecture census and live comparison

This expansion implements the original Token Spend brief as an architecture space that can be enumerated or authored by a model. It uses the same graph engine for generated, reference, and model-authored designs. The census includes disconnected graphs and bidirectional edges. The live study tests representative designs and asks whether the strongest model-authored candidate transfers to harder tasks. [Original Notion brief](https://app.notion.com/p/41ba1ee8bd0680e3889dcc61a28a0df5) · [Representation and source crosswalk](../../../../references/topology-universe.md)

## Exhaustive offline coverage

| Agent vertices | Loopless directed graphs up to renaming | Acyclic | Cyclic |
| ---: | ---: | ---: | ---: |
| 1 | 1 | 1 | 0 |
| 2 | 3 | 2 | 1 |
| 3 | 16 | 6 | 10 |
| 4 | 218 | 31 | 187 |
| 5 | 9,608 | 302 | 9,306 |
| Total | **9,846** | **342** | **9,504** |

The five-vertex pass accounted for all 1,048,576 labeled adjacency matrices and retained one representative per renaming. It executed 118,152 trials across six fixtures and two execution modes. An earlier pass executed 15,336 trials across 540 topologies, 70 role, memory, or scheduler variants, and 29 named references. Its 12 fixtures were separate from the six in the five-vertex pass. Each pass includes instructions, objective pursuit, and judging. [Five-vertex manifest](digraph-five/manifest.json) · [Compressed results](digraph-five/results.jsonl.gz) · [Aggregate report](digraph-five/report.json) · [Policy and reference report](census/report.json)

Three observations concern the executor and the declared simulator.

- On the seven representative topologies, serial scheduling took 45.33 logical ticks on average versus 27.55 for the same topologies with concurrency four. Both got 77/84 correct in the normal scenario. These clocks measure scripted scheduling.
- The first declared agent fault left 6,468 of 6,480 base-topology trials able to produce an artifact in the smaller census, while correct results fell from 6,408 to 5,569. Those compiled edges deliberately admit a failed predecessor. In the strict reference chain, the same injection blocked all 12 artifacts. Completion and correctness measure different responses to the fault.
- In the five-vertex pass, the cyclic profile ran ten agent stages per trial by construction, compared with five in the acyclic profile. Its scripted accuracy was 55,283/55,836 in both scenarios. Fixture actors sometimes inherit a score-verified proposal and otherwise draw from a scripted solver. This success rate is specific to the simulator, including its response and fault assumptions.

## Model authorship and live development

Gemini 4 Hydrogen on the pinned Google backend produced three admissible designs. Two use the same fan-in skeleton and differ in visibility, role configuration, and when they proceed to synthesis. The third uses two execution rounds on a reciprocal three-agent graph. Each design was compiled and evaluated on the matched development tasks. The runtime selector also ran on those tasks, choosing whether to open a bounded revision after the initial answer. [Designer replies](designer/designs.json) · [Judging design](designer-judge/designs.json) · [Authored design comparison](authored/report.md)

| Development arm | Correct | Estimated cost per correct answer | p95 on three observations |
| --- | ---: | ---: | ---: |
| Direct | 3/3 | $0.004395 | 4.39 s |
| Same-agent review | 3/3 | $0.009530 | 8.21 s |
| Runtime revision selector | 3/3 | $0.008884 | 7.67 s |
| Model-designed early-join board council | 3/3 | $0.019317 | 12.57 s |
| Model-designed board council with split visibility | 3/3 | $0.022202 | 15.87 s |
| Model-designed feedback graph | 3/3 | $0.042621 | 14.06 s |

The early-join board council advanced because it tied the other generated designs on accuracy and critical failures and had the lowest estimated cost. The two-worker independent, chain, board-and-skills chain, two-round feedback, and both single-agent controls also solved all three simpler development tasks in the breadth block. [Breadth comparison](breadth/report.md) · [Frozen candidate ranking](challenge-plan.json)

A separate allocation block compared quorum, bid-based assignment, first-claim queue, and simulated escalation against the direct and same-agent controls. The bid-based arm completed and solved two of three tasks. The other arms each solved three. Quorum and the first-claim queue cancelled six calls in total, so their final cost remains open. [Allocation comparison](allocations/report.md)

The first designer export encountered a scoring error after the goal-design reply was already recorded. Its proposal was recovered from the execution journal, validated, and included in the live comparison. The first design has a complete native trace. The judging design was dispatched in a separate run with the scorer input corrected. The recovered goal-design reply has provider billing and a journal trail. [Partial journal](designer/interrupted.jsonl) · [Original designer receipts](designer/receipts.jsonl)

## Harder matched holdout

The six fresh tasks included a constrained multi-leg itinerary, a larger dependent portfolio, and an eight-record disclosure audit. The designer saw none of these tasks.

| Arm with 1,024 output tokens per request | Instructions | Goals | Judges | Total | Estimated cost per correct answer | p95 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Direct | 1/2 | 0/2 | 2/2 | 3/6 | $0.014870 | 5.25 s |
| Same-agent review | 0/2 | 0/2 | 2/2 | 2/6 | $0.025763 | 5.79 s |
| Model-designed early-join board council | 2/2 | 0/2 | 2/2 | 4/6 | $0.039821 | 18.16 s |

The model-designed council gained one itinerary result over the direct call and two over same-agent review. Each arm failed to return an artifact on both goal tasks. Gateway reported termination by length for all 15 failed actor responses. Fourteen had no visible completion tokens, and one had 30. Each recorded 1,024 billable output tokens. The matched sample remains below the eight independent pairs per stratum required for the promotion interval, and the council carried a higher per-correct cost and observed p95. [Holdout report](challenge/report.md) · [Paired outcomes and failure counts](challenge/report.json) · [Gateway generation metadata](main-billing.json)

## Output-limit diagnostic and operating rule

The diagnostic repeated the four previously observed instruction and goal tasks with 2,048 output tokens. The judge tasks already completed at the lower limit and were outside this diagnostic.

| Arm | Correct at 1,024 tokens | Correct at 2,048 tokens | Change |
| --- | ---: | ---: | ---: |
| Direct | 1/4 | 2/4 | +1 |
| Same-agent review | 0/4 | 3/4 | +3 |
| Model-designed early-join board council | 2/4 | 2/4 | 0 |

All three arms solved both itineraries at 2,048 tokens. Same-agent review alone solved one of the two larger portfolio tasks. The council’s advantage over a direct call disappeared on this rerun. These comparisons reuse known tasks and have one trial per cell and limit. The paired diagnostic covers two strata. [Paired output-limit report](output-comparison.json) · [Diagnostic traces](output-diagnostic/runs.jsonl)

Keep the direct call as the starting point for the simpler cases and the deterministic judge cases represented here. For a constrained instruction or goal that exhausts output capacity, measure more headroom and single-agent review before paying for coordination. Retain the board council as a candidate for partitioned evidence and harder cases with independent work. Compare it with both controls on a fresh cohort before adopting it. The next confirmation needs at least eight independent pairs in each stratum under the predeclared promotion rule.

## Spend and verification

The expansion ran 84 live scoring trials across nine unique synthetic tasks, plus three metered design calls. Repeated controls and the output-limit rerun account for the difference between trials and tasks. There were 69 completed trials and 15 recorded errors. Gateway confirmed **$1.251825** across 208 generations. Six cancelled calls retain **$0.106108** in request reserves. The interrupted designer export retains another **$0.007082** of unused episode reserve in the ledger. The original $3.01 architectures envelope had **$1.053663** left after earlier and current costs and reserves. Direct OpenAI usage was $0. [Main billing](main-billing.json) · [Diagnostic billing](output-diagnostic-billing.json) · [Final wallet probe](final-provider-metadata.json)

Both censuses regenerated their results without credentials, including the decompressed byte digest of the 118,152-trial archive. The live reports replayed with frozen traces. The partial design was read back from its journal. The corrected holdout exporter resumed with zero new calls. All 73 local tests passed. [Verification receipt](verification.json)

## Local reproduction

Run offline verification from the project directory with credentials removed.

```bash
base=docs/results/2026/12-04/topology-universe-v1
env -i PATH="$PATH" node bin/topology-census.mjs verify "$base/census"
env -i PATH="$PATH" node bin/topology-five.mjs verify "$base/digraph-five"
env -i PATH="$PATH" node bin/topology-live.mjs replay-design --out "$base/designer"
env -i PATH="$PATH" node bin/topology-live.mjs replay-design --out "$base/designer-judge"
env -i PATH="$PATH" node bin/graph-bench.mjs replay --input "$base/authored"
env -i PATH="$PATH" node bin/topology-live.mjs challenge-replay --out "$base/challenge"
env -i PATH="$PATH" node bin/topology-live.mjs challenge-replay --out "$base/output-diagnostic"
```

The Storage Guard measured 4.3 GiB free with a 31 GiB requirement for the 1 GiB operation. LAB’s standing authorization covered the bounded workspace artifacts. The expansion used existing dependencies and the existing shared ledger. [LAB authorization](../../../../../../lab/docs/runbooks/lab-storage-exceptions.md)
