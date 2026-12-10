# Eve parallel-council joint factor study

Gemini 2.5 Flash ran all 24 cases through the compiled Eve kernel and the native AI Gateway SDK. The three fictional tasks and eight profiles exactly match the earlier OpenAI Agents SDK plan. Each profile combines general or specialized roles, shared or role-specific evidence tools, and shared or role-specific expertise. Offline replay reproduced all 24 strict grades and the joint interactions. [Live results](eve-native-parallel-joint-factors/results.json) · [Offline replay](eve-native-parallel-joint-factors/replay.json) · [OpenAI study](parallel-council-joint-factors.md)

| Task | Eve strict | Eve after fence removal | Historical OpenAI strict |
| --- | ---: | ---: | ---: |
| Reconcile a balance | 0/8 | 8/8 | 8/8 |
| Choose a reversible onboarding step | 1/8 | 8/8 | 4/8 |
| Judge a cancellation claim | 0/8 | 8/8 | 7/8 |
| Total | 1/24 | 24/24 | 19/24 |

The frozen grader required bare JSON. Twenty-three Eve replies used one enclosing Markdown fence. Removing that fence in a separate offline diagnostic yielded the expected fields in every case. The only strict pass occurred in the onboarding task with specialized roles, shared tools, and role-specific expertise. The strict interaction reflects response format in this run. The content diagnostic had no variation across profiles, with one observation per cell and task. The historical run used a different model and runtime. [Strict interactions](eve-native-parallel-joint-factors/interactions.json) · [Diagnostic interactions](eve-native-parallel-joint-factors/verification.json)

The structured follow-up used the same tasks, model, profiles, and grader. It passed 22 cases on the first attempt and both outstanding cases on targeted reruns with their original council contributions. [Structured follow-up](eve-parallel-structured-final.md)

The audit matched all 72 actor invocations to their role instructions, offered evidence and skills, and provider usage. Eve completed 53 evidence reads and 22 native skill loads. Gateway reported 79,907 input tokens, 39,652 output tokens, and $0.122947660 across 147 distinct replies. A separate transport canary used two replies and cost $0.002933900. [Frozen plan](eve-native-parallel-joint-factors/plan.json) · [Request journal](eve-native-parallel-joint-factors/events.jsonl) · [Verification receipt](eve-native-parallel-joint-factors/verification.json)

The compiled kernel executed in process. Its native SDK requests went through a separate approved HTTPS client because Node returned `ENOTFOUND` for AI Gateway in the managed shell. The client preserved the SDK protocol headers and sent no retries. The mock preflight completed all 24 cases with 72 actors and zero provider requests. Three compiled-turn checks and 10 targeted tests passed. The hosted HTTP session and callback path remains unverified. [Local kernel runtime](../../../../src/eve-kernel-runtime.mjs) · [Compiled-turn verifier](../../../../bin/verify-eve-turn.mjs)

Storage Guard measured 11.8 GiB free against 34.0 GiB required. The standing LAB exception covered reuse of the existing compiled agent and 1,368,336 bytes of temporary transport and mock evidence. The test process exited, and the temporary request files and credential configuration were removed. [LAB storage exception](../../../../../lab/docs/runbooks/lab-storage-exceptions.md)
