import tasks from '../fixtures/tasks.json' with { type: 'json' };
import finalReplies from '../fixtures/final-replies-v1.json' with { type: 'json' };
import replication from '../fixtures/tasks-replication-v2.json' with { type: 'json' };

export const taskCohorts = { 'starter-v1': { tasks, finalReplies }, 'replication-v2': replication };

export function findResearchTask(id) {
  return tasks.find(task => task.id === id) ?? replication.tasks.find(task => task.id === id);
}
