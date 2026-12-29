# Composable task plans

`TaskPlan/v2` accepts typed tasks and their dependencies as data. A plan author can compose graph phases, prior-artifact bindings, checkpoint boundaries, and registered operators. The compiler lowers each task graph to the existing `ArchitectureSpec/v1` and uses the same executor, validation rules, and replay implementation. The 38 native designs compile to the same graph hashes, and the 21 protocol simulators can run as operators in the same plan. [Task-plan contract and runtime](../../src/task-plan.mjs) · [Architecture study](../results/2026/12-04/composable-task-plan-v1/README.md)

In `cloush-server`, `tasks_manage` authors task records through the same command layer used by the app. Dependencies are validated, submission pins a checksum for approval, and the runtime schedules the approved graph. The Lab analogue binds an authority and executes sealed local plans. Its checkpoint interface admits bounded edits to the remaining task graph under that authority. [Clous task authoring](https://github.com/clous-ai/cloush-server/blob/0b6957bc53dbd5815a19263d0910610ae2b588fc/workflows/services/plans-and-tasks.md) · [Clous runtime coordination](https://github.com/clous-ai/cloush-server/blob/0b6957bc53dbd5815a19263d0910610ae2b588fc/docs/cookbooks/agents/agentic_coordination.md)

## Authoring and execution

| Mechanism | Contract |
| --- | --- |
| Unseen task graph | Supply task IDs, roles, actions, dependencies, output, and optional per-worker instructions. Graph phases preserve existing joins, handoffs, agent-as-tool edges, and bounded review cycles. |
| Unseen executable behavior | Register a versioned operator in the host and grant it in the sealed authority. A plan can compose it with existing operators and native graphs. The host supplies execution and replay implementations. |
| Runtime edits | At a completed checkpoint an agent or caller can insert, replace, or remove future phases and add, revise, or remove future tasks. Admission compares the base revision, validates the complete updated plan, and preserves completed phase definitions. |
| Scope and budget | Authority pins approved task primitives, tools, skills, evidence scopes, operator versions, and revision, phase, and request ceilings. Artifact links declare their target and projection. Each model call remains subject to the live ledger. |
| Replay | The execution binds each completed phase, prior-artifact binding, patch proposal, admission result, and new plan hash. Replay reconstructs the phase sequence from recorded results and applies the same patch rules. |

New compositions of available primitives are expressible without adding another named architecture. A genuinely new primitive belongs in the trusted host adapter. Each episode has finite execution and revision limits. Phase-local memory and effects use their native semantics. Long-lived state can travel through explicit artifacts or an operator with a durable state contract. Checkpoints let changes land between execution phases. [Compiler and model command grammar](../../src/task-plan-design.mjs)

The earlier implementation supported bounded rewriting of the executed path through registered bundles, and a live model could author a graph before execution. The new path extends that capability to task-level edits and previously absent work during an episode. Model commands are parsed into the same plan and patch types available to a human caller. [Earlier designer evidence](../results/2026/12-04/topology-universe-v1/README.md) · [Live task author and replanner](../../bin/task-plan-author.mjs)

## Run a plan locally

```bash
study=docs/results/2026/12-04/composable-task-plan-v1
node bin/task-architecture.mjs compile --input "$study/example-task-plan.json"
node bin/task-architecture.mjs run --input "$study/example-task-plan.json"
env -i PATH="$PATH" node bin/task-architecture.mjs replay \
  --input "$study/example-task-plan.json" --evidence "$study/example-run.json"
```

The example adjusts a future review graph by adding a counterexample worker and an arbiter. The CLI uses scripted actors for local execution. The separate live runner uses the tested Gateway adapter for the author, replanner, and workers. [Example input (archive)](../../SOURCES.md#archive-multi-agent-architectures-docs-results-2026-12-04-composable-task-plan-v1-example-task-plan-json)
