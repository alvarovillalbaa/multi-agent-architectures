// The authored rates and rounding rule belong to this journal contract.
export const openAiUsageContract = 'openai-request-token-bounds/v1';

const reservationRates = new Map([
  ['gpt-4.1-mini-2025-04-14', [0.8, 3.2]],
  ['gpt-5-mini-2025-08-07', [0.5, 4]],
  ['gpt-5.4-mini-2026-03-17', [1.5, 9]],
  ['gpt-6-luna', [1, 5]],
  ['gpt-6.1-sol', [4, 20]],
  ['gpt-6.2-sol', [24, 120]],
  ['gpt-6.2-astra', [16, 80]],
]);

export function usageQuote(model) {
  const rates = reservationRates.get(model);
  if (!rates) return undefined;
  const [input, output] = rates;
  return (inputTokens, outputTokens) => Math.ceil(inputTokens * input + outputTokens * output);
}
