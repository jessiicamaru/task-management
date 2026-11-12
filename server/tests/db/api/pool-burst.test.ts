import { describe, expect, it, vi } from 'vitest';

import type * as configModule from '../../../src/config/index.js';
import { pool } from '../../../src/db/pool.js';
import { testApp } from '../../helpers/app.js';
import { authedRequest, registerUser } from '../../helpers/auth.js';
import { makeProject } from '../../helpers/factories.js';
import { expectStatus } from '../../helpers/http.js';

type ConfigModule = typeof configModule;

/*
 * Pool sizing (#47). Render's free PostgreSQL allows about 22 connections in total, shared by
 * every instance, the migrations and any psql session, so production runs with DB_POOL_MAX=5.
 * A burst larger than the pool must queue for a connection and succeed — not open more
 * connections, and not fail with a timeout or `too many connections`.
 */
// vi.hoisted: the mock factory below is hoisted above ordinary declarations.
const { POOL_MAX } = vi.hoisted(() => ({ POOL_MAX: 5 }));

vi.mock('../../../src/config/index.js', async (importOriginal) => {
  const actual = await importOriginal<ConfigModule>();
  return {
    ...actual,
    config: { ...actual.config, db: { ...actual.config.db, poolMax: POOL_MAX } },
  };
});

const app = testApp();

describe(`a burst of 50 requests against a pool of ${POOL_MAX}`, () => {
  it('queues for connections and answers every request, never opening more than the pool', async () => {
    const user = await registerUser(app);
    const project = await makeProject(app, user);

    let peak = 0;
    const sampler = setInterval(() => {
      peak = Math.max(peak, pool.totalCount);
    }, 2);
    try {
      const responses = await Promise.all(
        Array.from({ length: 50 }, (_, i) =>
          i % 2 === 0
            ? authedRequest(app, user).get(`/api/v1/projects/${project.id}/tasks`)
            : authedRequest(app, user).get('/api/v1/projects'),
        ),
      );
      for (const res of responses) expectStatus(res, 200);
    } finally {
      clearInterval(sampler);
    }

    expect(peak).toBeGreaterThan(1); // the burst really ran concurrently
    expect(peak).toBeLessThanOrEqual(POOL_MAX);
    expect(pool.totalCount).toBeLessThanOrEqual(POOL_MAX);
  });
});
