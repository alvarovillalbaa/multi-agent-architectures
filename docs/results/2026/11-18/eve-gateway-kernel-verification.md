# Live Gateway inference through the compiled Eve runtime

Eve 1.0.2 ran the fictional reconciliation task in process. The compiled agent selected `google/gemini-2.5-flash` with the allocated `reconciliation` skill and `read_evidence` tool. Each attempt used the same expected balance of 75. The test capped output at 512 tokens per request, allowed up to four requests per attempt, and made no automatic retries. [Initial plan](eve-gateway-kernel-plan.json)

| Attempt | Observed result | Model replies with usage |
| --- | --- | ---: |
| Native Gateway SDK v4 | HTTP 400 with `Unsupported gateway protocol version` | 0 |
| Gateway Chat Completions, text reply | Eve completed both capability calls. The model returned 75 inside a Markdown fence, and the strict JSON grader rejected it. | 3 |
| Gateway Chat Completions, Eve output schema | Eve completed both capability calls and emitted the typed result `{"remaining":75}`. The grader passed. | 3 |

The second attempt used the Chat Completions model provider bundled in Eve against Vercel's OpenAI-compatible endpoint. The third specified a one-field integer output schema for the Eve turn. The model loaded the reconciliation skill, read the allocated `adjustment` record, and used Eve's structured reply to settle the turn. The original v4 rejection and fenced answer remain in the receipt. [Compatible plan](eve-gateway-compatible-plan.json) · [Structured reply plan](eve-gateway-structured-reply-plan.json) · [Vercel tool-calling documentation](https://vercel.com/docs/ai-gateway/sdks-and-apis/openai-chat-completions/tool-calling) · [Eve output schema documentation](https://eve.dev/docs/guides/client/output-schema)

The approved HTTPS client sent the SDK-generated request bodies to Gateway and supplied the buffered SSE payloads to the same Eve process. Gateway and Eve agreed on usage for all six distinct responses. They recorded 3,689 input tokens, 874 output tokens, and $0.0032917 in Gateway-reported cost. The HTTP 400 response carried no usage. These calls fall outside the earlier usage ledger. [Machine-readable receipt](eve-gateway-kernel-verification.json)

The isolated compile finished with zero errors and one offline catalog warning. The three mock-model cases and ten targeted tests passed again. Storage Guard measured 12.4 GiB free against 34.0 GiB required. The standing LAB exception covered the 149,184 bytes of scratch data. The three temporary credential files and all 83 remaining owned files and links were removed. [LAB storage exception](../../../../../lab/docs/runbooks/lab-storage-exceptions.md)

This run covered one live structured turn through the compatible provider. The later native route check reproduced HTTP 400 by omitting the SDK protocol header and completed the frozen task when the header was preserved. Eve's HTTP callbacks and the broader Eve-backed campaigns remain unverified. [Native v4 follow-up](eve-native-gateway-header-verification.md)
