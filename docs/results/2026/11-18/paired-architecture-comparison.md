# Paired architecture comparison

The audit paired the archived GPT-5 mini OpenAI Agents SDK run with the Gemini 2.5 Flash Eve run by exact task and role, tool, skill, and architecture profile. The two studies gave 105 matched one-factor cases and 24 matched joint cases. The one-factor audit used the recorded offline recovery for one interrupted Eve case and counted the three invalid OpenAI routes as task failures, as the archived replay does. [Machine-readable comparison](paired-architecture-comparison.json) · [OpenAI one-factor replay](../11-17/openai-one-factor-study/replay.json) · [Eve one-factor recovery](eve-native-one-factor-recovery/comparison.json)

Each diagnostic grade removes at most one enclosing Markdown fence and reapplies the original field grader to both runs. No archived OpenAI reply matched the fence rule. The rule matched 87 Eve one-factor replies and 23 Eve joint replies.

| Study and scoring | Matched | Both passed | OpenAI only | Eve only | Neither passed |
| --- | ---: | ---: | ---: | ---: | ---: |
| One factor, original | 105 | 13 | 63 | 1 | 28 |
| One factor, fence diagnostic | 105 | 67 | 9 | 15 | 14 |
| Joint, original | 24 | 0 | 19 | 1 | 4 |
| Joint, fence diagnostic | 24 | 19 | 0 | 5 | 0 |

## Which factor changes agreed

The 90 comparisons each pair a reference and a variant on the same task in both runs. The fence diagnostic yielded five changes in the same direction, 23 changes in only one run, and 62 unchanged pairs in both. The five shared changes came from tools or skills.

| Factor | Both improved | Both regressed | Opposite changes | One changed | Neither changed |
| --- | ---: | ---: | ---: | ---: | ---: |
| Role instructions | 0 | 0 | 0 | 6 | 24 |
| Evidence tools | 1 | 3 | 0 | 8 | 18 |
| Expertise | 1 | 0 | 0 | 9 | 20 |

Both runs lost the reconciliation case when evidence tools were removed from the sequential council, parallel council, and whiteboard. Both gained that case when the single agent switched to shared tools. Removing role-specific expertise improved the sequential council on the onboarding decision in both runs.

Eve had four nonzero joint contrasts under the original grader and zero in the fence diagnostic. OpenAI had eight nonzero contrasts under either rule. The studies use three fictional tasks and one scored observation per configuration. The paired results describe these runs. Different models and execution contracts limit attribution, including the structured router contract used in Eve’s one-factor run. [OpenAI joint study](parallel-council-joint-factors.md) · [Eve joint study](eve-native-parallel-joint-factors.md)

All four original replay receipts reproduced byte for byte. The paired output reproduced in a second run with an empty provider environment. Eleven package tests passed. [Comparison script](../../../../bin/compare-factor-runs.mjs)

## Usage by case

The usage audit checked 1,397 journal entries across six verified archives. It attributed 1,376 entries to specific cases. The 21 remaining entries include 16 linked to actors whose legacy results lack a case ID and five with no completed actor receipt. The plan and journal digests and all six replay receipts were verified. [Per-case usage and replay evidence](architecture-usage-verification.json)

For the 24 matched parallel-council cases, both runtimes recorded 72 completed actors. The cases use the same three tasks and align on role, tool, and skill profiles.

| Runtime and model | Requests with usage | Input tokens | Output tokens | Recorded amount |
| --- | ---: | ---: | ---: | ---: |
| Agents SDK, GPT-5 mini | 118 | 36,393 | 27,211 | $0.127064 estimated by the runner |
| Eve, Gemini 2.5 Flash | 147 | 79,907 | 39,652 | $0.122947660 reported by Gateway |

The two runs use different models, tokenizers, and cost reporting bases. Their totals describe the archived configurations. The current Sol, Luna, and Hydrogen runs still need live usage measurement.

```sh
node bin/compare-factor-runs.mjs /tmp/paired-architecture-comparison.json
```
