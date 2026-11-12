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

/*
 * Behind Render's proxy (#47). The test client plays the proxy: it connects from 127.0.0.1 and
 * sends X-Forwarded-For the way a proxy does, by appending the address it saw. `trust proxy` is 1
 * (one hop), so the limiter keys on that last entry — the real caller — and not on the proxy
 * (which would put every user in one bucket) nor on anything the caller wrote into the header
 * themselves (which would let anyone escape the limit by inventing an address).
 */
describe('client addresses behind one proxy hop', () => {
  const from = (forwardedFor: string) =>
    request(app).post('/api/v1/auth/refresh').set('X-Forwarded-For', forwardedFor).send({});

  it('gives each client its own bucket', async () => {
    for (let i = 0; i < 3; i += 1) expectStatus(await from('198.51.100.1'), 422);
    expectError(await from('198.51.100.1'), 429, 'rate_limited');

    // Another caller, through the same proxy, is unaffected.
    expectStatus(await from('198.51.100.2'), 422);
  });

  it('does not let a caller escape the limit by forging X-Forwarded-For', async () => {
    for (let i = 0; i < 3; i += 1) expectStatus(await from('198.51.100.3'), 422);

    // The caller prepends invented addresses; the proxy still appends the real one last.
    for (const forged of ['203.0.113.9, 198.51.100.3', '10.0.0.1, 203.0.113.9, 198.51.100.3']) {
      expectError(await from(forged), 429, 'rate_limited');
    }
  });
});
