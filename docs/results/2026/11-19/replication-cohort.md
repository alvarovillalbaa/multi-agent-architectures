# Workflow replication cohort

The `replication-v2` cohort adds two tasks, two goals, and two judge decisions with new fictional records. Each case supplies a frozen answer, a strict response schema, a role assignment, one evidence record, and one procedure. The two judge cases include a verified booking and a queued dispatch. The two goal cases cover approval missing and clearance already granted. [Cohort source](../../../../fixtures/tasks-replication-v2.json)

| Case | Expected outcome |
| --- | --- |
| Stock movements | 26 units after the reversal and receipt, with one duplicate ignored |
| Pickup window | 11:00, with zero unheld seats remaining after the reservation |
| Incident update | Draft the update with no new approval |
| Crate transfer | Move the crates with no new approval because clearance is already recorded |
| Confirmed reservation | Pass because the service receipt matches the slot and reference |
| Queued dispatch | Fail because the receipt confirms queuing only |

Preview all 84 cases for the single agent and parallel council under the seven matched factor settings.

```sh
node bin/run.mjs --cohort replication-v2 --architecture single \
  --architecture parallel-council --factors --structured-final
```

The paired CLI fixture ran and replayed all 84 cases through the installed OpenAI Agents SDK with scripted responses and all 84 through a scripted Eve adapter. Eighty-three pairs passed on both adapters. The fixture supplied one deliberately wrong answer for the queued-dispatch judge, and replay scored it as a failure. Both plans retained the same six tasks and response schemas. The CLI also verified cohort selection and rejected a task ID from the starter cohort when selecting `replication-v2`.

A separate verification ran the configured workflow, editable whiteboard, and both router menus. Sol, Luna, and Hydrogen each exercised 24 cases using scripted replies. The fresh compiled Eve kernel completed 84 actor sessions and verified native evidence reads and skill loads, plus 183 model usage records. Each OpenAI model completed 84 actors and 134 usage records. This verifies workflow execution and replay on the new cases. Live quality and any change in workflow ranking remain unmeasured.

To reproduce the compiled fixture in a disposable source copy with the installed dependencies, compile the project with `node node_modules/eve/bin/eve.js info --json`. Then run `env -i PATH="$PATH" ARCHITECTURE_FIXTURE_COHORT=replication-v2 NODE_ENV=test node --test bin/verify-current-workflows.mjs` in that copy. The two commands use Eve's local compiler and scripted replies. All 27 project tests passed. Six historical factor replays and the original paired report reproduced byte for byte, and both historical topology reports matched their recorded hashes. [Verification record](replication-cohort-verification.json)
