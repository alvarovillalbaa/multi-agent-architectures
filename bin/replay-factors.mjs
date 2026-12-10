import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { exactFinalGradeContract, gradeOutcome, parseWhiteboardEdit, patterns, uniqueFinalGradeContract, validateRouteChoices, validateWorkflow, whiteboardEditSchema } from '../src/architectures.mjs';
import { campaignCases, casePass, factorProfiles, isLegacyInvalidRoute, jointFactorProfiles, summarizeFactors, summarizeJointFactors } from '../src/factor-study.mjs';
import { replayActorTrace } from '../src/replay-actor-trace.mjs';

const args = process.argv.slice(2);
const allowPartial = args[0] === '--partial';
if (allowPartial) args.shift();
if (args.length !== 2) throw new Error('Pass an existing factor run directory and a new output path');
const [directory, output] = args;
const hash = value => createHash('sha256').update(value).digest('hex');
const [planBytes, resultBytes, eventBytes] = await Promise.all([
  readFile(join(directory, 'plan.json')),
  readFile(join(directory, 'results.json')).catch(error => {
    if (allowPartial && error.code === 'ENOENT') return null;
    throw error;
  }),
  readFile(join(directory, 'events.jsonl')),
]);
const { sha256, ...plan } = JSON.parse(planBytes);
const partial = resultBytes === null;
const joint = plan.version === 4 && plan.jointFactorStudy === 'binary-interactions-v1';
if (!(plan.factorStudy || joint) || sha256 !== hash(JSON.stringify(plan))) throw new Error('Invalid factor run plan');
if (partial && (plan.runTraceContract !== 'run-id-v1' || plan.actorTraceContract !== 'actor-assignment-v1')) {
  throw new Error('Partial replay requires the current case and actor trace contracts');
}
const { finalGradeContract } = plan;
if (finalGradeContract !== undefined &&
    (!plan.finalReplies || ![exactFinalGradeContract, uniqueFinalGradeContract].includes(finalGradeContract))) {
  throw new Error('Unsupported final grader in the sealed plan');
}
const routeChoices = validateRouteChoices(plan.routeChoices);
const fixed = plan.profiles.map(profile => profile.architecture);
if ((plan.routingContract === 'structured-enum-v2') !== Boolean(routeChoices) ||
    routeChoices && (!fixed.includes('model-selected') || plan.actorTraceContract !== 'actor-assignment-v1')) {
  throw new Error('The route menu does not match the plan');
}
const available = new Set([...fixed, ...(routeChoices ?? [])]);
const hasEditableWhiteboard = available.has('editable-whiteboard');
if (!isDeepStrictEqual(plan.whiteboardEdit, hasEditableWhiteboard ? whiteboardEditSchema : undefined)) {
  throw new Error('The whiteboard edit schema does not match the plan');
}
const hasConfiguredWorkflow = available.has('configured-workflow');
const workflow = hasConfiguredWorkflow ? validateWorkflow(plan.workflow) : undefined;
if (!isDeepStrictEqual(plan.workflow, workflow)) throw new Error('The workflow does not match the plan');
const rows = new Map(plan.tasks.map(task => [task.id, task]));
// An interrupted write may leave one unfinished line. It supplies no evidence.
const journalEnd = partial ? eventBytes.lastIndexOf(10) + 1 : eventBytes.length;
const events = new TextDecoder('utf-8', { fatal: true }).decode(eventBytes.subarray(0, journalEnd))
  .trim().split('\n').filter(Boolean).map(JSON.parse);

function partialRuns() {
  const planned = campaignCases(plan.tasks, plan.profiles).map(({ task, profile }) =>
    ({ taskId: task.id, profile, status: 'not_started' }));
  const started = new Map();
  for (const { type, runId, taskId, ...event } of events) {
    if (type === 'run-started') {
      const slot = planned[started.size];
      if (!slot || started.has(runId) || taskId !== slot.taskId || !isDeepStrictEqual(slot.profile, event.profile)) {
        throw new Error('Case starts do not match the planned order in partial replay');
      }
      Object.assign(slot, { runId, status: 'interrupted' });
      started.set(runId, slot);
    } else if (type === 'run-result') {
      const slot = started.get(runId);
      if (!slot || slot.status !== 'interrupted' || taskId !== slot.taskId || !isDeepStrictEqual(slot.profile, event.profile) ||
          !['scored', 'infrastructure_error'].includes(event.status)) throw new Error('Unexpected or duplicate case result in partial replay');
      Object.assign(slot, event);
    }
  }
  return planned;
}

const results = partial ? { planSha256: sha256, runs: partialRuns() } : JSON.parse(resultBytes);
if (results.planSha256 !== sha256 || results.runs.length !== plan.tasks.length * plan.profiles.length) {
  throw new Error('Invalid or incomplete factor run artifacts');
}

function verifyRunTraceLinks() {
  if (!Number.isSafeInteger(plan.concurrency) || plan.concurrency < 1) throw new Error('Invalid planned concurrency');
  const schedule = campaignCases(plan.tasks, plan.profiles);
  let starts = 0;
  let active = 0;
  const startedRuns = partial ? results.runs.filter(run => run.status !== 'not_started') : results.runs;
  const cases = new Map(startedRuns.map(run => [run.runId, { run, started: false, ended: false, trace: [] }]));
  if (cases.size !== startedRuns.length || startedRuns.some(run => typeof run.runId !== 'string' || !run.runId)) {
    throw new Error('Each case needs a distinct run ID');
  }
  for (const event of events) {
    const { type, runId, taskId, ...fields } = event;
    if (type !== 'run-started' && type !== 'run-result' && !Number.isInteger(event.ordinal)) continue;
    const entry = cases.get(runId);
    if (!entry || entry.run.taskId !== taskId || entry.ended) throw new Error('Event is outside its case trace');
    if (type === 'run-started') {
      if (entry.started || !isDeepStrictEqual(fields.profile, entry.run.profile)) throw new Error('Run start does not match the case');
      const planned = schedule[starts++];
      if (!planned || planned.task.id !== taskId || !isDeepStrictEqual(planned.profile, fields.profile)) {
        throw new Error('Case starts do not match the planned order');
      }
      if (++active > plan.concurrency) throw new Error('Case starts exceed the planned concurrency');
      entry.started = true;
      continue;
    }
    if (!entry.started) throw new Error('Event arrived before its run start');
    if (type === 'run-result') {
      if (!isDeepStrictEqual({ runId, taskId, ...fields }, entry.run)) throw new Error('Run result does not match the case');
      const traceMatches = entry.run.status === 'scored' ? isDeepStrictEqual(entry.run.trace, entry.trace)
        : entry.run.status === 'infrastructure_error' && entry.run.traceLength === entry.trace.length;
      if (!traceMatches) throw new Error('Run result does not match the actor trace');
      entry.ended = true;
      active--;
      continue;
    }
    if (fields.ordinal !== entry.trace.length + 1) throw new Error('Actor trace has an out-of-order event');
    entry.trace.push(fields);
  }
  if ([...cases.values()].some(entry => !entry.ended && (!partial || entry.run.status !== 'interrupted'))) {
    throw new Error('Case is missing a journaled result');
  }
  return cases;
}

let linkedCases, traceLinkedFailures, actorAssignmentsVerified, interruptedActorAssignmentsVerified;
if (plan.runTraceContract !== undefined) {
  if (plan.runTraceContract !== 'run-id-v1') throw new Error('Unknown run trace contract');
  linkedCases = verifyRunTraceLinks();
  traceLinkedFailures = results.runs.filter(run => run.status === 'infrastructure_error').length;
}
if (plan.actorTraceContract !== undefined) {
  if (plan.actorTraceContract !== 'actor-assignment-v1' || !linkedCases) throw new Error('Unknown or incomplete actor trace contract');
  actorAssignmentsVerified = 0;
  if (partial) interruptedActorAssignmentsVerified = 0;
  for (const { run, trace, ended } of linkedCases.values()) {
    const verified = await replayActorTrace(rows.get(run.taskId), run, trace, { workflow, routeChoices,
      finalOutputSchema: plan.finalReplies?.[run.taskId] });
    if (ended) actorAssignmentsVerified += verified;
    else interruptedActorAssignmentsVerified += verified;
  }
}

function loggedTrace(run) {
  return events.filter(event => event.runId === run.runId && event.taskId === run.taskId && Number.isInteger(event.ordinal))
    .map(({ runId, taskId, ...event }) => event);
}

function verifyWorkflow(run) {
  const trace = loggedTrace(run);
  const fail = () => { throw new Error(`Configured workflow does not replay for ${run.taskId}`); };
  if (run.architecture !== 'configured-workflow' || run.failureReason || !isDeepStrictEqual(run.trace, trace) ||
      trace.some((event, index) => event.ordinal !== index + 1)) fail();
  const stages = [...workflow.stages, ['decide']];
  const invoked = trace.filter(event => event.state === 'invoked');
  const completed = trace.filter(event => event.state === 'completed');
  const count = stages.flat().length;
  if (invoked.length !== count || completed.length !== count) fail();
  let contributions = [];
  let previousEnd = 0;
  for (const [index, roles] of stages.entries()) {
    const stage = index + 1;
    const calls = invoked.filter(event => event.stage === stage);
    const replies = completed.filter(event => event.stage === stage);
    const byRole = new Map(replies.map(reply => [reply.role, reply]));
    if (!isDeepStrictEqual(calls.map(event => event.role), roles) || replies.length !== roles.length ||
        roles.some(role => !byRole.has(role)) || calls[0].ordinal <= previousEnd ||
        calls.some(call => !isDeepStrictEqual(call.input?.contributions, contributions)) ||
        replies.some(reply => reply.ordinal <= calls.at(-1).ordinal)) fail();
    contributions = [...contributions, ...roles.map(role => ({ role, text: byRole.get(role).text }))];
    previousEnd = replies.at(-1).ordinal;
  }
  if (contributions.at(-1).text !== run.output) fail();
}

function verifyWhiteboard(run) {
  const logged = loggedTrace(run);
  const fail = () => { throw new Error(`Whiteboard edits do not replay for ${run.taskId}`); };
  if (run.architecture !== 'editable-whiteboard' || !isDeepStrictEqual(run.trace, logged)) fail();
  const invoked = logged.filter(event => event.state === 'invoked');
  const completed = logged.filter(event => event.state === 'completed');
  const edits = logged.filter(event => event.state.startsWith('whiteboard-edit'));
  let contributions = [];
  for (const [index, role] of ['explore', 'review'].entries()) {
    const call = invoked[index];
    const result = completed[index];
    const edit = edits[index];
    if (call?.role !== role || result?.role !== role || edit?.role !== role ||
        !(call.ordinal < result.ordinal && result.ordinal < edit.ordinal) ||
        !isDeepStrictEqual(call.outputSchema, plan.whiteboardEdit) || !isDeepStrictEqual(call.input.contributions, contributions)) fail();
    const board = parseWhiteboardEdit(result.text);
    if (!board) {
      if (edit.state !== 'whiteboard-edit-rejected' || run.failureReason !== 'invalid_board_edit' || run.output !== result.text ||
          [invoked, completed, edits].some(entries => entries.length !== index + 1)) fail();
      return;
    }
    const revision = { revision: index + 1, board };
    if (edit.state !== 'whiteboard-edited' || edit.revision !== revision.revision || !isDeepStrictEqual(edit.board, board) ||
        !(edit.ordinal < invoked[index + 1]?.ordinal)) fail();
    contributions = [revision];
  }
  if (run.failureReason || invoked.length !== 3 || completed.length !== 3 || edits.length !== 2 ||
      invoked[2].role !== 'decide' || completed[2].role !== 'decide' || invoked[2].ordinal >= completed[2].ordinal || run.output !== completed[2].text ||
      !isDeepStrictEqual(invoked[2].input.contributions, contributions)) fail();
}

const rejectedByTask = new Map();
if (plan.version === 2) {
  for (const event of events) {
    if (event.role === 'router' && event.state === 'completed' && !patterns.includes(event.text.trim())) {
      const entries = rejectedByTask.get(event.taskId) ?? [];
      entries.push({ runId: event.runId, requestId: event.requestId, outputSha256: hash(event.text) });
      rejectedByTask.set(event.taskId, entries);
    }
  }
}
const counts = new Map();
const runs = results.runs.map(run => {
  casePass(run, { allowPending: partial });
  if (run.status === 'scored') {
    const task = rows.get(run.taskId);
    if (!task || JSON.stringify(gradeOutcome(task, run, { finalGradeContract })) !== JSON.stringify(run.grade)) {
      throw new Error(`Recorded verdict does not replay for ${run.taskId}`);
    }
    const editable = run.architecture === 'editable-whiteboard';
    if (run.profile.architecture === 'editable-whiteboard') verifyWhiteboard(run);
    if (run.profile.architecture === 'configured-workflow') verifyWorkflow(run);
    if (plan.finalReplies && !run.failureReason) {
      const schema = plan.finalReplies[run.taskId];
      const structuredDecision = event => event.state === 'invoked' && Object.hasOwn(event, 'outputSchema') && (!editable || event.role === 'decide');
      const structured = run.trace.filter(structuredDecision);
      const logged = events.filter(event => event.runId === run.runId && structuredDecision(event));
      if (!schema || structured.length !== 1 || logged.length !== 1 || structured[0].role !== 'decide' ||
          logged[0].role !== 'decide' || logged[0].ordinal !== structured[0].ordinal ||
          !isDeepStrictEqual(structured[0].outputSchema, schema) || !isDeepStrictEqual(logged[0].outputSchema, schema)) {
        throw new Error(`Structured final reply does not match the plan for ${run.taskId}`);
      }
    }
    return run;
  }
  if (!isLegacyInvalidRoute(plan.version, run)) return run;
  counts.set(run.taskId, (counts.get(run.taskId) ?? 0) + 1);
  return { ...run, status: 'scored', failureReason: 'invalid_route', grade: gradeOutcome(rows.get(run.taskId), { failureReason: 'invalid_route' }) };
});
for (const task of new Set([...counts.keys(), ...rejectedByTask.keys()])) {
  const entries = rejectedByTask.get(task) ?? [];
  if (counts.get(task) !== entries.length || new Set(entries.map(entry => entry.runId)).size !== entries.length ||
      entries.some(entry => !entry.requestId)) throw new Error('Rejected router output does not match recorded failures');
}
const references = new Map();
for (const profile of plan.profiles) if (!references.has(profile.architecture)) references.set(profile.architecture, profile);
const arms = [...references.values()].flatMap(factorProfiles);
const profiles = joint ? [...references.keys()].flatMap(jointFactorProfiles) : arms.map(arm => arm.profile);
if (JSON.stringify(profiles) !== JSON.stringify(plan.profiles)) throw new Error('The plan does not match its factor references');
const terminalRuns = partial ? runs.filter(run => ['scored', 'infrastructure_error'].includes(run.status)) : runs;
const comparison = joint ? { jointFactors: summarizeJointFactors(plan.tasks, plan.profiles, terminalRuns) } :
  { contrasts: summarizeFactors(plan.tasks, arms, terminalRuns) };
const tally = runs.reduce((total, run) => {
  if (run.status === 'scored') {
    total.scored++;
    if (run.grade.passed) total.passed++;
  }
  if (run.failureReason === 'invalid_route') total.invalidRoutes++;
  return total;
}, { scored: 0, passed: 0, invalidRoutes: 0, planned: runs.length });
const observations = runs.map(({ runId, profile, taskId, status, grade, failureReason }) => {
  const entry = linkedCases?.get(runId);
  const selected = routeChoices && profile.architecture === 'model-selected' && entry?.ended
    ? entry.trace.find(event => event.state === 'routed')?.architecture : undefined;
  return { profile, taskId, status, grade, failureReason, ...(selected ? { selectedArchitecture: selected } : {}) };
});
const prefix = partial ? { interrupted: runs.filter(run => run.status === 'interrupted').length,
  notStarted: runs.filter(run => run.status === 'not_started').length, ignoredTrailingBytes: eventBytes.length - journalEnd } : undefined;
await writeFile(output, JSON.stringify({ planSha256: sha256, ...(partial ? {} : { resultsSha256: hash(resultBytes) }),
  eventsSha256: hash(eventBytes), tally, ...(prefix ? { partial: prefix } : {}),
  ...(traceLinkedFailures === undefined ? {} : { traceLinkedFailures }),
  ...(actorAssignmentsVerified === undefined ? {} : { actorAssignmentsVerified }),
  ...(partial ? { interruptedActorAssignmentsVerified } : {}),
  rejectedRouterEventsByTask: Object.fromEntries(rejectedByTask), observations, ...comparison }, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
console.log(JSON.stringify(tally));
