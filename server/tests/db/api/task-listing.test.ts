import { beforeAll, describe, expect, it } from 'vitest';

import { query } from '../../../src/db/pool.js';
import { testApp } from '../../helpers/app.js';
import { authedRequest, registerUser, type TestUser } from '../../helpers/auth.js';
import { addMember, makeProject, makeTask, type TestProject } from '../../helpers/factories.js';
import { expectError, expectStatus } from '../../helpers/http.js';

const app = testApp();
let alice: TestUser;
let bob: TestUser;

beforeAll(async () => {
  [alice, bob] = await Promise.all([registerUser(app), registerUser(app)]);
});

interface Listed {
  id: string;
  title: string;
  status: string;
  priority: string;
  dueDate: string | null;
  assignee: { id: string } | null;
}

const list = async (project: TestProject, qs: string) =>
  expectStatus(
    await authedRequest(app, alice).get(`/api/v1/projects/${project.id}/tasks?${qs}`),
    200,
  ).body as {
    data: Listed[];
    pagination: { nextCursor: string | null; hasMore: boolean; total?: number };
  };

const titles = async (project: TestProject, qs: string) =>
  (await list(project, `${qs}&limit=100`)).data.map((t) => t.title).sort();

describe('task list filters', () => {
  let project: TestProject;

  beforeAll(async () => {
    project = await makeProject(app, alice);
    await addMember(app, alice, project, bob, 'member');
    const make = (title: string, fields: Record<string, unknown>) =>
      makeTask(app, alice, project, { title, ...fields });
    const a = await make('alpha report', {
      priority: 'high',
      assigneeId: alice.id,
      dueDate: '2030-01-10T00:00:00Z',
    });
    await make('beta 100% done', {
      priority: 'low',
      assigneeId: bob.id,
      dueDate: '2030-02-10T00:00:00Z',
    });
    await make('gamma_underscore', { priority: 'high', description: 'mentions the REPORT' });
    const d = await make('delta', {
      priority: 'urgent',
      assigneeId: bob.id,
      dueDate: '2030-03-10T00:00:00Z',
    });
    for (const [task, status] of [
      [a, 'in_progress'],
      [d, 'done'],
    ] as const) {
      expectStatus(
        await authedRequest(app, alice).patch(`/api/v1/tasks/${task.id}/status`).send({ status }),
        200,
      );
    }
  });

  it.each([
    ['status=todo', ['beta 100% done', 'gamma_underscore']],
    ['status=in_progress&status=done', ['alpha report', 'delta']],
    ['priority=high', ['alpha report', 'gamma_underscore']],
    ['priority=low&priority=urgent', ['beta 100% done', 'delta']],
    ['assigneeId=me', ['alpha report']],
    ['assigneeId=unassigned', ['gamma_underscore']],
    ['dueBefore=2030-02-10T00:00:00Z', ['alpha report', 'beta 100% done']],
    ['dueAfter=2030-02-10T00:00:00Z', ['beta 100% done', 'delta']],
    // Title or description, case-insensitive.
    ['q=report', ['alpha report', 'gamma_underscore']],
    // LIKE wildcards are matched literally, not as patterns.
    ['q=0%25', ['beta 100% done']],
    ['q=a_u', ['gamma_underscore']],
    ['q=%25%25', []],
    // Combined: every filter applies.
    ['status=todo&priority=low', ['beta 100% done']],
    ['priority=high&q=report&status=in_progress', ['alpha report']],
    ['assigneeId=unassigned&status=done', []],
  ])('%s', async (qs, expected) => {
    expect(await titles(project, qs)).toEqual([...expected].sort());
  });

  it('filters by a specific assignee id', async () => {
    expect(await titles(project, `assigneeId=${bob.id}`)).toEqual(['beta 100% done', 'delta']);
  });

  it('counts the filtered set when includeTotal=true, and only then', async () => {
    expect((await list(project, 'status=todo&includeTotal=true')).pagination.total).toBe(2);
    expect((await list(project, 'status=todo&includeTotal=false')).pagination).not.toHaveProperty(
      'total',
    );
  });

  it.each([
    'sort=title',
    'sort=created_at',
    'sort=createdAt;DROP TABLE tasks',
    'sort=t.id',
    'sort=(SELECT 1)',
    'status=closed',
    'priority=critical',
    'assigneeId=someone',
    'limit=0',
    'limit=101',
    'q=a',
    'dueBefore=yesterday',
  ])('refuses %s with 422', async (qs) => {
    expectError(
      await authedRequest(app, alice).get(`/api/v1/projects/${project.id}/tasks?${qs}`),
      422,
      'validation_failed',
    );
  });

  it.each([
    ['dueDate', (t: Listed[]) => t.map((x) => x.dueDate)],
    ['-priority', (t: Listed[]) => t.map((x) => x.priority)],
  ])('sorts by %s', async (sort, key) => {
    const { data } = await list(project, `sort=${sort}&limit=100`);
    if (sort === 'dueDate') {
      // Ascending, nulls last.
      expect(key(data)).toEqual(
        [
          '2030-01-10T00:00:00.000Z',
          '2030-02-10T00:00:00.000Z',
          '2030-03-10T00:00:00.000Z',
          null,
        ].map((v) => v && expect.stringMatching(/^2030/)),
      );
      const dates = key(data)
        .filter(Boolean)
        .map((v) => new Date(v!).getTime());
      expect(dates).toEqual([...dates].sort((x, y) => x - y));
      expect(key(data).at(-1)).toBeNull();
    } else {
      expect(key(data)).toEqual(['urgent', 'high', 'high', 'low']);
    }
  });
});

/*
 * Pagination completeness. 500 tasks are inserted by one statement, the way a bulk import or a
 * burst of concurrent creates lands them: many share a millisecond, and a quarter have no due date.
 * Every sort must hand back each one exactly once.
 */
describe('task list pagination', () => {
  let project: TestProject;
  let seeded: string[];

  beforeAll(async () => {
    project = await makeProject(app, alice);
    const { rows } = await query<{ id: string }>(
      `INSERT INTO tasks (project_id, title, priority, status, due_date, created_by, created_at)
       SELECT $1, 'Seeded ' || i,
              (ARRAY['low','medium','high','urgent'])[1 + i % 4]::task_priority,
              (ARRAY['todo','in_progress','done','archived'])[1 + (i / 4) % 4]::task_status,
              CASE WHEN i % 4 = 0 THEN NULL ELSE timestamptz '2030-01-01' + (i % 37) * interval '1 day' END,
              $2, clock_timestamp()
       FROM generate_series(1, 500) AS i
       RETURNING id`,
      [project.id, alice.id],
    );
    seeded = rows.map((r) => r.id).sort();
  });

  async function pageThrough(
    sort: string,
    limit: number,
    onPage?: (page: number) => Promise<void>,
  ) {
    const seen: string[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 100; page += 1) {
      const qs: string = `sort=${sort}&limit=${limit}${cursor ? `&cursor=${cursor}` : ''}`;
      const body = await list(project, qs);
      seen.push(...body.data.map((t) => t.id));
      cursor = body.pagination.nextCursor;
      expect(body.pagination.hasMore).toBe(cursor !== null);
      if (!cursor) return seen;
      await onPage?.(page);
    }
    throw new Error('more than 100 pages: the cursor is not advancing');
  }

  it.each([
    '-createdAt',
    'createdAt',
    'dueDate',
    '-dueDate',
    'priority',
    '-priority',
    'status',
    '-status',
  ])('sort=%s returns each of 500 tasks exactly once', async (sort) => {
    const seen = await pageThrough(sort, 37);

    expect(seen).toHaveLength(seeded.length);
    expect([...seen].sort()).toEqual(seeded);
  });

  it('neither skips nor repeats when tasks are created while paging', async () => {
    const extra: string[] = [];
    const seen = await pageThrough('-createdAt', 50, async () => {
      extra.push((await makeTask(app, alice, project, { title: 'Created mid-paging' })).id);
    });

    // Newest-first: tasks created after paging began sort before the cursor and are not revisited.
    expect(new Set(seen).size).toBe(seen.length);
    expect(seen.filter((id) => !extra.includes(id)).sort()).toEqual(seeded);

    await query('DELETE FROM tasks WHERE id = ANY($1)', [extra]);
  });
});
