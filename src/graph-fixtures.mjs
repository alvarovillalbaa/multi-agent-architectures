import { choiceOperation, digest } from './graph-contract.mjs';
import { cheapAnswer, grade, oracle } from './graph-corpus.mjs';
import { logicalDriver } from './graph-engine.mjs';

const error = (reason, uncertain = false) => ({ error: reason, uncertain });

export function fixtureDriver(variant = 'default') {
  return logicalDriver({
    duration({ node, request, task, billable }) {
      if (['A', 'B', 'C', 'D', 'E'].includes(node.id)) {
        return ({ A: variant === 'reverse' ? 5 : 2, B: variant === 'reverse' ? 2 : 3, C: 14, D: 3, E: 2 })[node.id];
      }
      if (node.id === 'c' && variant === 'quorum-late') return 80;
      if (!billable) return 1;
      return 4 + parseInt(digest([node.id, task.seed, request.visit]).slice(0, 3), 16) % 12;
    },
    result({ node, request, task, billable, compute, manifest }) {
      if (node.id === 'read' && request.attempt === 1) return error('fixture-tool-timeout', variant === 'uncertain');
      if (!billable) return compute();
      if (node.kind === 'decision') {
        const preferred = node.action === 'route' ?
          (task.factors.parallel ? 'group' : 'solo') : (task.factors.conflict || task.factors.recovery ? 'review' : 'keep');
        const key = variant === 'bad-patch' ? 'unknown-worker' : node.choices.includes(preferred) ? preferred : node.choices[0];
        return { choice: { operation: choiceOperation(node.action), key } };
      }
      const correct = oracle(task);
      const baseline = cheapAnswer(task);
      const draw = parseInt(digest([task.seed, manifest.repetition, node.role, request.visit]).slice(0, 6), 16) % 10;
      const previous = [...request.messages.filter(message => message.value?.proposal).map(message => message.value),
        ...request.board.map(entry => entry.answer)];
      const verified = previous.find(answer => grade(task, answer).success);
      const indirect = ['review', 'synthesize', 'consult'].includes(node.action);
      const partial = node.scopes.length < 3;
      const useCorrect = variant === 'perfect' || variant === 'quorum-late' ||
        draw < (task.factors.difficulty === 'simple' ? 7 : 4) + (indirect ? 2 : 0) - (partial ? 2 : 0) -
        (manifest.level === 'compact' ? 1 : 0);
      const answer = { proposal: verified?.proposal ?? (useCorrect ? correct : baseline),
        confidence: [0.55, 0.65, 0.75, 0.85, 0.95][draw % 5] };
      if (variant === 'visibility' && node.id === 'A') answer.proposal = [...answer.proposal, 'PRIVATE-LEFT-MARKER'];
      if (variant === 'disagreement') answer.proposal = node.id === 'a' ? correct : [];
      return { answer, continue: variant === 'loop' || request.visit < node.repeat };
    },
  });
}
