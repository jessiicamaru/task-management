import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import type * as configModule from '../../../src/config/index.js';
import { testApp } from '../../helpers/app.js';
import { expectError, expectStatus } from '../../helpers/http.js';

type ConfigModule = typeof configModule;

// The real global limiter, with a ceiling a test can reach. The db project otherwise lifts it to
// 100000 so suites never trip it by accident (vitest.config.js).
vi.mock('../../../src/config/index.js', async (importOriginal) => {
  const actual = await importOriginal<ConfigModule>();
  return { ...actual, config: { ...actual.config, rateLimit: { windowMs: 60_000, max: 3 } } };
});

const app = testApp();

describe('global rate limit', () => {
  it('answers past the ceiling with 429 rate_limited in the error envelope, and a Retry-After', async () => {
    for (let i = 0; i < 3; i += 1) {
      expectStatus(await request(app).post('/api/v1/auth/refresh').send({}), 422);
    }

    const limited = expectError(
      await request(app).post('/api/v1/auth/refresh').send({}),
      429,
      'rate_limited',
    );

    expect(limited.headers['retry-after']).toBeDefined();
  });

  it('never limits the health probe', async () => {
    for (let i = 0; i < 10; i += 1) expectStatus(await request(app).get('/healthz'), 200);
  });
});
