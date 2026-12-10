# Native AI Gateway verification with Eve

The existing Eve agent completed the fictional reconciliation task over the native AI Gateway v4 API. Gemini 2.5 Flash loaded the reconciliation skill, read the allocated adjustment, and returned the typed result `{"remaining":75}`. The result passed the frozen grader. [Frozen task plan](eve-native-gateway-frozen-task-plan.json) · [Verification receipt](eve-native-gateway-header-verification.json)

The initial control sent the same SDK-generated request body and omitted only `ai-gateway-protocol-version`. Gateway returned HTTP 400 with `Unsupported gateway protocol version` and reported no usage. The request with the SDK header returned HTTP 200. The agent configuration used its existing Gateway model selection. [Header control plan](eve-native-gateway-header-plan.json) · [Earlier native rejection and compatible transport](eve-gateway-kernel-verification.md) · [Eve model configuration](https://eve.dev/docs/agent-config)

| Local kernel setup | Observed result |
| --- | --- |
| First run with complete headers | Loaded the skill and read the evidence. Returned prose because the harness had not put the output schema into session state. |
| Structured session | Returned `{"remaining":25}`. The harness supplied the adjustment and omitted the original invoice amounts. [Structured plan](eve-native-gateway-structured-plan.json) |
| Structured session with the frozen task prompt | Returned `{"remaining":75}` after both capability calls. The input used the architecture runner's task shape and contained no expected answer. |

The installed Gateway SDK generated the requests. A separate HTTPS client preserved the protocol headers and returned the buffered SSE responses to the compiled Eve kernel. The nine distinct replies totaled 5,097 input tokens and 1,625 output tokens. Gateway reported $0.0055916, and Eve's usage matched each reply. This run is outside the expanded usage ledger. [Provider responses and usage](eve-native-gateway-header-verification.json) · [Live model catalog](https://ai-gateway.vercel.sh/v1/models)

The fresh isolated compile finished with zero errors and one offline catalog warning. The updated offline verifier exercised three turns with zero network requests, including a native `eve__reply` call that returned the typed balance. Ten targeted tests passed. A localhost bind still returned `EPERM`, so the HTTP session callbacks and full Eve benchmark campaigns remain unverified. [Offline verifier](../../../../bin/verify-eve-turn.mjs)

Storage Guard measured 12.2 GiB free against 34.0 GiB required. The standing LAB exception covered the isolated compile with existing dependencies. Verification removed the temporary credential config, dependency symlink, and 767,938 bytes of remaining scratch. [LAB storage exception](../../../../../lab/docs/runbooks/lab-storage-exceptions.md)
