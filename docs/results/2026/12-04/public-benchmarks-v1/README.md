# Public benchmarks for multi-agent architectures

The earlier direct-call result came from a synthetic cohort where several approaches reached the scoring ceiling. This campaign added public tasks with independent verification. The first 32-case comparison found different leaders on ARC-AGI-2 and Boxoban. Both BIG-Bench Hard subtests reached the ceiling for every tested workflow after correcting the answer-format grader. [Earlier holdout](../coordination-benchmark-v2/README.md) · [Main public comparison](main-readout-v2.json)

## What ran

| Source | Task | Grader |
| --- | --- | --- |
| ARC-AGI-2 public evaluation | Infer a transformation from example grids and construct the unseen grid. | Exact grid cells and dimensions on one submitted answer. |
| BIG-Bench Hard | Multistep arithmetic and logical deduction over seven ordered objects. | Exact integer or one unambiguous multiple-choice option. |
| DeepMind Boxoban | Solve original boards from the unfiltered test, medium validation, and hard files. | Simulate movement and pushes. The board must end with all four targets occupied and the movement sequence must be legal. |
| DIMACS graph coloring | Color the published Mycielski graph with two, three, or four colors. | Exhaust assigned separator colors and independently check each decoded assignment against all 20 edges. |

These are controlled samples from the public datasets. Each retained row includes its source path and Git blob where available. Rows are grouped by stable hash into pilot, breadth, and main cohorts. The ARC sample uses compact single-test grids that fit the text interface. The extended challenge contains new ARC-AGI-2 puzzles and the remaining Boxoban boards unused by the static pilot, breadth, and main cohorts. Published leaderboard systems can use different attempt rules, tool interfaces, and data. Public availability also permits training exposure. [ARC-AGI-2](https://github.com/arcprize/ARC-AGI-2) · [BIG-Bench Hard](https://github.com/suzgunmirac/BIG-Bench-Hard) · [Boxoban](https://github.com/google-deepmind/boxoban-levels) · [DIMACS instance](https://mat.tepper.cmu.edu/COLOR/instances/myciel3.col)

## Matched 32-case comparison

All rows below used GPT‑6.2 Sol with the same tasks and grading. Direct long and each three-call arm share a nominal total output allowance. The actual calls and output tokens can differ when a graph cancels work, fails, or branches. Medians use observed wall time; exact paired comparisons against direct long are included in the machine-readable readout.

| Architecture | ARC | Boxoban | BBH arithmetic | BBH ordering |
| --- | ---: | ---: | ---: | ---: |
| Direct | 3/8 | 4/8 | 8/8 | 8/8 |
| Direct with larger output allowance | 4/8 | 5/8 | 8/8 | 8/8 |
| One agent with three passes | 2/8 | 8/8 | 8/8 | 8/8 |
| Three sequential roles | 4/8 | 6/8 | 8/8 | 8/8 |
| Three parallel votes | 6/8 | 6/8 | 8/8 | 8/8 |
| Two parallel solvers and synthesis | 4/8 | 5/8 | 8/8 | 8/8 |
| Council | 3/8 | 6/8 | 8/8 | 8/8 |
| Conditional revision | 5/8 | 3/8 | 8/8 | 8/8 |

On ARC, voting gained two cases over direct long with no paired losses. Its median rose from 17.57 to 23.65 seconds. On Boxoban, three passes by one agent gained three cases over direct long with no losses. Its median rose from 14.35 to 26.48 seconds. Eight matched observations per stratum leave uncertainty about the size and stability of each advantage. The two BBH subtests support the direct baseline for these particular rows and model. [Main readout with paired outcomes](main-readout-v2.json) · [Original sealed report](main-sol/report.json)

The original ordering scorer required parentheses. The corrected scorer accepts a bare unambiguous letter, or a label followed by the corresponding source option. It rejects multiple choices and mismatched option text. The archived model outputs were scored again without new model calls, and all eight arms reached 8/8. The original scorer evidence remains available. [Order-scoring contract](../../../../../src/public-score-v2.mjs)

## Fresh challenge cohort

The follow-up froze 16 new public ARC grids and 15 Boxoban boards unused in the earlier full-trajectory runs. It compared direct long, one agent over three passes, and three parallel votes. Models received the same task inputs, and all three arms shared a 12,288-token output ceiling. Provider output counts measure the actual work that completed within that ceiling.

| Workload | Direct long | One agent, three passes | Parallel votes |
| --- | ---: | ---: | ---: |
| Fresh ARC-AGI-2 | 6/16 | 8/16 | 10/16 |
| Fresh Boxoban | 4/15 | 7/15 | 5/15 |
| ARC across both cohorts | 10/24 | 10/24 | 16/24 |
| Boxoban across both cohorts | 9/23 | 15/23 | 11/23 |

Both leads recurred on the fresh rows. On ARC, parallel votes gained four matched cases against direct long without a loss. On Boxoban, one agent over three passes gained four and lost one. The fresh-cohort exact paired p-values were 0.125 and 0.375 respectively. The pooled ARC comparison was six gains and no losses. Pooling includes the cohort used to select the comparison, so the fresh-cohort results carry the independent evidence. Over the combined ARC rows, voting used approximately three times the reported output tokens and had a 17.03-second median versus 12.92 seconds for direct long. The Boxoban pass condition includes complete legal execution, so timeouts and missing artifacts count against the workflow. [Fresh paired results](challenge-readout-v2.json) · [Combined readout](combined-readout-v2.json)

## Stateful planning and architecture changes

The second Boxoban harness gives the agent the actual board after every accepted push batch. It executes the player's shortest legal walk behind the chosen box, rejects illegal pushes, and carries the resulting state into the next checkpoint. It gives each arm up to eight model requests. The one-agent arm can perform up to eight environment turns. The fixed two-agent arm spends two calls on each of up to four turns. The adaptive arm spends one call on task authoring when it stalls or reaches its second unresolved checkpoint.

A separate bounded search produced reconcilable solutions for all 27 retained reference boards. The hardest witness used 122 moves. Models received legal push options and game state. Search witnesses were reserved for validation. The first six-board cohort recorded every rejected model-authored plan. Its authors used underscores in task names. The fresh nine-board cohort used a versioned input normalization rule and preserved both the original and admitted commands. [First cohort](boxoban-sol/results.json) · [Independent search and simulator](../../../../../src/boxoban-reference.mjs)

On the nine fresh interactive boards, the fixed planner and checker solved 3/9, the single agent solved 2/9, and adaptive authoring solved 2/9. Eight adaptive runs requested and compiled a new graph. One of those runs finished successfully after the new roles executed. Another adaptive run solved its board before invoking the author. All 27 episodes replayed. These ranks measure the push-batch interface and its call limit. The earlier full-trajectory tasks use a different action interface and board cohort. [Corrected interactive traces](boxoban-sol-v2/results.json)

## Sequential and parallel stages

The scheduling study held three independent workers and one synthesizer constant on 12 of the main cases. Each layout used the same prompts, output limits, and synthesis inputs. Stage barriers controlled scheduling and carried no worker proposals. The experiment measures independent stages. It leaves the value of causal handoffs as a separate question.

| Worker stages | Solved | Observed median |
| --- | ---: | ---: |
| 1 + 1 + 1 | 10/12 | 19.91 s |
| 1 + 2 | 9/12 | 16.28 s |
| 2 + 1 | 8/12 | 16.20 s |
| 3 | 10/12 | 11.39 s |

Fully parallel workers finished first on 9 of 12 matched rows and lowered median latency by about 43% versus serial scheduling. The parallel and serial layouts both solved 10 cases. The run order interleaved arms, and provider load and transient failures still contribute to observed wall time. [Scheduling readout](width-readout-v2.json) · [Per-case timings](width-sol/report.json)

## Coverage and cost

The completed breadth matrix ran 41 compatible configurations, including 35 of the 38 named native graph mechanisms, on two cases in each of four public workload strata. GPT‑6 Luna solved 82/82 arithmetic runs and 79/82 ordering runs. ARC produced 82 execution failures, chiefly request bounds or invalid replies. Boxoban produced candidate outputs without a successful trajectory in 82 runs. The breadth matrix establishes catalog and adapter coverage. Its ceiling and floor strata offer limited evidence for ranking architectures. The first GPT‑6.2 Sol breadth attempt and its recovery covered 109 of 328 planned trials and preserved the 45-second transport timeouts and reservations. [Full breadth readout](breadth-luna-readout-v2.json) · [Sol breadth recovery](breadth-sol-recovery/partial-47eff1c73d71/report.json)

A stronger-model coverage pass ran all 41 configurations on one ARC grid and one Boxoban board selected from the main cohort. Each case had previously produced both successful and unsuccessful runs with GPT‑6.2 Sol. The sweep produced 14/41 correct ARC attempts and 33/41 correct Boxoban trajectories. Fourteen ARC attempts ended in runtime failure. The two cases give a catalog-wide check under a stronger model and document behavior on tasks where the model can reach a solution. The fresh matched cohorts supply the architecture comparisons. [Stronger-model coverage readout](hard-coverage-readout-v2.json)

The Decisions routing variant ran separately against its native endpoint. The first request batch exposed a receipt mismatch. The API returns a request ID in the header and its response body has no ID. The adapter now binds that header in a separate receipt namespace. The fresh 12-case run settled every call and solved the six BBH rows. It scored zero on ARC and Boxoban. The first eight unverified receipts remain reserved. [Decisions replay](decisions-luna-v2/report.json) · [Receipt adapter](../../../../../src/graph-live.mjs)

The catalog also contains itinerary reservation and protected-evidence mechanisms that require task-specific environments. The breadth plans enumerate those exclusions. The 21 bounded protocol simulations retain their native mechanism evidence. The DIMACS test extends the existing distributed optimization operators with a matching public task. DPOP found a valid four-color solution and ruled out two and three colors. Bounded Max-Sum returned no valid assignment. [Breadth plan](breadth-luna/plan.json) · [Native mechanism audit](../coordination-mechanisms-v1/README.md) · [DIMACS run](dimacs-coloring.json)

The Gateway pilot reached its original output caps on many ARC and Boxoban responses. The larger-budget diagnostic reused the same cases and kept those first failures. It produced one correct Boxoban trajectory and no completed ARC answer over 32 architecture–case pairs. Already settled trials were inherited by verified trace digest. The billing audit verified 181 of 184 Gateway generations at $2.471763. Three uncertain requests retain reservations. [Original Gemini pilot](pilot-gateway/report.json) · [Larger-cap remainder](pilot-gateway-headroom-final/report.json) · [Gateway billing](gateway-billing.json)

The campaign archived 1,083 live trial attempts and 3,258 requests. OpenAI usage receipts account for $8.675960 at the recorded model rates. The ledger retains $15.191261 of reservations against 135 unresolved OpenAI requests. Account-level OpenAI charges remain unreconciled. The combined OpenAI liability was $23.867221 against the authorized $50 ceiling. Gateway returned $3.043820 of remaining credit at the final wallet readback, with $0.394812 in new unresolved reservations. [Verification and ledger readback](verification.json)

Storage Guard measured about 0.5 GiB free against 31 GiB including the reserve. The standing LAB exception covered the bounded source, fixture, and replay artifacts. Existing dependencies served the entire study. The full local suite passed 87 tests.

## Replay

```bash
study=docs/results/2026/12-04/public-benchmarks-v1
env -i PATH="$PATH" node bin/public-benchmark.mjs replay --out "$study/main-sol"
env -i PATH="$PATH" node bin/public-benchmark.mjs replay --out "$study/challenge-sol"
env -i PATH="$PATH" node bin/public-readout.mjs "$study/main-sol" | cmp - "$study/main-readout-v2.json"
env -i PATH="$PATH" node bin/boxoban-checkpoints.mjs replay --out "$study/boxoban-sol-v2"
env -i PATH="$PATH" node bin/public-benchmark.mjs replay --out "$study/width-sol"
env -i PATH="$PATH" node bin/public-benchmark.mjs replay --out "$study/breadth-luna"
env -i PATH="$PATH" node bin/public-benchmark.mjs replay --out "$study/hard-coverage-sol-complete"
env -i PATH="$PATH" node bin/public-coloring.mjs | cmp - "$study/dimacs-coloring.json"
```

For a fresh runtime check, design and run a scripted breadth plan locally. That check exercises the public task adapter, graph execution, and replay with scripted replies. The archived live trials supply the model-performance evidence.

```bash
scratch="$(mktemp -d)"
env -i PATH="$PATH" node bin/public-benchmark.mjs design --out "$scratch" --study breadth --provider offline --cycle public-local
env -i PATH="$PATH" node bin/public-benchmark.mjs run --out "$scratch"
```
