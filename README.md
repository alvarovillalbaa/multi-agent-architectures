# Multi-Agent Architectures

Run matched synthetic and public tasks with a single agent, a sequential council, a parallel council, a shared whiteboard, a model-selected workflow, or your own sequence of stages. Each run records the task, architecture, prompt, contribution order, exposed tools, observed tool calls, and score. Public cases cover abstract reasoning, multistep arithmetic, logical deduction, and stateful planning.

This source snapshot includes the runners, tests, fixtures, and selected research summaries. Historical replay commands that use retained run files need the original research archives. [Publication scope and checks](docs/source-publication.md)

## Plan 03 graph benchmark

`bin/graph-bench.mjs` runs the sealed synthetic instruction, goal, and judge cohorts with replayable execution graphs. It defaults to prepared replies and a logical clock. The historical matrix CLI follows below.

```sh
bench_root="$(mktemp -d)"
node bin/graph-bench.mjs design --out "$bench_root/design"
node bin/graph-bench.mjs plan --phase exploration --repetitions 2 --out "$bench_root/dev-plan.json"
node bin/graph-bench.mjs validate --input "$bench_root/dev-plan.json"
node bin/graph-bench.mjs run --plan "$bench_root/dev-plan.json" --out "$bench_root/development"
node bin/graph-bench.mjs select --input "$bench_root/development" --out "$bench_root/selection.json"
node bin/graph-bench.mjs plan --phase confirmation --selection "$bench_root/selection.json" --repetitions 2 --out "$bench_root/holdout-plan.json"
node bin/graph-bench.mjs run --plan "$bench_root/holdout-plan.json" --out "$bench_root/holdout"
node bin/graph-bench.mjs replay --input "$bench_root/holdout" --out "$bench_root/replayed.json"
cmp "$bench_root/holdout/report.json" "$bench_root/replayed.json"
node bin/graph-bench.mjs resume --out "$bench_root/holdout"
node --test test/graph-bench.test.mjs
```

Use `plan --graph my-architecture.json` for a new registered-only spec and `design` for example graphs. `report --compact DIR --full DIR` compares the two predeclared output caps against the quality target. A live campaign requires a sealed provider plan with a positive phase budget, a fixed cycle envelope, a successful metadata preflight, and a shared ledger path outside the source tree. [Protocol and live commands](docs/references/architecture-plan03.md) · [Execution results](docs/results/2026/12-03/architecture-plan03-v3/README.md)

`portfolio` seals disjoint provider envelopes from confirmed credits. `qualify` seals the calibration evidence required for paid exploration and confirmation. The coordination fixtures cover dynamic team formation and dissolution, offer assignment, and a single task claim from a shared queue. [Admission and coordination checks](docs/results/2026/12-03/architecture-live-admission/README.md)

The first live campaign used Gemini 4 Hydrogen on Gateway with the Google backend pinned. The campaign report includes the frozen selection, held-out comparison, replay artifacts, and billing receipts. [Live results and operating decision](docs/results/2026/12-03/architecture-live-gateway/README.md)

The architecture-space expansion enumerates every loopless directed agent graph up to five vertices, compiles each into the graph engine, and compares hand-authored, model-authored, and runtime-selected architectures with provider calls. Its experiment includes separate scheduler, role, access, memory, and aggregation variants. [Architecture space and source crosswalk](docs/references/topology-universe.md) · [Expansion results](docs/results/2026/12-04/topology-universe-v1/README.md)

The coordination audit counts 59 named patterns with demonstrated behavior. It runs 38 native graph designs and 21 protocol simulations and records aliases, single-agent controls, and remaining gaps. [Coordination inventory and replay](docs/results/2026/12-04/coordination-mechanisms-v1/README.md)

The follow-on benchmark covers DPOP and Max-Sum, authenticated synchronous Byzantine agreement, and SQLite-backed multi-user workflows. It keeps protocol validity and live model performance separate. [Protocol and model benchmark](docs/results/2026/12-04/coordination-benchmark-v2/README.md)

`TaskPlan/v2` provides the shared authoring and checkpoint-revision interface for composing native graphs and registered operators. The scheduling study holds the team fixed while varying sequential and parallel stages. [Task-plan contract](docs/references/task-plan.md) · [Live authoring, runtime edits, and scheduling results](docs/results/2026/12-04/composable-task-plan-v1/README.md)

The public benchmark runner evaluates ARC-AGI-2, BIG-Bench Hard, and Boxoban through the shared graph compiler. A stateful Boxoban harness grades live checkpoint replanning and model-authored task changes. The DIMACS run measures the distributed constraint solvers independently. [Public benchmark results and replay](docs/results/2026/12-04/public-benchmarks-v1/README.md)

## Run a matrix

```sh
npm ci
node bin/run.mjs
mkdir -p docs/results/local
node --env-file=/path/to/provider.env bin/run.mjs --execute --out docs/results/local/openai-matrix
```

Select `--architecture` and `--task` repeatedly to restrict a matrix. `--roles` accepts `uniform`, `general`, or `specialized`. `--capabilities` and `--expertise` each accept `none`, `shared`, or `role-specific`. Pass `--factors` to run a reference profile and six matched variants for every selected architecture. Each variant changes exactly one factor. `--concurrency` accepts 1–8 simultaneous cases. The evaluator scores the expected JSON fields against authored answers. Use a fresh output directory for each run.

To execute a reviewed preview, repeat its options and add `--execute --plan-sha256` with the preview's `planSha256` and `--out` with a fresh directory. A different plan stops before the runner loads the runtime or creates an archive. The check covers the model, tasks, profiles, concurrency, reservation budget, and any local runtime module hash captured in the plan. [Matched offline verification (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-19-sealed-campaign-verification-json)

`--cohort replication-v2` selects six fresh cases, with two tasks, two goals, and two judge decisions. The plan includes their prompts, schemas, evidence, skills, and expected outcomes. `--task` narrows the selected cohort. Use a current Eve build when selecting this cohort so the server has its evidence and skills. [Replication study and local verification](docs/results/2026/11-19/replication-cohort.md)

New OpenAI campaigns default to GPT‑6.2 Sol. Pass `--model gpt-6-luna` for the matched Luna arm. New Eve campaigns default to Gateway's Gemini 4 Hydrogen. The campaign CLI rejects Astra, Fable, and GPT‑4.1 mini. Historical archives replay with the models recorded in their plans. [Model and workflow verification (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-18-current-workflows-verification-json)

For a local Eve experiment, `--runtime eve --runtime-module <file.mjs>` accepts a module that exports `eveRuntime`. The preview and generated plan bind the module's SHA-256 hash. Use `src/eve-kernel-runtime.mjs` with Eve 1.0.2's `.eve/compile` artifacts to run the kernel without an HTTP listener. It verifies the selected model, usage, and capability allocations with the same checks as the HTTP runtime. [Local joint study](docs/results/2026/11-18/eve-native-parallel-joint-factors.md)

To start the shared research Eve agent locally, use Node 24 or newer and the credited Gateway project credentials.

```sh
node --env-file=/path/to/provider.env node_modules/eve/bin/eve.js dev --host 127.0.0.1 --port 2000 --no-ui --no-default-extensions
```

Set `EVE_RESEARCH_URL` to the local server or an approved HTTPS Eve endpoint. For HTTPS, `EVE_RESEARCH_TOKEN` must be a bearer credential accepted by that endpoint’s route policy. Eve’s default production channel accepts Vercel OIDC for the same project. Other issuers or an API key require a configured verifier. Preview the matrix with `node bin/run.mjs --runtime eve`. The server selects the registered model for each request and only exposes that actor’s allocated evidence and procedures. Eve serves procedures as native load-on-demand skills. The campaign stores selected-model evidence, usage, and completed capability names, and treats a model mismatch or missing usage as an infrastructure failure. Live hosted campaigns remain pending.

The shared campaign client matches the delivery to its turn and requires usage for each completed model step in that turn. It records completed skills and evidence reads against the actor's allocation. The local stream fixture covers unrelated events, missing usage on the second step, a read of unallocated evidence, and a model mismatch. [Client contract tests](test/eve-runtime.test.mjs)

The compiled Eve runtime also passes an in-process check with its mock model. It runs a turn without capabilities, a turn that loads a research skill and reads allocated evidence, and a turn that loads the HR Bench leave skill. The check verifies the selected model, native capability completions, and usage evidence for each model step. Eve inserts user-role announcements between model steps, so the research agent locates the first versioned actor request before applying its instructions and allocations. [Compiled turn receipt (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-18-eve-compiled-turn-verification-json)

```sh
node node_modules/eve/bin/eve.js info --json
env -u AI_GATEWAY_API_KEY -u OPENAI_API_KEY NODE_ENV=test node bin/verify-eve-turn.mjs
```

The verifier uses Eve 1.0.2's compiled runtime entry points and takes an optional path to an isolated compiled app. It checks native structured reply handling with the framework's mock model and opens no HTTP listener.

The configured workflow and editable whiteboard also run through the compiled kernel with the framework's mock model. The verification covers the practical task, goal, and judge decision for each workflow. It checks parallel actor execution, ordered handoffs, native skill and evidence results, the revised board, and typed final replies. Two runs reproduced the same result across 21 actor sessions and 50 usage records. [Compiled workflow verification (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-18-eve-compiled-workflows-verification-json)

```sh
env -i PATH="$PATH" NODE_ENV=test node bin/verify-eve-workflows.mjs
```

With the installed SDK and existing `.eve/compile` artifacts, run `env -i PATH="$PATH" NODE_ENV=test node --test bin/verify-current-workflows.mjs`. It checks configured stages, the editable whiteboard, and both router menus on the same practical task, goal, and judge decision. The Agents SDK receives scripted Sol and Luna responses. Eve's compiled kernel receives scripted Gemini 4 Hydrogen responses. Set `ARCHITECTURE_FIXTURE_COHORT=replication-v2` in the command's environment to check the second cohort. [Routing menu verification (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-18-configured-route-menu-verification-json) · [Current offline suites and scratch setup (archive)](SOURCES.md#archive-lab-docs-results-2026-11-21-standalone-node-source-suites-md)

### Verify compiled callbacks

The [callback verifier](bin/verify-eve-callback.mjs) exercises the built Eve session, stream, and workflow routes in process with scripted Gateway event streams. It also checks the actual Turn Lab request handler when given its route file. From this project directory, with dependencies already installed, use a disposable build directory.

```sh
(
  set -eu
  eve_source="$PWD"
  eve_probe_root="$(mktemp -d "${TMPDIR:-/tmp}/eve-callback.XXXXXXXX")"
  trap 'rm -rf -- "$eve_probe_root"' EXIT
  mkdir "$eve_probe_root/tmp" "$eve_probe_root/cache"
  cp -R agent src fixtures package.json package-lock.json "$eve_probe_root/"
  ln -s "$eve_source/node_modules" "$eve_probe_root/node_modules"
  cd "$eve_probe_root"
  env -i PATH="$PATH" TMPDIR="$eve_probe_root/tmp" XDG_CACHE_HOME="$eve_probe_root/cache" \
    NITRO_PRESET=node-middleware node \
    --import='data:text/javascript,globalThis.fetch=async()=>{throw%20Error("Offline%20Eve%20build")}' \
    node_modules/eve/bin/eve.js build --skip-sandbox-prewarm
  env -i PATH="$PATH" node "$eve_source/bin/verify-eve-callback.mjs" "$eve_probe_root" \
    "$eve_source/../agentic-ux-exploration/app/api/agent/route.ts"
)
```

The local run verified production-mode rejection of an unauthenticated session, queue callbacks, typed output, and three usage records. Turn Lab returned an approved excerpt and rejected an unsupported continuation. [Callback verification (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-18-eve-callback-middleware-verification-json)

The callback fixture checks the wording source list delivered to Gateway. An assistant-derived revision can appear in the conversation sent to Eve. Only the eligible user text appears in `sources`. A continuation with an empty source list returns HTTP 422 before creating an Eve session. [Wording provenance and compiled verification (archive)](SOURCES.md#archive-lab-docs-results-2026-11-20-turn-wording-provenance-md)

The callback fixture uses scripted Gemini 4 Hydrogen replies. It checks continuation and single-blank drafts, then exercises the native Eve draft approval for Turn Lab. The draft tool is available on Turn Lab reply turns and the other research actors keep their existing tools. [Turn Lab callback verification](https://github.com/alvarovillalbaa/agentic-ux-exploration/blob/f3b5bbd439bd353a40406c171bf4c74440407b0a/docs/results/2026/11-19/eve-draft-approval-verification.json)

The current callback fixture also checks edited prompt fields in preview and Send, malformed interactive drafts, and retry of a filled blank. It exercises the same built Eve session and workflow routes and keeps the draft tool off preview and completion requests. [Current compiled Eve verification](https://github.com/alvarovillalbaa/agentic-ux-exploration/blob/f3b5bbd439bd353a40406c171bf4c74440407b0a/docs/results/2026/11-19/compiled-eve-interaction-verification.json)

The HTTP campaign fixture runs the actual CLI as a separate process against a fresh disposable node-middleware build using the build recipe above. It checks a task, a goal, and a judge case under all seven role, tool, and skill profiles. Compiled Eve uses its workflow callbacks and streams over loopback HTTP. The fixture intercepts Gateway requests and sends scripted replies. Factor replay and the usage audit verify the resulting archive. The fixture writes its local workflow data and archive into the supplied build directory for disposal after the check. [HTTP campaign verification (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-19-eve-http-campaign-verification-json)

```sh
env -i PATH="$PATH" node bin/verify-eve-http-campaign.mjs /path/to/disposable-build
```

A live in-process follow-up completed the frozen reconciliation task through the native Gateway SDK v4 route. The same request returned HTTP 400 when the SDK protocol header was omitted. Eve loaded the allocated skill and evidence and returned the typed balance of 75. An earlier in-process run also verified the Chat Completions route. [Native Gateway verification](docs/results/2026/11-18/eve-native-gateway-header-verification.md) · [Chat Completions verification](docs/results/2026/11-18/eve-gateway-kernel-verification.md)

The OpenAI matrix scored all 15 planned architecture/task combinations after four retried infrastructure failures. Eleven passed. Six uniform-role runs with capabilities and expertise disabled produced three passes. These numbers describe the small synthetic suite and are sensitive to which actors can read the supplied evidence.

Run `node bin/audit-usage.mjs VERIFIED_ARCHIVE_DIRECTORY` after factor replay to verify usage by actor and case. New built-in runtime plans record the actor invocation on each reservation and usage receipt. The `invocationUsage` section includes failed actors with recorded usage and shows the reservation amount when usage is missing. Eve model-step receipts report tokens. Existing Gateway archives retain their reported costs and any unresolved usage in the totals. [Actor usage verification (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-18-actor-usage-link-verification-json) · [Historical usage verification (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-18-architecture-usage-verification-json)

New OpenAI plans seal the token-bound usage contract. The audit checks
the reservation and charge against the campaign's rate rule. A reply
outside either recorded token limit stays in usage and leaves the actor
unscored. The report retains the liability at the overrun and shows any
remaining amount above the campaign budget.
[Worked reservation and settlement](docs/references/factorial-contrasts.md#account-for-an-overrun-in-an-unscored-case)

The November 19 GEPA Sol packet pins the previous adapter. The archived
file matches the packet's source digest and is used in a disposable
cross-repository replay.
[Archived adapter (archive)](SOURCES.md#archive-multi-agent-architectures-docs-sources-sol-outage-v1-openai-runtime-mjs) ·
[Recovery evidence (archive)](SOURCES.md#archive-lab-docs-results-2026-12-02-sol-holdout-runtime-recovery-md)

The OpenAI adapter rejects a reply if its reported model differs from the sealed campaign model or is missing. The affected case stays unscored. The usage audit keeps the full reservation open and exposes the reported model, response identifiers, and any token counts in `unverifiedModelReplies` for reconciliation. A local fixture exercised complete and interrupted archives with a Luna reply in a Sol campaign. [Model mismatch verification (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-19-openai-model-mismatch-verification-json)

New factor plans also verify actor assignments during replay. The runner uses recorded replies to reconstruct the planned instructions, evidence and skill allocations, structured output schemas, routing, and handoffs. It checks recorded local tool results against the sealed evidence. `actorAssignmentsVerified` counts the invocations checked, including invocations from cases that ended early. [Actor assignment verification (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-18-actor-assignment-verification-json)

The shared OpenAI runtime accepts a strict JSON schema for a structured reply. It returns the assistant message text parts alongside the joined text, including when the SDK rejects the combined final output. Callers can record the original boundaries and decide how to grade the reply. [SDK transport test](test/openai-structured-output.test.mjs) · [Live HR Bench follow-up (archive)](SOURCES.md#archive-hr-bench-docs-results-2026-11-18-gen-3660-structured-action-pair-md)

[Initial matrix (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-17-openai-architecture-matrix-results-json) · [Router recovery (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-17-openai-router-recovery-results-json) · [Whiteboard recovery (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-17-openai-whiteboard-recovery-results-json) · [Ablations (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-17-openai-ablations-results-json) · [GEN-3660](https://app.notion.com/p/41ba1ee8bd0680e3889dcc61a28a0df5)

## Configure a workflow

Save a version 1 JSON file with one to four stages. Each stage can contain `explore`, `review`, or both in either order. The actors in a stage receive the same prior contributions and run concurrently. The runner waits for every reply in that stage and passes the replies to the next stage in the order listed in the file. The final `decide` actor receives all completed contributions. Role instructions, tools, and skills follow the selected research profile.

```json
{"version": 1, "stages": [["explore", "review"], ["review"]]}
```

`node bin/run.mjs --workflow workflow.json` previews that workflow. Use both architecture flags to compare it with the sequential council across the existing factor profiles.

```sh
node bin/run.mjs --workflow workflow.json --architecture configured-workflow \
  --architecture sequential-council --factors --structured-final
```

Adding `--execute --out <new-directory>` writes the parsed workflow into the run plan. Factor replay checks the stage handoffs against the recorded replies and uses the archived plan for the workflow. Local CLI runs exercised 21 configured cases and 21 baseline cases through each adapter with simulated responses. Both archives replayed without the original workflow file, and replay rejected a reordered handoff. [Configured workflow verification (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-18-configured-workflow-verification-json)

Use repeated `--route` flags to let a model choose among specific fixed workflows. With these flags the CLI defaults to `model-selected`. A configured route takes its stages from `--workflow`.

```sh
node bin/run.mjs --route configured-workflow \
  --route editable-whiteboard --route single \
  --workflow workflow.json --factors --structured-final
```

The router receives the choices as a structured enum and sees the configured stage order. The run plan records the menu in the supplied order. Factor replay verifies the menu and handoffs and reports the selected workflow even if a later actor fails. Paired runs require identical menus and order. Eve's reservation covers the longest possible route plus the router. [Routing menu verification (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-18-configured-route-menu-verification-json)

New matrix results carry a run ID for every case. Use that ID in `events.jsonl` to find the case profile and each actor's activity, including a completed sibling's reply when another parallel actor fails. Factor replay verifies the case's journaled start and result and checks the sequence of actor events. [Case trace verification (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-18-case-trace-verification-json)

## Editable whiteboard

Choose `--architecture editable-whiteboard` to test a board shared by the explorer, reviewer, and final decision agent. The explorer writes the proposal and verification sections. The reviewer sees both sections and can replace either. The decision agent reads the latest revision, and the trace keeps both revisions. If an editor submits an invalid board, the run records a failed case and ends before the decision.

```sh
node bin/run.mjs --architecture editable-whiteboard --factors --structured-final
node bin/run.mjs --runtime eve --architecture editable-whiteboard --factors --structured-final
```

Local CLI runs covered the three task types across all seven factor profiles through both adapters. The OpenAI Agents SDK used simulated API responses, and the Eve adapter used simulated sessions. Factor replay reproduced both matrices and rejected a board revision altered in both the archive and journal while the recorded editor reply stayed intact. [Verification record (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-18-editable-whiteboard-verification-json)

## Matched factor study

The OpenAI Agents SDK study scored 105 cases across five architectures, seven profiles, and three tasks. Seventy-six passed. Archived replay classifies three rejected router outputs as task failures and leaves the original provider records intact. The 90 matched pairs show five gains, six losses, and 79 unchanged results.

| Factor varied | Gains | Losses | Unchanged |
| --- | ---: | ---: | ---: |
| Roles | 1 | 2 | 27 |
| Tool access | 2 | 3 | 25 |
| Expertise | 2 | 1 | 27 |

The router now chooses from a structured enum. A live follow-up limited to the model-selected architecture returned valid routes on all 21 cases and passed 15 task evaluations. These runs use three synthetic tasks and support comparisons within the suite. [Matched study replay (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-17-openai-one-factor-study-replay-json) · [Structured router replay (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-17-openai-structured-router-replay-json)

The matched native Eve study used Gemini 2.5 Flash. It produced 21 valid router choices and covered all 105 task and profile pairs after one offline recovery. The strict grader passed 14 cases. A separate fence-removal diagnostic found 82 replies with correct values. [Eve study and replay](docs/results/2026/11-18/eve-native-one-factor.md)

Pairing the two archives by task and profile identified five factor changes that moved both runs in the same direction after applying the same fence-removal diagnostic. Removing evidence tools lost the reconciliation case in both runs for the sequential council, parallel council, and whiteboard. [Paired comparison](docs/results/2026/11-18/paired-architecture-comparison.md)

Compare any two matching factor runs with `node bin/compare-factor-runs.mjs LEFT_RUN RIGHT_RUN NEW_REPORT.json`. The command replays both journals offline and checks that they used the same tasks, factor profiles, workflow, routing contract, reply schemas, and final grader. The report shows grades by task and architecture, with separate counts for unscored cases. It also pairs the individual factor effects or joint contrasts. [Paired run verification (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-18-paired-factor-run-verification-json)

Use `node bin/compare-factor-runs.mjs --topologies RUN_DIRECTORY NEW_REPORT.json` to compare workflows within one run. The report pairs the same task and exact role, tool, and skill settings. It shows which workflow passed each case and how many pairs were unscored or lacked a matching setting. [Archived workflow comparisons](docs/results/2026/11-18/topology-contrasts.md)

Replay checks case start order and the maximum number of cases in flight against the plan for campaigns that record case starts. Cases can finish in any order. [Case start verification (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-19-case-start-verification-json)

If a campaign stopped before writing `results.json`, pass `--partial` before the run paths to replay or compare its journal. Replay verifies each finished case's actor trace and grade. Interrupted and unstarted cases stay unscored. A final unterminated journal line is counted as ignored bytes. If a results file exists, replay verifies the full campaign.

```sh
node bin/replay-factors.mjs --partial STOPPED_RUN NEW_REPLAY.json
node bin/compare-factor-runs.mjs --partial COMPLETE_RUN STOPPED_RUN NEW_COMPARISON.json
node bin/compare-factor-runs.mjs --partial --topologies STOPPED_RUN NEW_TOPOLOGY_REPORT.json
```

Use the matched-scored count when reading a partial comparison. Partial replay only reads the existing archive. [Interrupted campaign verification (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-19-partial-campaign-replay-verification-json)

### Verify a retained actor prefix

A retained prefix ends at the last complete journal line. Replay rebuilds
each recorded assignment from the sealed plan, including instructions,
tools, skills, and the contributions available at dispatch. An `explore`
actor can finish before its parallel `review` sibling. Replay can verify
both assignments and the one recorded reply. A later stage must wait for
both siblings to settle, and a failure prevents the next stage from starting.
Finished cases use the same settlement order check. A paired comparison
accepts either sibling completion order and rejects a final invocation
recorded before its contributions were available.
[Worked stage order example](docs/references/factorial-contrasts.md#verify-the-order-that-made-a-grade-possible)

`interruptedActorAssignmentsVerified` counts assignments checked in
interrupted cases. A case stays unscored until the journal records its
`run-result`, even if the prefix includes the final actor reply. The next
journal line might be missing while all the work before it is intact.
The matched score therefore uses cases with scores present in both runs.
[Prefix tests](test/factor-study.test.mjs) · [Replay verification (archive)](SOURCES.md#archive-lab-docs-results-2026-11-20-interrupted-actor-prefix-replay-md)

To audit usage for a stopped campaign with the current case, actor, and usage trace contracts, generate a fresh `replay.json` with `node bin/replay-factors.mjs --partial STOPPED_RUN STOPPED_RUN/replay.json`, then run `node bin/audit-usage.mjs --partial STOPPED_RUN`. The audit binds the exact journal. It retains each interrupted actor's reservation and any complete usage receipts while leaving its case unscored. OpenAI reconciles recorded token charges against reservations. Eve reports recorded model-step tokens and retains the full session reservation in its liability total. These totals describe the retained journal. [Interrupted usage verification (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-19-partial-usage-verification-json)

## Joint factor study

Pass `--joint-factors` to cross general and specialized roles with shared and role-specific access to both tools and expertise. Each selected architecture has eight profiles. The CLI uses the same tasks in each profile and writes `interactions.json` with individual scores, pairwise interactions at each level of the third factor, and the three-way interaction. A contrast is unavailable if a required score is missing. The one-factor study remains available through `--factors`.
[Worked factorial contrast and interrupted replay](docs/references/factorial-contrasts.md)

```sh
node bin/run.mjs --joint-factors --architecture parallel-council --concurrency 6
node bin/replay-factors.mjs <run-directory> <new-replay-path>
```

GPT‑5 mini passed 19/24 cases in the OpenAI Agents SDK study. The judge task failed only when specialized role instructions were combined with role-specific tools and expertise. Gemini 2.5 Flash through native Eve passed 1/24 under the same strict grader. An offline diagnostic passed 24/24 after removing a single Markdown fence from each fenced final reply. [OpenAI joint study](docs/results/2026/11-18/parallel-council-joint-factors.md) · [Eve joint study](docs/results/2026/11-18/eve-native-parallel-joint-factors.md)

Add `--structured-final` to seal the task schemas in the plan and apply them to final decisions. The structured Eve study passed 22 cases on its first attempt and passed both outstanding cases after requiring a tool call on those two decisions. Final actors can use their allocated evidence tools and skills before replying. [Structured final study](docs/results/2026/11-18/eve-parallel-structured-final.md)

New structured runs seal the `unique-exact-fields-v2` grader. The final JSON object must have the expected fields and values, with every object key appearing once. Extra or repeated fields score as failures. The archive records whether the field set matched and whether all keys were unique. Replay uses the grader sealed in each plan. Paired comparisons require the same grader. [Unique field verification (archive)](SOURCES.md#archive-multi-agent-architectures-docs-results-2026-11-19-unique-final-fields-verification-json)

```sh
node --env-file=/path/to/provider.env bin/run.mjs --runtime eve \
  --runtime-module src/eve-kernel-runtime.mjs --joint-factors --architecture parallel-council \
  --structured-final --concurrency 6 --execute --out docs/results/local/eve-joint
```

[References](REFERENCES.md) · [Sources](SOURCES.md) · [Evidence limits](GAPS.md)
