import { isDeepStrictEqual } from 'node:util';
import { runArchitecture } from './architectures.mjs';

const actorKey = ({ role, stage }) => JSON.stringify([role, stage]);
const withoutOrdinal = ({ ordinal, ...event }) => event;
const withoutCase = ({ runId, taskId, ...event }) => event;
const isTerminal = ({ state }) => state === 'completed' || state === 'failed';

function plannedSteps(events) {
  const steps = [];
  let settled = 0;
  for (const event of events) {
    if (isTerminal(event)) settled++;
    else if (event.state !== 'tool') steps.push({ settled, event: withoutOrdinal(event) });
  }
  return steps;
}

export async function replayActorTrace(task, run, trace, { workflow, routeChoices, finalOutputSchema }) {
  const fail = () => new Error(`Actor assignments do not replay for ${run.taskId}`);
  if (!task) throw fail();
  const interrupted = run.status === 'interrupted';
  const invoked = [];
  const active = new Map();
  const terminals = new Map();
  const evidence = new Map(task.evidence.map(({ id, content }) => [`read_${id}`, { id, content }]));
  for (const event of trace) {
    const key = actorKey(event);
    if (event.state === 'invoked') {
      if (active.has(key)) throw fail();
      invoked.push(event);
      active.set(key, event);
    } else if (event.state === 'tool') {
      const actor = active.get(key);
      if (!actor?.toolNames?.includes(event.name) || !evidence.has(event.name) ||
          !isDeepStrictEqual(evidence.get(event.name), event.result)) throw fail();
    } else if (isTerminal(event)) {
      const actor = active.get(key);
      if (!actor || actor.ordinal !== event.actorOrdinal) throw fail();
      terminals.set(event.actorOrdinal, event);
      active.delete(key);
    }
  }
  if (!interrupted && (!invoked.length || active.size)) throw fail();

  const reproduced = [];
  const actorFailed = new Error('Recorded actor failure');
  const endOfJournal = new Error('End of retained actor trace');
  let next = 0;
  let result;
  try {
    result = await runArchitecture(task, run.profile, {
      identity: run.runtime,
      async call({ actorTrace }) {
        const expected = invoked[next];
        if (!expected && interrupted) throw endOfJournal;
        if (!expected || actorKey(expected) !== actorKey(actorTrace)) throw fail();
        next++;
        const terminal = terminals.get(expected.ordinal);
        if (!terminal) throw endOfJournal;
        if (terminal.state === 'failed') throw actorFailed;
        return { text: terminal.text, usage: terminal.usage, requestId: terminal.requestId };
      },
    }, { workflow, routeChoices, finalOutputSchema, runId: run.runId, append: event => reproduced.push(withoutCase(event)) });
  } catch (error) {
    const recordedFailure = error === actorFailed && (interrupted || run.status === 'infrastructure_error');
    if (!recordedFailure && !(interrupted && error === endOfJournal)) throw fail();
  }

  // Siblings can settle in either order. Each invocation or workflow decision
  // must still follow the same number of settled calls as in the journal.
  const expectedSteps = plannedSteps(trace);
  const replayedSteps = plannedSteps(reproduced);
  const comparableSteps = interrupted ? replayedSteps.slice(0, expectedSteps.length) : replayedSteps;
  if (next !== invoked.length || !isDeepStrictEqual(comparableSteps, expectedSteps)) throw fail();

  if (interrupted) {
    const calls = reproduced.filter(event => event.state === 'invoked');
    const replayedTerminals = new Map(reproduced.filter(isTerminal).map(event => [event.actorOrdinal, event]));
    for (const [index, call] of invoked.entries()) {
      const recorded = terminals.get(call.ordinal);
      if (!recorded) continue;
      const replayed = replayedTerminals.get(calls[index].ordinal);
      if (!replayed || !isDeepStrictEqual({ ...withoutOrdinal(replayed), actorOrdinal: call.ordinal }, withoutOrdinal(recorded))) {
        throw fail();
      }
    }
    return invoked.length;
  }

  if (result && (run.status !== 'scored' || result.output !== run.output || result.architecture !== run.architecture ||
      result.failureReason !== run.failureReason || result.inputSha256 !== run.inputSha256)) throw fail();
  return invoked.length;
}
