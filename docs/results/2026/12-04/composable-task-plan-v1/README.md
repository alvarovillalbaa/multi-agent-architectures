# Composable task plans and scheduling study

The Lab now has a common task-plan interface for authoring, compiling, revising, and replaying multi-agent work. Existing designs are reusable fixtures. The 38 native graphs compiled to their original graph hashes, and 21 protocol simulators ran through the same plan interface as versioned operators. A new operator consumed a prior protocol result and passed its own result to a graph task. This implements the flexible composition and AI authorship requested in the original Token Spend brief. [Original Notion brief](https://app.notion.com/p/41ba1ee8bd0680e3889dcc61a28a0df5) · [Plan contract and Clous crosswalk](../../../../references/task-plan.md) · [Offline results](offline-v3/offline-report.json) · [Compressed traces](offline-v3/offline-traces.jsonl.gz)

## Dynamic changes and AI authorship

The offline checkpoint test inserted a counterexample worker and arbiter into a pending review, rewired the final artifact, and executed the new tasks. Stale, retroactive, cyclic, and unregistered edits were rejected. A unit test also verified that a planner cannot mutate an already published artifact. [Offline checkpoint evidence](offline-v3/offline-report.json) · [Runtime tests](../../../../../test/task-plan.test.mjs) · [Runnable example](example-task-plan.json)

In the first live episode, Gemini 4 Hydrogen authored and ran `draft → check → final`. After the checkpoint the model proposed `audit → wrap`. The executor added that phase under a new revision and passed the earlier draft artifact to `audit`. In a second episode the model also wrote instructions for each worker, including “Check route, times, baggage, waypoint,” and introduced `verify → publish` after the checkpoint. Each episode ran five worker tasks and two design calls, passed both deterministic phase grades, and reproduced its execution in replay. [First live episode](author-live/evidence.json) · [Model-authored task briefs](author-live-briefs/evidence.json)

## Which approaches worked best in the measured tasks

| Task or requirement | What the evidence supports |
| --- | --- |
| Routine instructions, goals, and deterministic judging | A direct call is the starting point. On the prior fresh 24-task holdout, direct, team memory, and standby retry all scored 24/24. Team memory cost 68% more, and standby used only its primary path. Same-agent review scored 23/24. |
| Compact optimization with explicit constraints | Model extraction plus DPOP tied direct at 8/8 and used about 49% less estimated inference spend. The deterministic solver also makes feasibility and optimality checkable. |
| Agreement despite Byzantine participants or separation of approval authority | Use the protocol when the required guarantee calls for it. Both live protocol arms tied their direct controls at 8/8 and used more inference spend. Their mechanism tests exercised properties beyond answer accuracy. |
| Harder reasoning near the output limit | Measure output headroom before attributing a gain to coordination. In the earlier diagnostic, wider output removed the council’s apparent advantage on the repeated instruction and goal cases. |

The relative benefit depends on task structure, output headroom, and required execution guarantees. On the latest live holdout, no active multi-agent arm improved on direct execution in the three measured strata. The broader literature reports performance differences across decomposable and sequential tasks, consistent with treating decomposition as a task-level question. [Breadth and holdout evidence](../coordination-benchmark-v2/README.md) · [Output-limit diagnostic](../topology-universe-v1/output-comparison.json) · [Scaling agent systems study, version 3](https://arxiv.org/abs/2512.08296v3)

## Does sequential versus parallel scheduling matter?

The new matched study used six synthetic tasks, two per stratum. Each arm ran the same three independent workers and the same synthesizer with the same model, tools, and output cap. Scheduling edges carried no worker payload. Synthesis received all three outputs. This isolates stage scheduling with a fixed team. A plus sign marks a stage boundary.

| Workers by stage | Correct | Observed median | Observed p95 | Estimated cost across six tasks |
| --- | ---: | ---: | ---: | ---: |
| 1 + 1 + 1 | 6/6 | 14.24 s | 24.56 s | $0.144606 |
| 1 + 2 | 6/6 | 10.47 s | 17.84 s | $0.138809 |
| 2 + 1 | 6/6 | 10.01 s | 17.51 s | $0.146689 |
| 3 | 6/6 | 6.07 s | 12.69 s | $0.141123 |

Fully parallel workers finished first on all six matched tasks. Median observed latency fell by 57% versus serial scheduling. The better position for the two-worker stage varied across tasks. With stage barriers, the dependency path pays the maximum worker duration within each stage. A long worker on its own can therefore change which layout finishes sooner. The measured accuracy tied in every stratum. The result gives a latency rule for independent work. Dependent stages and information-transfer policies require a separate comparison. [Matched per-task timing, correctness, and costs](layout-live/report.json)

For subsequent comparisons, measure how often a branch actually activates, how much cancelled work still costs, whether agents see independent evidence, and which constraints a deterministic verifier can enforce. Those distinctions explain why an architecture can improve execution guarantees or latency while answer accuracy stays flat.

## Verification and spend

All 82 tests passed. Offline verification regenerated 87 episodes and the compressed trace archive. Replay reconstructed the 24-trial scheduling report, both model-authored episodes, and the previous 96-trial holdout report. Gateway verified all 110 new generations at $0.6339255. The shared campaign ended at $7.592800 recorded liability of its $8 Gateway cap, including outstanding reservations from earlier work. Direct OpenAI spend for this study was $0. The Storage Guard preflight measured 1.4 GiB free against 31 GiB required. This bounded run used the existing dependencies and the standing LAB exception. [Verification receipt](verification.json) · [Scheduling and first authoring billing](billing.json) · [Task-brief billing](billing-briefs.json)

## Reproduce

```bash
study=docs/results/2026/12-04/composable-task-plan-v1
env -i PATH="$PATH" node bin/task-plan-study.mjs verify "$study/offline-v3"
env -i PATH="$PATH" node bin/coordination-live.mjs replay --out "$study/layout-live"
env -i PATH="$PATH" node bin/task-plan-author.mjs replay --out "$study/author-live"
env -i PATH="$PATH" node bin/task-plan-author.mjs replay --out "$study/author-live-briefs"
```
