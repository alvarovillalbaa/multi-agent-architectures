# Matched workflow comparisons

Each report holds the runtime, model, task, role instructions, tool allocation, and skill allocation fixed while comparing two planned workflows. The replay checks the archived journals and applies the original strict grader. A planned model-selected workflow includes its routing request and the selected workflow. Each archive contains five planned workflows and seven factor settings for each of three fictional tasks. [OpenAI archive](../11-17/openai-one-factor-study/replay.json) · [Eve archive](eve-native-one-factor/replay.json)

The table shows cases where exactly one workflow passed. Each row has 21 matched settings. Eve has one unscored whiteboard case, reflected in the four rows that include that workflow. All other matched settings have both scores. Strict grading retains output format failures. [Earlier format diagnostic](paired-architecture-comparison.md)

| Left workflow | Right workflow | OpenAI scored pairs | OpenAI left only | OpenAI right only | Eve scored pairs | Eve left only | Eve right only |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Single | Sequential council | 21 | 5 | 5 | 21 | 2 | 0 |
| Single | Parallel council | 21 | 3 | 5 | 21 | 2 | 1 |
| Single | Whiteboard | 21 | 5 | 5 | 20 | 2 | 3 |
| Single | Model-selected | 21 | 1 | 0 | 21 | 3 | 4 |
| Sequential council | Parallel council | 21 | 1 | 3 | 21 | 0 | 1 |
| Sequential council | Whiteboard | 21 | 2 | 2 | 20 | 0 | 3 |
| Sequential council | Model-selected | 21 | 6 | 5 | 21 | 1 | 4 |
| Parallel council | Whiteboard | 21 | 3 | 1 | 20 | 0 | 2 |
| Parallel council | Model-selected | 21 | 6 | 3 | 21 | 2 | 4 |
| Whiteboard | Model-selected | 21 | 6 | 5 | 20 | 4 | 4 |

With GPT‑5 mini, the sequential and parallel councils differed only on the onboarding goal. Parallel alone passed three settings, sequential alone passed one, both passed one, and neither passed two. With Gemini 2.5 Flash through Eve, the one difference occurred in ledger reconciliation and favored the parallel council. Each task kind has one fictional scenario and each setting has one archived observation. The OpenAI and Eve runs use different models and routing contracts.

From the project directory, regenerate a full report for either archive with the existing comparison command.

```sh
node bin/compare-factor-runs.mjs --topologies \
  docs/results/2026/11-17/openai-one-factor-study NEW_OPENAI_REPORT.json
node bin/compare-factor-runs.mjs --topologies \
  docs/results/2026/11-18/eve-native-one-factor NEW_EVE_REPORT.json
```

Both reports reproduced byte for byte. The configured-workflow fixture kept a missing judge reply unscored and counted a wrong ledger answer as a failure. The current suite passed 26 tests, including scripted Agents SDK and compiled Eve checks. [Verification record](topology-contrasts-verification.json)
