import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';

import { query } from '../../../src/db/pool.js';
import { hashToken } from '../../../src/modules/auth/tokens.js';
import { testApp } from '../../helpers/app.js';
import { refreshCookie, registerUser } from '../../helpers/auth.js';

/*
 * The limiters are replaced with pass-throughs here: twenty concurrent refreshes from one IP are
 * far over the refresh limiter's budget, and limiting is tested on its own (rate-limit.test.ts).
 */
vi.mock('../../../src/middlewares/rate-limit.js', () => {
  const pass = (_req: unknown, _res: unknown, next: () => void) => next();
  return {
    globalLimiter: pass,
    loginAccountLimiter: pass,
    loginAddressLimiter: pass,
    registerLimiter: pass,
    refreshLimiter: pass,
  };
});
const app = testApp();
const refresh = (refreshToken: string) =>
  request(app).post('/api/v1/auth/refresh').set('Cookie', refreshCookie(refreshToken));

describe('POST /auth/refresh under concurrency', () => {
  /*
   * Concurrent refresh (#21): there is no grace window. Of two simultaneous refreshes with the same
   * token, exactly one may rotate; the other must be refused, never both succeed — two live
   * successors from one token would defeat reuse detection.
   */
  it('lets exactly one of two simultaneous refreshes with the same token succeed', async () => {
    // One pair can win the race by luck; ten pairs at once make a missing guard show every run.
    const users = await Promise.all(Array.from({ length: 10 }, () => registerUser(app)));

    const pairs = await Promise.all(
      users.map((user) => Promise.all([refresh(user.refreshToken), refresh(user.refreshToken)])),
    );

    for (const pair of pairs) {
      expect(pair.map((r) => r.status).sort()).toEqual([200, 401]);
    }
    const { rows } = await query<{ successors: number }>(
      `SELECT count(*)::int AS successors
       FROM refresh_tokens newer
       JOIN refresh_tokens older ON older.family_id = newer.family_id AND older.id <> newer.id
       WHERE older.token_hash = ANY($1) AND newer.revoked_at IS NULL`,
      [users.map((u) => hashToken(u.refreshToken))],
    );
    // A loser revokes its family, so no pair leaves more than its single winner alive; usually none.
    expect(rows[0]?.successors).toBeLessThanOrEqual(users.length);
  });
});
