import { beforeAll, describe, expect, it } from 'vitest';

import { query } from '../../../src/db/pool.js';
import { testApp } from '../../helpers/app.js';
import { authedRequest, registerUser, type TestUser } from '../../helpers/auth.js';
import { makeProject, makeTask } from '../../helpers/factories.js';
import { expectStatus } from '../../helpers/http.js';

/*
 * Rows written by one statement share a timestamp to the microsecond. A cursor built from a
 * JavaScript Date (milliseconds) points between them: the next page skips them (descending) or
 * returns the same page again forever (ascending). Each list endpoint must page through such a
 * set completely. See src/db/keyset.ts.
 */

const app = testApp();
let alice: TestUser;

beforeAll(async () => {
  alice = await registerUser(app);
});

async function pageThrough(firstUrl: string, key: string): Promise<string[]> {
  const seen: string[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 50; page += 1) {
    const url: string = cursor ? `${firstUrl}&cursor=${cursor}` : firstUrl;
    const body = expectStatus(await authedRequest(app, alice).get(url), 200).body as {
      data: { id: string }[];
      pagination: { nextCursor: string | null };
    } & Record<string, unknown>;
    seen.push(...((body[key] ?? body.data) as { id: string }[]).map((row) => row.id));
    cursor = body.pagination.nextCursor;
    if (!cursor) return seen;
  }
  throw new Error(`${firstUrl}: more than 50 pages — the cursor is not advancing`);
}

describe('pagination over rows sharing a timestamp', () => {
  it('GET /projects returns each project exactly once', async () => {
    const { rows } = await query<{ id: string }>(
      `WITH created AS (
         INSERT INTO projects (name, owner_id)
         SELECT 'Bulk ' || i, $1 FROM generate_series(1, 45) AS i
         RETURNING id
       ), joined AS (
         INSERT INTO project_members (project_id, user_id, role)
         SELECT id, $1, 'owner' FROM created
       )
       SELECT id FROM created`,
      [alice.id],
    );

    const seen = await pageThrough('/api/v1/projects?limit=10', 'data');

    expect(seen).toHaveLength(rows.length);
    expect([...seen].sort()).toEqual(rows.map((r) => r.id).sort());
  });

  it('GET /tasks/:id/comments returns each comment exactly once', async () => {
    const project = await makeProject(app, alice);
    const task = await makeTask(app, alice, project);
    const { rows } = await query<{ id: string }>(
      `INSERT INTO task_comments (task_id, author_id, body)
       SELECT $1, $2, 'Comment ' || i FROM generate_series(1, 45) AS i
       RETURNING id`,
      [task.id, alice.id],
    );

    const seen = await pageThrough(`/api/v1/tasks/${task.id}/comments?limit=10`, 'data');

    expect(seen).toHaveLength(rows.length);
    expect([...seen].sort()).toEqual(rows.map((r) => r.id).sort());
  });

  it('does not put the cursor value into the project itself', async () => {
    const body = expectStatus(await authedRequest(app, alice).get('/api/v1/projects?limit=1'), 200)
      .body as { data: Record<string, unknown>[] };

    expect(Object.keys(body.data[0]!).sort()).toEqual([
      'createdAt',
      'description',
      'id',
      'memberCount',
      'name',
      'ownerId',
      'role',
      'taskCount',
      'updatedAt',
    ]);
  });
});
