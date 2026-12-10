# Parallel council joint factor study

The OpenAI Agents SDK ran all eight combinations of role instructions, tool allocation, and expertise on the same practical task, goal, and judge decision. GPT‑5 mini scored 19 of 24 cases. The sealed plan used the existing synthetic tasks and deterministic grader. [Plan](openai-parallel-joint-factors/plan.json) · [Run results](openai-parallel-joint-factors/results.json)

| Roles | Tools | Expertise | Practical task | Goal | Judge |
| --- | --- | --- | --- | --- | --- |
| General | Shared | Shared | Pass | Pass | Pass |
| General | Shared | Role-specific | Pass | Pass | Pass |
| General | Role-specific | Shared | Pass | Fail | Pass |
| General | Role-specific | Role-specific | Pass | Pass | Pass |
| Specialized | Shared | Shared | Pass | Pass | Pass |
| Specialized | Shared | Role-specific | Pass | Fail | Pass |
| Specialized | Role-specific | Shared | Pass | Fail | Pass |
| Specialized | Role-specific | Role-specific | Pass | Fail | Fail |

The judge failed only when specialized roles, role-specific tools, and role-specific expertise were combined. On the goal, restricting tool access with shared expertise changed a pass to a fail under either role mode. With role-specific expertise, restricting tools left each role mode's outcome unchanged. The recorded interactions describe these three tasks, with one sampled run per cell. [Matched interactions](openai-parallel-joint-factors/interactions.json)

Offline replay reproduced all 24 grades and matched the interaction report. Verification checked the assigned tools and expertise on all 72 actor invocations, the 46 recorded capability calls, and all 118 receipts with HTTP 200. Estimated usage under the plan rates was $0.127064. The follow-up used identical task definitions and factor profiles through native Eve. [Replay](openai-parallel-joint-factors/replay.json) · [Verification](openai-parallel-joint-factors/verification.json) · [Eve follow-up](eve-native-parallel-joint-factors.md)
