import { z } from 'zod';
import { canonical, digest, seal, unseal, validateSpec } from './graph-contract.mjs';
import { executeGraph, replayGraph } from './graph-engine.mjs';

const id = z.string().regex(/^[A-Za-z][A-Za-z0-9_-]{0,63}$/);
const hash = z.string().regex(/^[a-f0-9]{64}$/);
const count = cap => z.number().int().min(0).max(cap);
const scopes = z.array(z.enum(['public', 'left', 'right'])).min(1).max(3);
const json = z.json();
const item = z.record(z.string(), json);
const task = item.and(z.object({ id, instructions: z.string().min(1).max(2048).optional() }).passthrough());
const link = item.and(z.object({ from: id, to: id }).passthrough());
const input = z.strictObject({ phase: id, task: id, projection: z.enum(['none', 'proposal', 'value']), required: z.boolean().default(true) });
const shared = { id, checkpoint: z.boolean().default(false), outputScopes: scopes };
const graphPhase = z.strictObject({ ...shared, kind: z.literal('graph'), graph: id, family: id, tasks: z.array(task).min(1),
  dependencies: z.array(link), output: id, bundles: z.record(id, z.array(id)).default({}), limits: item,
  inputs: z.array(input).max(32).default([]) });
const operationPhase = z.strictObject({ ...shared, kind: z.literal('operation'), operator: id, version: id, input: json,
  references: z.array(id).default([]) });
const phase = z.discriminatedUnion('kind', [graphPhase, operationPhase]);
const writePolicy = z.strictObject({ version: z.literal('TaskPlanAuthority/v1'), revisionLimit: count(16), phaseLimit: count(24),
  requestLimit: count(200), scopes, primitives: z.array(id), tools: z.array(id), skills: z.array(id), operators: z.record(id, id) });
const taskPlan = z.strictObject({ version: z.literal('TaskPlan/v2'), id, authoritySha256: hash, phases: z.array(phase).min(1) });
const operation = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('insert-phase'), after: id, phase }),
  z.strictObject({ op: z.literal('replace-phase'), phase }),
  z.strictObject({ op: z.literal('remove-phase'), phase: id }),
  z.strictObject({ op: z.literal('put-task'), phase: id, task, dependsOn: z.array(link) }),
  z.strictObject({ op: z.literal('remove-task'), phase: id, task: id }),
]);
const patchSchema = z.strictObject({ version: z.literal('TaskPlanPatch/v1'), baseSha256: hash, checkpoint: id,
  operations: z.array(operation).min(1).max(24) });

function insist(condition, reason) { if (!condition) throw new Error(reason); }

export const defaultTaskPrimitives = ['agent-solve', 'agent-review', 'agent-synthesize', 'agent-consult',
  'tool-facts', 'tool-check-format', 'tool-reserve-itinerary', 'verifier-majority', 'verifier-weighted', 'verifier-first',
  'decision-route', 'decision-patch', 'decision-retire', 'decision-offers', 'decision-queue-claim',
  'human-approve', 'human-review-async', 'human-escalate', 'artifact-answer'];

export function taskAuthority(value = {}) {
  return seal(writePolicy.parse({ version: 'TaskPlanAuthority/v1', revisionLimit: 4, phaseLimit: 8, requestLimit: 32,
    scopes: ['public', 'left', 'right'], primitives: defaultTaskPrimitives,
    tools: ['facts', 'check-format', 'reserve-itinerary'], skills: ['schedule', 'optimizer', 'labels'], operators: {}, ...value }));
}

export function compilePhase(value) {
  const section = graphPhase.parse(value);
  const nodes = section.tasks.map(({ instructions, ...node }) => {
    insist(!instructions || node.kind === 'agent', 'Only an agent task accepts delegated instructions');
    return node;
  });
  return seal(validateSpec({ version: 'ArchitectureSpec/v1', id: section.graph, family: section.family,
    nodes, edges: section.dependencies, final: section.output, bundles: section.bundles, limits: section.limits }));
}

export function requestsFor(graph) {
  return graph.nodes.reduce((total, node) => {
    if (node.kind !== 'agent' && !(node.kind === 'decision' && node.policy !== 'rule')) return total;
    return total + node.repeat * (node.retry ? 2 : 1) * (node.tools.includes('facts') ? 2 : 1);
  }, 0);
}

export function graphPhaseFrom(value, options = {}) {
  const graph = validateSpec(value.sha256 ? unseal(value) : value);
  return graphPhase.parse({ kind: 'graph', id: graph.id, graph: graph.id, family: graph.family, tasks: graph.nodes,
    dependencies: graph.edges, output: graph.final, bundles: graph.bundles, limits: graph.limits,
    outputScopes: [...new Set(graph.nodes.flatMap(node => node.scopes))].sort(), ...options });
}

export function createTaskPlan(value, authority) {
  const parsed = taskPlan.parse({ version: 'TaskPlan/v2', authoritySha256: authority.sha256, ...value });
  const plan = seal(parsed);
  validateTaskPlan(plan, authority);
  return plan;
}

export function validateTaskPlan(sealed, authority) {
  const plan = taskPlan.parse(unseal(sealed));
  const policy = writePolicy.parse(unseal(authority));
  insist(plan.authoritySha256 === authority.sha256, 'Task plan authority changed');
  insist(plan.phases.length <= policy.phaseLimit, 'Phase ceiling exceeded');
  const prior = new Map(), graphs = new Map();
  let requests = 0;
  for (const section of plan.phases) {
    insist(!prior.has(section.id), 'Duplicate phase identifier');
    insist(new Set(section.outputScopes).size === section.outputScopes.length &&
      section.outputScopes.every(scope => policy.scopes.includes(scope)), 'Unauthorised phase output scope');
    if (section.kind === 'graph') {
      const graph = compilePhase(section);
      graphs.set(section.id, graph);
      for (const node of graph.nodes) {
        insist(policy.primitives.includes(`${node.kind}-${node.action}`), 'Unauthorised task primitive');
        insist(node.scopes.every(scope => policy.scopes.includes(scope) && section.outputScopes.includes(scope)), 'Task scope outside authority or artifact coverage');
        insist(node.tools.every(tool => policy.tools.includes(tool)) && node.skills.every(skill => policy.skills.includes(skill)), 'Task tool or skill outside authority');
      }
      const seen = new Set();
      for (const link of section.inputs) {
        const source = prior.get(link.phase);
        const recipient = graph.nodes.find(node => node.id === link.task);
        const pair = `${link.phase}/${link.task}`;
        insist(source && recipient?.kind === 'agent' && !seen.has(pair), 'Invalid prior artifact binding');
        insist(link.projection === 'none' || source.outputScopes.every(scope => recipient.scopes.includes(scope)), 'Artifact scope exceeds recipient authority');
        insist(link.projection === 'none' || (source.kind === 'graph' ? link.projection === 'proposal' : link.projection === 'value'), 'Artifact projection does not match the producer');
        seen.add(pair);
      }
      requests += requestsFor(graph);
    } else {
      insist(Object.hasOwn(policy.operators, section.operator) && policy.operators[section.operator] === section.version, 'Unregistered operator version');
      insist(new Set(section.references).size === section.references.length && section.references.every(reference =>
        prior.get(reference)?.outputScopes.every(scope => section.outputScopes.includes(scope))), 'Invalid or out-of-scope operator artifact dependency');
    }
    prior.set(section.id, section);
  }
  insist(requests <= policy.requestLimit, 'Episode request ceiling exceeded');
  return { plan, policy, graphs, requests };
}

export function reviseTaskPlan(current, raw, { completed, revisions, retired = [] }, authority) {
  const patch = patchSchema.parse(raw);
  const { plan, policy } = validateTaskPlan(current, authority);
  const updated = structuredClone(plan.phases);
  const boundary = completed.length - 1;
  insist(boundary >= 0 && plan.phases[boundary]?.id === patch.checkpoint && plan.phases[boundary].checkpoint &&
    completed.every((name, i) => updated[i]?.id === name), 'Patch is outside an execution checkpoint');
  insist(revisions < policy.revisionLimit && patch.baseSha256 === current.sha256, 'Stale patch or revision ceiling exceeded');
  function mutable(name) {
    const index = updated.findIndex(section => section.id === name);
    insist(index > boundary, 'Completed or unknown phase is immutable');
    return index;
  }
  const removed = new Set(retired);
  for (const edit of patch.operations) {
    if (edit.op === 'insert-phase') {
      const at = edit.after === patch.checkpoint ? boundary : mutable(edit.after);
      insist(!removed.has(edit.phase.id) && !updated.some(section => section.id === edit.phase.id), 'Duplicate or retired phase identifier');
      updated.splice(at + 1, 0, edit.phase);
    } else if (edit.op === 'replace-phase') updated[mutable(edit.phase.id)] = edit.phase;
    else if (edit.op === 'remove-phase') {
      removed.add(edit.phase);
      updated.splice(mutable(edit.phase), 1);
    } else {
      const target = updated[mutable(edit.phase)];
      insist(target.kind === 'graph', 'Tasks can only be edited within a graph phase');
      if (edit.op === 'put-task') {
        insist(edit.dependsOn.every(edge => edge.to === edit.task.id), 'Task patch contains an unrelated dependency');
        const index = target.tasks.findIndex(node => node.id === edit.task.id);
        if (index < 0) target.tasks.push(edit.task);
        else target.tasks[index] = edit.task;
        target.dependencies = [...target.dependencies.filter(edge => edge.to !== edit.task.id), ...edit.dependsOn];
      } else {
        insist(target.tasks.some(node => node.id === edit.task), 'Unknown task to remove');
        target.tasks = target.tasks.filter(node => node.id !== edit.task);
        target.dependencies = target.dependencies.filter(edge => edge.to !== edit.task && edge.from !== edit.task);
      }
    }
  }
  return { plan: createTaskPlan({ ...plan, phases: updated }, authority), retired: [...removed] };
}

function graphTrial(run, section, graph, modelTask, bindings, attempt, requestCapMicrousd) {
  const directives = Object.fromEntries(section.tasks.filter(task => task.instructions).map(task => [task.id, task.instructions]));
  const annotated = Object.keys(directives).length > 0;
  return seal({ version: 'TrialManifest/v1', id: digest([run, section.id, attempt, graph.sha256, modelTask.sha256, ...(annotated ? [digest(directives)] : [])]),
    task: modelTask, taskSha256: modelTask.sha256, architectureSha256: graph.sha256,
    level: 'full', repetition: 0, episodeCapMicrousd: requestCapMicrousd * requestsFor(graph), requestCapMicrousd, simulatedHuman: 'approve', bindings,
    ...(annotated ? { directives } : {}) });
}

function withBindings(driver, bindings, directives) {
  return { ...driver, start(context) {
    const injected = bindings.filter(link => link.task === context.node.id && link.value !== null).map(link => ({ from: link.phase,
      channel: 'checkpoint', value: structuredClone(link.value), weight: 1 }));
    const instructions = directives?.[context.node.id];
    const facts = instructions ? { ...context.request.facts, public: { ...context.request.facts.public, delegatedTask: instructions } } : context.request.facts;
    return driver.start({ ...context, request: { ...context.request, facts, messages: [...context.request.messages, ...injected] } });
  } };
}

/** Execute an episode and admit only typed edits to its not-yet-started remainder. */
export async function executeTaskPlan(initial, { authority, modelTask, makeDriver, propose, operators = new Map(), runId, replay,
  requestCapMicrousd = 0 }) {
  insist(Number.isSafeInteger(requestCapMicrousd) && requestCapMicrousd >= 0 && requestCapMicrousd <= Math.floor(Number.MAX_SAFE_INTEGER / 200), 'Invalid task-plan request ceiling');
  let current = initial, retired = [], revisions = 0;
  const history = [], outputs = new Map(), completed = [];
  const run = runId ?? digest([initial.sha256, modelTask.sha256]);
  unseal(modelTask);
  if (replay) unseal(replay);
  while (true) {
    const { plan, graphs } = validateTaskPlan(current, authority);
    const section = plan.phases[completed.length];
    if (!section) break;
    const expected = replay?.history[history.length];
    if (replay) insist(expected?.section === section.id, 'Replay phase does not match executable revision');
    let evidence, artifact;
    if (section.kind === 'operation') {
      const trusted = operators.get(section.operator);
      insist(trusted?.version === section.version, 'Operator implementation unavailable');
      const artifacts = Object.fromEntries(section.references.map(reference => {
        const output = outputs.get(reference);
        insist(output?.status === 'completed', 'Required operator artifact unavailable');
        return [reference, output];
      }));
      const context = structuredClone({ input: section.input, artifacts });
      const value = json.parse(replay ? await trusted.replay(context, expected.evidence) : await trusted.run(context));
      evidence = value;
      artifact = { status: 'completed', proposal: null, value };
    } else {
      const bindings = section.inputs.map(link => {
        const output = outputs.get(link.phase);
        insist(output && (!link.required || output.status === 'completed'), 'Required prior artifact unavailable');
        const value = link.projection === 'none' ? null : (link.projection === 'proposal' ? output.proposal : output.value) ?? null;
        insist(!link.required || link.projection === 'none' || value !== null, 'Required artifact projection is empty');
        return { ...link, value };
      });
      const graph = graphs.get(section.id);
      const trial = graphTrial(run, section, graph, modelTask, bindings, completed.length, requestCapMicrousd);
      const trace = replay ? await replayGraph(graph, trial, expected.evidence.trace) :
        await executeGraph(graph, trial, withBindings(makeDriver({ section, graph, trial }), bindings, trial.directives));
      evidence = { trial, trace };
      artifact = { status: trace.result.status, proposal: trace.result.answer };
    }
    outputs.set(section.id, artifact);
    completed.push(section.id);
    const entry = { section: section.id, revision: current.sha256, evidence, artifact, patch: null };
    if (section.checkpoint) {
      const proposed = replay ? expected.patch?.candidate : await propose?.({ checkpoint: section.id, baseSha256: current.sha256,
        next: plan.phases.slice(completed.length).map(next => next.id), artifact: section.outputScopes.length === 1 &&
          section.outputScopes[0] === 'public' ? structuredClone(artifact) : { status: artifact.status } });
      if (proposed != null) {
        const candidate = json.parse(proposed);
        try {
          const next = reviseTaskPlan(current, candidate, { completed, revisions, retired }, authority);
          current = next.plan;
          retired = next.retired;
          revisions++;
          entry.patch = { candidate, admitted: true, next: current.sha256 };
        } catch (error) { entry.patch = { candidate, admitted: false, reason: error.message, next: current.sha256 }; }
      }
    }
    if (replay) insist(canonical(entry) === canonical(expected), 'Task plan replay differs');
    history.push(entry);
  }
  const result = seal({ version: 'TaskPlanExecution/v1', run, original: initial.sha256, final: current.sha256, revisions, history });
  if (replay) insist(result.sha256 === replay.sha256, 'Task plan replay has missing or additional history');
  return result;
}
