# Coordination protocol and model benchmark

This study extends the 59-pattern inventory with exact and approximate distributed optimization, authenticated synchronous Byzantine agreement, and signed durable workflows. It measures the four additions with deterministic mechanism tests and separately compares model-bearing implementations. The live architecture matrix uses Gemini 4 Hydrogen on the pinned Google backend through Gateway and its own $8 credit envelope. [Original inventory](../coordination-mechanisms-v1/README.md) · [Protocol contracts and assumptions](../../../../references/coordination-protocols.md) · [Gateway calibration](calibration-qualified.json)

## Mechanism results

| Mechanism | Reproduced evidence | Boundary |
| --- | --- | --- |
| DPOP | The score and decoded feasible assignment matched the exhaustive optimum on all 96 seeded tree, loopy, and disconnected cases. Separate cases covered ties, infeasibility, and a dropped utility packet. | Bounded pairwise constraints and logical agent messaging. |
| Max-Sum | Decoded optimal results on 31/32 trees, 24/32 loopy graphs, and 29/32 disconnected graphs. Five loopy cases decoded infeasible assignments. A dedicated tie fixture stabilized yet decoded an infeasible assignment. | Twelve-round cap and independent local argmax at decode time. |
| Byzantine agreement | Honest replicas agreed in all 110 four- and seven-member configurations tested. Unanimous honest inputs preserved their value. Equivocation was excluded, and 66 forged, late, or duplicate-signer deliveries were rejected. | Fixed membership, authenticated messages, honest deliveries by round deadlines, up to one or two faulty replicas in the respective groups. |
| Durable multi-user workflow | Four workflows exercised approval, withdrawal, rejection, and expiry. Separate processes contended for the same version. The authorized operation survived the crash between effect delivery and acknowledgement. Lease recovery produced one durable effect. | Synthetic local effect destination with a real idempotency key and signed fixture identities. |

For DPOP, the largest utility message occupied 3 cells in the measured trees and 27 in the loopy cases. Message dimensions grow with the separator. Max-Sum can reduce table width and gives up the exact guarantee on the loopy and tied cases represented here. The Byzantine result tests agreement and the tested validity conditions under the declared network model. The workflow result boxes authority and effect delivery into separate durable transitions. [Protocol metrics](protocol-report.json) · [Compressed protocol traces](protocol-traces.jsonl.gz) · [Workflow process, race, and restart evidence](workflow-process-evidence.json)

## Native architecture breadth

The provider ran all **38 native mechanisms and three controls** on six development fixtures across instructions, goals, and judges. Two itinerary-effect arms ran the two instruction fixtures applicable to them. All 238 scheduled trials have traces. There were 225 completed trials and 220 correct results. Thirty-three arms solved every task they attempted. The direct, same-agent tool, and same-agent review controls each solved 6/6. [Breadth results](breadth/report.json) · [Coverage and actor activation](breadth-coverage.csv)

On the common six-case cohort with complete cost records, the observed Pareto set was cold failover and retry before fallback. Neither activated a backup agent on these cases. Their lowest observed costs therefore describe the standby path. The matched coverage table uses the same tasks for every arm on that frontier and keeps unresolved cancellation costs separate. The native report additionally contains results for the itinerary-only arms. [Comparable subset and frontier](breadth-comparable.json)

The fresh holdout plan froze team memory as the lowest-estimated-cost tied design that activated multiple agents on every development task. It also retained the strongest standby design and two single-agent controls. An earlier unexecuted plan had selected the standby alone. The holdout fixtures were held out of the model calls used for selection. [Final selection and schedule](confirmation-matched-plan.json)

## Fresh holdout

All 96 trials measured eight new tasks in each of the instruction, goal, and judge strata. The four arms used the same tasks and the same 2,048-token request cap. Their agent counts and actual costs varied by architecture.

| Arm | Correct | Estimated cost across 24 tasks | Observed p95 |
| --- | ---: | ---: | ---: |
| Direct | 24/24 | $0.188364 | 9.81 s |
| Same-agent review | 23/24 | $0.393642 | 19.84 s |
| Team memory | 24/24 | $0.315534 | 16.58 s |
| Retry before fallback | 24/24 | $0.183449 | 9.35 s |

Team memory and direct tied on every task. Team memory cost 68% more in this sample. Its one-answer edge over same-agent review was 4.2 percentage points with a paired interval of 0 to 12.5 points. Retry before fallback stayed on its primary path in all 24 cases. These observations support direct execution as the default in the represented tasks. They leave the value of standby recovery to fault-conditioned experiments. The all-tied pairs yield a zero-width empirical bootstrap interval for these observations and provide limited evidence about unseen tasks. [Holdout metrics and paired intervals](confirmation/report.json)

## Model-bearing protocol comparisons

| Application | Matched tasks | Direct correct | Protocol correct | Estimated direct cost | Estimated protocol cost |
| --- | ---: | ---: | ---: | ---: | ---: |
| Extract utility factors, then solve with DPOP | 8 | 8 | 8 | $0.057838 | $0.029691 |
| Aggregate authenticated live proposals with one Byzantine participant | 8 | 8 | 8 | $0.013217 | $0.040300 |
| Reopen a workflow between scoped, signed approval decisions | 8 | 8 | 8 | $0.017042 | $0.025539 |

DPOP reached the same score at 49% lower estimated inference cost on the eight instances in this block. It used more input tokens and fewer output tokens. Reusing the same eight model-extracted factor sets, bounded Max-Sum found the optimum on one instance and stabilized on one. The second solver comparison required no new model calls. The live agreement and workflow arms matched direct-answer accuracy and demonstrated control properties with higher measured inference cost. [Live protocol pairs](protocol-live-core/report.json) · [Max-Sum on the same extracted inputs](max-sum-live-replay.json)

For all 21 older protocol simulations, the direct arm predicted the resulting state and the protocol arm classified input for the simulator, which then produced the scored state. The original run yielded 41 complete matched pairs. Direct answered 41/41 and the protocol arm 40/41. The protocol-arm miss was an invalid model output on topic subscription. The final gossip perturbation pair lost its local trace during a database write failure. Both existing reservations were retained, and the 82 recorded trials were exported without resending. Both arms then solved both fresh gossip scenarios. The new cases provide perturbation coverage while preserving the original missing pair. [Catalog pairs and unmeasured rows](protocol-live-catalog/snapshot-c2a2880a90fedd1f/report.json) · [Fresh gossip comparisons](protocol-gossip-replication/report.json)

The live core exporter initially compared SQLite row prototypes with decoded JSON and stopped after all 48 trials had finished. A corrected verifier compared their canonical content and recovered the original report with zero new calls. The breadth run also resumed its original plan after increasing the operational admission cap within the authorized envelope. [Core export and replay evidence](protocol-live-core/summary.json) · [Initial breadth snapshot](breadth/snapshot-5f344bc2150b9955/summary.json)

## Verified coverage and spend

All 59 mechanisms from the original inventory received model-bearing evidence. The 38 native designs executed with live actors. The 21 previous protocol simulators each ran from model-selected inputs. New model-bearing comparisons exercised DPOP, authenticated Byzantine agreement, and durable multi-user workflows. Max-Sum reused the live factor extractions to compare the solvers with identical inputs. The provider ledger contains 476 scheduled episodes across calibration and the live stages, with 474 reconstructable traces. [Coverage, trace hashes, and acceptance evidence](verification.json)

Gateway confirmed **$6.011796** across 1,268 generations. The ledger conservatively retained **$0.927214** across 31 requests without generation IDs, plus **$0.019510** of unused episode reserve on the two interrupted catalog trials. Total ledger liability was **$6.958846** against the authorized $8, leaving **$1.041154**. Direct OpenAI usage was $0. The closing Gateway wallet probe reported $6.431183 across the account. [Development and protocol billing](billing-development.json) · [Holdout billing](billing-confirmation.json) · [Final wallet probe](provider-final.json) · [Gateway generation records](https://vercel.com/docs/ai-gateway/sdks-and-apis/rest-api#look-up-a-generation)

## Reproduce the local mechanism study

```bash
archive=docs/results/2026/12-04/coordination-benchmark-v2
env -i PATH="$PATH" node bin/coordination-protocol-study.mjs verify "$archive"
env -i PATH="$PATH" node bin/coordination-live.mjs replay --out "$archive/breadth"
env -i PATH="$PATH" node bin/coordination-live.mjs replay --out "$archive/confirmation"
env -i PATH="$PATH" node bin/coordination-bridge.mjs replay --out "$archive/protocol-live-core"
env -i PATH="$PATH" node bin/coordination-bridge.mjs replay --out "$archive/protocol-live-catalog/snapshot-c2a2880a90fedd1f"
env -i PATH="$PATH" node bin/coordination-bridge.mjs replay --out "$archive/protocol-gossip-replication"
```

The protocol verifier regenerates the optimization and agreement traces, replays the archived workflow commands into a fresh database, and repeats the process race and crash test. The complete native and protocol reports replayed offline. All 78 project tests passed. Storage Guard measured 1.4 GiB free with a 31 GiB requirement for the 1 GiB preflight. The existing LAB exception covered the bounded archives, shared ledger, and temporary fixture databases. Storage was rechecked after the transient catalog write failure. The archive used approximately 19 MiB, and the task-owned fixture databases were removed. [Verification receipt](verification.json) · [LAB authorization](../../../../../../lab/docs/runbooks/lab-storage-exceptions.md)
