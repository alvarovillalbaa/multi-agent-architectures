import { readFileSync } from 'node:fs';
import { DurableWorkflow } from '../src/durable-coordination.mjs';

const [action, file] = process.argv.slice(2);
const actions = ['create', 'view', 'apply', 'expire', 'claim', 'deliver', 'acknowledge', 'effects'];
if (!file || !actions.includes(action)) throw new Error('Usage: node bin/durable-coordination.mjs <create|view|apply|expire|claim|deliver|acknowledge|effects> <db>; pass command JSON via stdin');
const input = JSON.parse(readFileSync(0, 'utf8'));
// Test time is injected only by the process harness. The regular entry point uses the service clock.
const fixture = process.env.WORKFLOW_LOCAL_FIXTURE_TIME;
const workflow = new DurableWorkflow(file, fixture === undefined ? undefined : { clock: () => Number(fixture) });
try {
  const operations = {
    create: () => workflow.create(input), view: () => workflow.snapshot(input.workflow), apply: () => workflow.apply(input),
    expire: () => workflow.expire(input.workflow), claim: () => workflow.claimEffect(input.workflow, input.owner, input.ttl),
    deliver: () => workflow.deliverEffect(input), acknowledge: () => { workflow.acknowledgeEffect(input); return { acknowledged: true }; },
    effects: () => workflow.effects(input.workflow),
  };
  const result = operations[action]();
  if (fixture !== undefined && action === 'deliver' && process.env.WORKFLOW_LOCAL_FIXTURE_CRASH === 'after-delivery') process.exit(53);
  process.stdout.write(JSON.stringify(result) + '\n');
} catch (error) {
  process.stderr.write(error.message + '\n');
  process.exitCode = 1;
} finally { workflow.close(); }
