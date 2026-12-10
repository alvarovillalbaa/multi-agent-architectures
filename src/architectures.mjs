import { createHash } from 'node:crypto';

export const patterns = ['single', 'sequential-council', 'parallel-council', 'whiteboard'];
export const defaultArchitectures = [...patterns, 'model-selected'];
export const architectureNames = [...defaultArchitectures, 'editable-whiteboard', 'configured-workflow'];
export const exactFinalGradeContract = 'exact-fields-v1';
export const uniqueFinalGradeContract = 'unique-exact-fields-v2';
const roleModes = ['uniform', 'general', 'specialized'];
const allocations = ['none', 'shared', 'role-specific'];
const councilStages = { 'sequential-council': [['explore'], ['review']], 'parallel-council': [['explore', 'review']] };

export const whiteboardEditSchema = {
  type: 'json_schema', name: 'whiteboard_edit', strict: true,
  schema: { type: 'object', properties: { proposal: { type: 'string' }, verification: { type: 'string' } },
    required: ['proposal', 'verification'], additionalProperties: false },
};

export function parseWhiteboardEdit(text) {
  let edit;
  try { edit = JSON.parse(text); } catch { return null; }
  if (!edit || Object.keys(edit).length !== 2 || typeof edit.proposal !== 'string' || !edit.proposal.trim() ||
      typeof edit.verification !== 'string' || [edit.proposal, edit.verification].some(section => section.length > 3000)) return null;
  return { proposal: edit.proposal, verification: edit.verification };
}

const guidance = {
  uniform: 'Independently solve the user task. Use the supplied evidence and disclose material uncertainty.',
  explore: 'Enumerate credible solutions and cite evidence. Surface assumptions that could change the outcome.',
  review: 'Find gaps and contradictions in the available evidence and proposed solutions. Cite the relevant source IDs.',
  decide: 'Choose a final response using the available evidence and prior contributions. State the result directly.',
};

export function validateProfile(profile) {
  if (!architectureNames.includes(profile.architecture) || !roleModes.includes(profile.roles) ||
      !allocations.includes(profile.capabilities) || !allocations.includes(profile.expertise)) {
    throw new Error('Unknown architecture, role mode, capability allocation, or expertise allocation');
  }
  return profile;
}

export function validateRouteChoices(choices) {
  if (choices === undefined) return;
  if (!Array.isArray(choices) || !choices.length || new Set(choices).size !== choices.length ||
      [...choices].some(choice => choice === 'model-selected' || !architectureNames.includes(choice))) {
    throw new Error('Choose distinct registered architectures for the route menu');
  }
  return [...choices];
}

export function validateWorkflow(workflow) {
  if (workflow?.version !== 1 || Object.keys(workflow).length !== 2 || !Array.isArray(workflow.stages) ||
      workflow.stages.length < 1 || workflow.stages.length > 4 || [...workflow.stages].some(roles =>
        !Array.isArray(roles) || roles.length < 1 || roles.length > 2 || new Set(roles).size !== roles.length ||
        [...roles].some(role => role !== 'explore' && role !== 'review'))) {
    throw new Error('Use a version 1 workflow with one to four stages and distinct explore or review roles in each stage');
  }
  return { version: 1, stages: workflow.stages.map(roles => [...roles]) };
}

function allocated(entries, allocation, role) {
  if (allocation === 'none') return [];
  if (allocation === 'shared') return entries;
  return entries.filter(entry => entry.roles.includes(role));
}

function evidenceTools(evidence, capabilityMode, role) {
  return allocated(evidence, capabilityMode, role).map(item => ({
    name: `read_${item.id}`,
    description: `Read the frozen evidence entry ${item.id}.`,
    invoke: () => ({ id: item.id, content: item.content }),
  }));
}

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

export async function runArchitecture(task, profileInput, runtime, {
  append = async () => {}, finalOutputSchema, workflow, routeChoices, runId = crypto.randomUUID(),
} = {}) {
  const profile = validateProfile(profileInput);
  const menu = profile.architecture === 'model-selected' ? validateRouteChoices(routeChoices) : undefined;
  const routes = menu ?? patterns;
  const workflowSpec = profile.architecture === 'configured-workflow' || menu?.includes('configured-workflow')
    ? validateWorkflow(workflow) : undefined;
  const { prompt, kind, outputContract, evidence, skills } = task;
  const trace = [];
  let ordinal = 0;
  async function record(event) {
    const entry = { ...event, ordinal: ++ordinal };
    trace.push(entry);
    await append({ runId, taskId: task.id, ...entry });
    return entry.ordinal;
  }
  async function actor(role, contributions, { router = false, final = false, editBoard, stage } = {}) {
    const offerings = router ? [] : evidenceTools(evidence, profile.capabilities, role);
    const roleSkills = router ? [] : allocated(skills, profile.expertise, role);
    let instruction = profile.roles === 'uniform' ? guidance.uniform : guidance[role] ?? '';
    if (profile.roles === 'specialized' && task.specialists[role]) instruction += `\nAssignment: ${task.specialists[role]}`;
    if (router) {
      instruction = `Select one architecture based on the kind and complexity of the user prompt. Do not solve the task or explain your choice. Return a structured architecture value from: ${routes.join(', ')}.`;
      if (workflowSpec) instruction += ` The configured workflow uses these stages in order with concurrent roles in each stage. ${JSON.stringify(workflowSpec.stages)}`;
      if (menu?.includes('editable-whiteboard')) instruction += ' The editable whiteboard lets the reviewer revise the explorer’s proposal before the final decision.';
    }
    if (editBoard) instruction += `\n${editBoard} Return both board sections, proposal and verification, each at most 3000 characters.`;
    if (final) instruction += `\nFinal response contract: ${outputContract}`;
    const input = { taskId: task.id, prompt, kind, contributions, availableEvidence: evidence.map(item => item.id) };
    const outputSchema = editBoard ? whiteboardEditSchema : final ? finalOutputSchema : undefined;
    const structured = outputSchema ? { outputSchema } : {};
    const participant = stage === undefined ? { role } : { role, stage };
    const actorOrdinal = await record({ state: 'invoked', ...participant, instruction, input, skillIds: roleSkills.map(skill => skill.id), toolNames: offerings.map(tool => tool.name),
      ...structured, ...(router && menu ? { outputEnum: routes } : {}) });
    const actorTrace = { runId, taskId: task.id, actorOrdinal, ...participant };
    const tools = offerings.map(tool => ({ ...tool, invoke: async () => {
      const result = tool.invoke();
      await record({ state: 'tool', ...participant, name: tool.name, result });
      return result;
    } }));
    try {
      const result = await runtime.call({ role, instructions: instruction, input, tools, skills: roleSkills, actorTrace,
        ...(router ? { outputEnum: routes } : structured),
        signal: AbortSignal.timeout(80_000) });
      if (typeof result.text !== 'string' || !result.text.trim() || result.text.length > 32_000) throw new Error('Invalid actor output');
      await record({ state: 'completed', ...participant, actorOrdinal, text: result.text, usage: result.usage ?? null, requestId: result.requestId ?? null });
      return { role, text: result.text };
    } catch (error) {
      await record({ state: 'failed', ...participant, actorOrdinal });
      throw error;
    }
  }

  let architecture = profile.architecture;
  const finish = (output, failureReason) => ({ runId, taskId: task.id, profile, architecture, runtime: runtime.identity, output, trace,
    inputSha256: digest({ prompt, kind, outputContract, evidence, skills, profile, finalOutputSchema,
      ...(architecture === 'editable-whiteboard' ? { whiteboardEditSchema } : {}),
      ...(workflowSpec ? { workflow: workflowSpec } : {}), ...(menu ? { routeChoices: menu } : {}) }),
    ...(failureReason ? { failureReason } : {}) });
  if (architecture === 'model-selected') {
    const decision = (await actor('router', [], { router: true })).text.trim();
    if (!routes.includes(decision)) {
      await record({ state: 'routing-rejected', selection: decision });
      return finish(decision, 'invalid_route');
    }
    architecture = decision;
    await record({ state: 'routed', architecture });
  }
  let contributions = [];
  const configured = architecture === 'configured-workflow' ? workflowSpec : undefined;
  const stages = configured?.stages ?? councilStages[architecture];
  if (stages) {
    for (const [index, roles] of stages.entries()) {
      const stage = configured ? index + 1 : undefined;
      const pending = roles.map(role => actor(role, contributions, { stage }));
      const settled = await Promise.allSettled(pending);
      const failure = settled.find(result => result.status === 'rejected');
      if (failure) throw failure.reason;
      contributions = [...contributions, ...settled.map(result => result.value)];
    }
  } else if (architecture === 'whiteboard') {
    const board = [];
    for (const [role, section] of [['explore', 'Proposals'], ['review', 'Verification'], ['explore', 'Resolution']]) {
      const note = await actor(role, structuredClone(board));
      board.push({ revision: board.length + 1, section, ...note });
      await record({ state: 'whiteboard', revision: board.length, board: structuredClone(board) });
    }
    contributions = board;
  } else if (architecture === 'editable-whiteboard') {
    const stages = [
      ['explore', 'Write the initial proposal and note supporting evidence or uncertainty in verification.'],
      ['review', 'Review the current board against the available evidence. Correct the proposal in place and update verification. Keep any sections that are already sound.'],
    ];
    for (const [index, [role, editBoard]] of stages.entries()) {
      const edit = await actor(role, contributions, { editBoard });
      const board = parseWhiteboardEdit(edit.text);
      if (!board) {
        await record({ state: 'whiteboard-edit-rejected', role });
        return finish(edit.text, 'invalid_board_edit');
      }
      const revision = { revision: index + 1, board };
      await record({ state: 'whiteboard-edited', role, ...revision });
      contributions = [revision];
    }
  }
  const result = await actor('decide', contributions, { final: true, stage: configured ? configured.stages.length + 1 : undefined });
  return finish(result.text);
}

function hasUniqueJsonFields(text) {
  const objects = [];
  // The JSON parser already validated the grammar. Scan string tokens before looking for keys.
  for (const [token, quoted, colon] of text.matchAll(/("(?:[^"\\]|\\.)*")\s*(:)?|[{}]/gu)) {
    if (token === '{') objects.push(new Set());
    else if (token === '}') objects.pop();
    else if (colon) {
      const key = JSON.parse(quoted);
      const fields = objects.at(-1);
      if (fields.has(key)) return false;
      fields.add(key);
    }
  }
  return true;
}

export function gradeOutcome(task, result, {
  exactFinalFields = false, finalGradeContract = exactFinalFields ? exactFinalGradeContract : undefined,
} = {}) {
  let data = null;
  if (!result.failureReason) {
    try { data = JSON.parse(result.output); } catch { /* Invalid model output fails the checks. */ }
  }
  const object = data !== null && typeof data === 'object';
  const checks = Object.entries(task.expected).map(([field, expected]) => ({
    field, passed: object && Object.hasOwn(data, field) && digest(data[field]) === digest(expected),
  }));
  const passed = checks.every(check => check.passed);
  if (finalGradeContract === undefined) return { passed, checks };
  const exactFields = object && !Array.isArray(data) && Object.keys(data).length === checks.length &&
    checks.every(({ field }) => Object.hasOwn(data, field));
  if (finalGradeContract === exactFinalGradeContract) return { passed: passed && exactFields, checks, exactFields };
  if (finalGradeContract !== uniqueFinalGradeContract) throw new Error('Unsupported final grader');
  const uniqueFields = object && !Array.isArray(data) && hasUniqueJsonFields(result.output);
  return { passed: passed && exactFields && uniqueFields, checks, exactFields, uniqueFields };
}
