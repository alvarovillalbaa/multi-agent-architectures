import { Client } from 'eve/client';
import { eveActorSchema, eveModelContexts, eveSessionReservationMicrousd } from './eve-actor.mjs';
import { eveSkillContent } from './eve-skills.mjs';

export { eveSessionReservationMicrousd };

async function readTurnEvidence(delivery, signal, captureUsage) {
  const selectedModels = new Set();
  const runs = new Map();
  const usage = [];
  const capabilities = new Map();
  const completedCapabilities = [];
  let turnId = null;
  let handled = false;
  for await (const { type, data } of delivery.stream({ signal })) {
    if (type === 'delivery.consumed' && data.deliveryId === delivery.deliveryId) turnId = data.turnId;
    if (type === 'delivery.settled' && data.deliveryId === delivery.deliveryId) {
      handled = Boolean(turnId) && data.turnId === turnId && data.outcome === 'handled';
      break;
    }
    if (!turnId) continue;
    if (type === 'model.requested' && data.owner.turnId === turnId) runs.set(data.runId, { started: false, completed: false, usage: false });
    const modelRunId = data.runId ?? data.owner?.runId;
    const run = runs.get(modelRunId);
    if (type === 'model.started' && run) {
      run.started = true;
      run.modelId = data.modelId;
      selectedModels.add(data.modelId);
    }
    if (type === 'model.settled' && run) run.completed = data.outcome === 'completed';
    if (type === 'usage.recorded' && data.kind === 'model' && run?.started &&
        [data.usage?.inputTokens, data.usage?.outputTokens].every(value => Number.isSafeInteger(value) && value >= 0)) {
      if (run.usage) throw new Error('Eve reported duplicate usage for a model step');
      run.usage = true;
      usage.push(data.usage);
      await captureUsage?.({ ...data.usage, modelRunId, turnId, modelId: run.modelId });
    }
    if (type === 'call.requested' && (run?.started || data.owner.turnId === turnId || capabilities.has(data.owner.callId))) {
      const { name, kind } = data.capability;
      const evidenceId = kind === 'tool' && name === 'read_evidence' ? data.input?.id : undefined;
      capabilities.set(data.callId, { name, kind, ...(typeof evidenceId === 'string' ? { evidenceId } : {}) });
    }
    if (type === 'call.settled' && data.outcome === 'completed' && capabilities.has(data.callId)) {
      completedCapabilities.push(capabilities.get(data.callId));
    }
  }
  const completedRuns = [...runs.entries()].filter(([, run]) => run.completed);
  const evidenceComplete = handled && completedRuns.length > 0 && completedRuns.every(([, run]) => run.usage);
  return { deliveryId: delivery.deliveryId, turnId, selectedModels: [...selectedModels], usage, completedCapabilities,
    completedModelRuns: completedRuns.map(([id]) => id), evidenceComplete };
}

function httpClient() {
  const rawUrl = process.env.EVE_RESEARCH_URL;
  if (!rawUrl) throw new Error('Set EVE_RESEARCH_URL to the running research Eve server');
  const url = new URL(rawUrl);
  const bearer = process.env.EVE_RESEARCH_TOKEN;
  if (!(url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) && !(url.protocol === 'https:' && bearer)) {
    throw new Error('Use a local Eve server or an authenticated HTTPS Eve server');
  }
  return new Client({ baseUrl: url.href, ...(bearer ? { auth: { bearer } } : {}) });
}

export function eveRuntime({ model, budgetMicrousd, append = async () => {}, client, runtime = 'Vercel Eve' }) {
  if (!Object.hasOwn(eveModelContexts, model)) throw new Error('Choose a registered Eve research model');
  const sessions = (client ?? httpClient()).sessions;
  let liability = 0;
  const reserveMicrousd = eveSessionReservationMicrousd;
  return {
    identity: { provider: 'vercel-ai-gateway', model, runtime, budgetMicrousd },
    get liabilityMicrousd() { return liability; },
    async call({ role, instructions, input, tools = [], skills = [], signal, outputEnum, outputSchema, actorTrace }) {
      signal?.throwIfAborted();
      if (outputSchema && (outputEnum || outputSchema.type !== 'json_schema' || outputSchema.strict !== true ||
          outputSchema.schema?.type !== 'object')) {
        throw new Error('Specify one strict JSON object schema or one routing enum');
      }
      for (const skill of skills) {
        const expected = eveSkillContent(role, input, skill.id);
        if (!expected || expected !== skill.text) throw new Error(`Eve skill content mismatch for ${skill.id}`);
      }
      if (tools.some(tool => !/^read_[a-z_]+$/.test(tool.name))) throw new Error('Unexpected tool for the research Eve agent');
      if (liability + reserveMicrousd > budgetMicrousd) throw new Error('Eve session reservations would exceed the campaign budget');
      liability += reserveMicrousd;
      const attribution = actorTrace ? { actorTrace } : {};
      await append({ type: 'eve-reservation', model, role, reserveMicrousd, liability, ...attribution });
      const replyInstructions = outputSchema ? `${instructions}\nUse eve__reply to submit the final object after checking the available evidence.` : instructions;
      const envelope = { schema: eveActorSchema, model, role, instructions: replyInstructions, input,
        skillIds: skills.map(skill => skill.id), evidenceIds: tools.map(spec => spec.name.replace(/^read_/, '')) };
      const nativeSchema = outputEnum ? { type: 'object', properties: { architecture: { type: 'string', enum: outputEnum } },
        required: ['architecture'], additionalProperties: false } : outputSchema?.schema;
      const { session, delivery } = await sessions.create({ message: JSON.stringify(envelope), signal, outputSchema: nativeSchema });
      if (!delivery) throw new Error('Eve did not acknowledge the actor request');
      const reader = new AbortController();
      const streamSignal = signal ? AbortSignal.any([signal, reader.signal]) : reader.signal;
      let outcome, observed;
      const captureUsage = actorTrace
        ? usage => append({ type: 'eve-model-usage', sessionId: session.id, ...usage, actorTrace })
        : undefined;
      const abortPeer = error => { reader.abort(error); throw error; };
      try {
        const [result, evidence] = await Promise.allSettled([
          delivery.result({ signal: streamSignal }).catch(abortPeer),
          readTurnEvidence(delivery, streamSignal, captureUsage).catch(abortPeer),
        ]);
        if (result.status === 'rejected' || evidence.status === 'rejected') throw reader.signal.reason;
        outcome = result.value;
        observed = evidence.value;
      } finally { reader.abort(); }
      signal?.throwIfAborted();
      let answer = outcome.reply;
      if (outputEnum) answer = outcome.data?.architecture;
      if (outputSchema) answer = outcome.data && typeof outcome.data === 'object' && !Array.isArray(outcome.data)
        ? JSON.stringify(outcome.data) : undefined;
      if (outcome.status !== 'completed' || outcome.interactions.length || typeof answer !== 'string' || !answer.trim()) {
        await append({ type: 'eve-failure', sessionId: outcome.sessionId ?? session.id, status: outcome.status, ...attribution });
        throw new Error('Eve did not complete the actor request');
      }
      const receipt = { sessionId: outcome.sessionId, requestedModel: model, ...observed, ...attribution };
      if (!observed.evidenceComplete || observed.selectedModels.length !== 1 || observed.selectedModels[0] !== model) {
        await append({ type: 'eve-unverified-model', ...receipt });
        throw new Error('Eve model or usage evidence does not match the campaign');
      }
      const unexpected = observed.completedCapabilities.filter(({ kind, name, evidenceId }) => {
        if (kind === 'skill') return !envelope.skillIds.includes(name);
        if (kind === 'tool') return name !== 'read_evidence' || !envelope.evidenceIds.includes(evidenceId);
        return kind !== 'control';
      });
      if (unexpected.length) {
        await append({ type: 'eve-unverified-capability', ...receipt, unexpected });
        throw new Error('Eve completed a capability outside the actor allocation');
      }
      await append({ type: 'eve-completed', ...receipt });
      return { text: answer, requestId: outcome.sessionId, usage: observed.usage,
        ...(outputSchema ? { structuredReply: structuredClone(outcome.data) } : {}) };
    },
  };
}
