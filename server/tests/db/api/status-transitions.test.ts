import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { logger } from '../../../src/config/logger.js';
import { query } from '../../../src/db/pool.js';
import { testApp } from '../../helpers/app.js';
import { authedRequest, registerUser, type TestUser } from '../../helpers/auth.js';
import { makeProject, makeTask, type TestProject } from '../../helpers/factories.js';
import { expectError, expectStatus } from '../../helpers/http.js';

const app = testApp();
let alice: TestUser;
let project: TestProject;

beforeAll(async () => {
  alice = await registerUser(app);
  project = await makeProject(app, alice);
});

afterEach(() => {
  vi.restoreAllMocks();
});

type Status = 'todo' | 'in_progress' | 'done' | 'archived';
const STATUSES: Status[] = ['todo', 'in_progress', 'done', 'archived'];

// The transition table (#30), written out here independently of the service's copy.
const ALLOWED: Record<Status, Status[]> = {
  todo: ['in_progress', 'done', 'archived'],
  in_progress: ['todo', 'done', 'archived'],
  done: ['in_progress', 'archived'],
  archived: ['todo'],
};

/** A task already in `status` (set directly: reaching it through the API is not the point). */
async function taskIn(status: Status) {
  const task = await makeTask(app, alice, project);
  await query(
    `UPDATE tasks SET status = $2::task_status, completed_at = CASE WHEN $2::task_status = 'done' THEN now() END WHERE id = $1`,
    [task.id, status],
  );
  return task;
}

const move = (taskId: string, status: Status, via: 'status' | 'patch' = 'status') =>
  via === 'status'
    ? authedRequest(app, alice).patch(`/api/v1/tasks/${taskId}/status`).send({ status })
    : authedRequest(app, alice).patch(`/api/v1/tasks/${taskId}`).send({ status });

describe('status transitions', () => {
  const cells = STATUSES.flatMap((from) =>
    STATUSES.filter((to) => to !== from).map((to) => ({
      from,
      to,
      expected: ALLOWED[from].includes(to) ? 200 : 422,
    })),
  );

  describe.each(['status', 'patch'] as const)('via %s', (via) => {
    it.each(cells)('$from → $to: $expected', async ({ from, to, expected }) => {
      const task = await taskIn(from);

      const res = await move(task.id, to, via);

      if (expected === 200) {
        expect(expectStatus(res, 200).body.task.status).toBe(to);
      } else {
        expectError(res, 422, 'invalid_status_transition');
        const after = expectStatus(
          await authedRequest(app, alice).get(`/api/v1/tasks/${task.id}`),
          200,
        );
        expect(after.body.task.status).toBe(from);
      }
    });
  });

  it('sets completedAt on done and clears it on leaving done', async () => {
    const task = await taskIn('todo');

    const done = expectStatus(await move(task.id, 'done'), 200).body.task;
    expect(done.completedAt).not.toBeNull();
    const reopened = expectStatus(await move(task.id, 'in_progress'), 200).body.task;
    expect(reopened.completedAt).toBeNull();
  });

  // #30: completed_at is "cleared on leaving" done — archiving a finished task leaves done too.
  it('clears completedAt when a done task is archived', async () => {
    const task = await taskIn('todo');
    expectStatus(await move(task.id, 'done'), 200);

    const archived = expectStatus(await move(task.id, 'archived'), 200).body.task;

    expect(archived.completedAt).toBeNull();
  });

  it('leaves completedAt alone on a transition that does not touch done', async () => {
    const task = await taskIn('todo');

    const moved = expectStatus(await move(task.id, 'in_progress'), 200).body.task;

    expect(moved.completedAt).toBeNull();
  });

  it('treats a move to the current status as a no-op: nothing moves, not even updatedAt', async () => {
    const task = await taskIn('todo');
    const done = expectStatus(await move(task.id, 'done'), 200).body.task;

    const again = expectStatus(await move(task.id, 'done'), 200).body.task;

    expect(again.completedAt).toBe(done.completedAt);
    expect(again.updatedAt).toBe(done.updatedAt);
  });

  /*
   * Concurrency. Each of 20 tasks receives the same transition twice at once. Exactly one request
   * may perform it — the other either loses the race (409 conflict) or arrives after it and is the
   * no-op above. "Performed" is counted from the transition log line, which is written once per
   * real transition. Marked [concurrency] so a flake is easy to spot in CI output.
   */
  it('[concurrency] two simultaneous transitions of one task: exactly one performs it', async () => {
    const info = vi.spyOn(logger, 'info');
    const tasks = await Promise.all(Array.from({ length: 20 }, () => taskIn('todo')));

    const results = await Promise.all(
      tasks.map((task) => Promise.all([move(task.id, 'done'), move(task.id, 'done')])),
    );

    for (const [i, pair] of results.entries()) {
      const statuses = pair.map((res) => res.status).sort();
      expect([
        [200, 200],
        [200, 409],
      ]).toContainEqual(statuses);
      for (const res of pair) if (res.status === 409) expectError(res, 409, 'conflict');

      const transitions = info.mock.calls.filter(
        ([fields, message]) =>
          message === 'Task status transitioned' &&
          (fields as { taskId?: string }).taskId === tasks[i]!.id,
      );
      expect(transitions).toHaveLength(1);
    }
  });
});
