# Eve one-factor architecture study

Gemini 2.5 Flash ran through the locally compiled Eve kernel on the same three fictional tasks and 35 profiles as the archived OpenAI study. The profiles cover five architectures and vary one factor at a time across role instructions, evidence access, and skills. The live matrix scored 104 cases. Replaying one interrupted case from its original responses brought the combined coverage to 105. The strict grader passed 14. In a separate offline diagnostic, removing a single Markdown fence added 68 passes. [Frozen continuation plan](eve-native-one-factor-continuation-plan.json) · [Live matrix](eve-native-one-factor/results.json) · [Combined comparison](eve-native-one-factor-recovery/comparison.json)

| Architecture | Scored | Strict passes | Passes after fence removal |
| --- | ---: | ---: | ---: |
| Single | 21 | 3 | 13 |
| Sequential council | 21 | 1 | 15 |
| Parallel council | 21 | 2 | 18 |
| Whiteboard | 21 | 4 | 18 |
| Model-selected | 21 | 4 | 18 |

The 21 structured router replies were valid. Six selected the single agent and 15 selected the sequential council. The audit verified roles, evidence and skill allocations, and prompt inputs for 299 actors in the scored live cases and four in the recovered case. The completed live actors recorded 150 native evidence reads and 86 native skill loads. [Capability and provider receipts](eve-native-one-factor/verification.json)

| Factor varied | Strict gains / losses | Gains / losses after fence removal |
| --- | ---: | ---: |
| Roles | 0 / 3 | 2 / 1 |
| Evidence access | 1 / 2 | 4 / 7 |
| Skills | 7 / 3 | 4 / 4 |

The 90 paired comparisons use one observation per task and profile. The format diagnostic regrades the recorded content after removing one surrounding fence. It keeps the live grades intact. The historical OpenAI study passed 76/105 on the same cases with a different model, runtime, and routing contract. [Live contrasts](eve-native-one-factor/contrasts.json) · [Combined and diagnostic contrasts](eve-native-one-factor-recovery/comparison.json) · [Archived OpenAI comparison](../11-17/openai-one-factor-study/replay.json)

The first dispatcher stopped after four replies requested native tools and therefore needed model follow-ups. The continuation reused those replies after verifying identical request bytes and sent 538 fresh requests. In the whiteboard case that remained unscored, Gateway returned `MALFORMED_RESPONSE`, then Eve retried using the same model-run ID and produced a final reply. The initial verifier rejected the repeated start. An offline recovery replayed all seven recorded responses for that case and verified usage on the settled runs. The recovered answer still failed after removing its fence because it chose access while manager approval was missing. [Interrupted attempt](eve-native-one-factor-interrupted/verification.json) · [Offline recovery plan](eve-native-one-factor-offline-recovery-v2-plan.json) · [Recovered case](eve-native-one-factor-recovery/results.json)

Gateway reported $0.600209100 across 542 distinct replies, with 290,046 input and 205,398 output tokens. The four reused replies and the seven-reply offline recovery each count only through their original provider request. The actual CLI ran the compiled Eve kernel with the native Gateway SDK and a separate HTTPS client that preserved the protocol headers. HTTP sessions and workflow callbacks remain unverified. [Run journal](eve-native-one-factor/events.jsonl) · [Recorded usage](eve-native-one-factor/verification.json)

Offline replay reproduced the live matrix receipt byte for byte. The mock preflight exercised 105 cases and 336 actor sessions with zero provider requests. Ten targeted tests passed. Storage Guard measured 13.9 GiB free against 34.0 GiB required. The standing LAB exception covered the isolated compile with existing dependencies. The temporary credential config, dependency symlink, and 11,548,373 bytes of remaining scratch were removed. [Live matrix replay](eve-native-one-factor/replay.json) · [LAB storage exception](../../../../../lab/docs/runbooks/lab-storage-exceptions.md)
