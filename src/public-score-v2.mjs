import { gradeBenchmark } from './public-benchmarks.mjs';

export function scorePublicAnswer(row, answer) {
  if (row.suite !== 'ordering') return gradeBenchmark(row, answer);
  const proposal = answer?.proposal ?? [];
  if (proposal.length !== 1) return { success: false, valid: false };
  const text = proposal[0].trim();
  const choice = /^(?:answer:\s*)?(?:\(([A-G])\)|([A-G]))(?:\s+([^\n]+))?$/i.exec(text);
  if (!choice) return { success: false, valid: false };
  const letter = (choice[1] ?? choice[2]).toUpperCase();
  const option = row.question.split('\n').find(line => line.startsWith(`(${letter}) `))?.slice(4);
  const valid = !choice[3] || choice[3].trim() === option;
  return { success: valid && `(${letter})` === row.answer, valid };
}
