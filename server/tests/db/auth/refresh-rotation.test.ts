import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { pool, query } from '../../../src/db/pool.js';
import { hashToken } from '../../../src/modules/auth/tokens.js';
import { testApp } from '../../helpers/app.js';
import { refreshCookie, registerUser } from '../../helpers/auth.js';
import { count, withFailingWrite } from '../../helpers/db.js';
import { expectStatus } from '../../helpers/http.js';

const app = testApp();
const refresh = (refreshToken: string) =>
  request(app).post('/api/v1/auth/refresh').set('Cookie', refreshCookie(refreshToken));

/* #139: rotation is one transaction, family revocation is indexed, and old tokens are tidied. */
describe('refresh rotation', () => {
  it('changes nothing when issuing the successor fails, so the same token works on retry', async () => {
    const user = await registerUser(app);

    // The successor insert is the second statement of the rotation; make exactly that one fail.
    await withFailingWrite('refresh_tokens', 'INSERT', `NEW.user_id = '${user.id}'`, async () => {
      expectStatus(await refresh(user.refreshToken), 500);
    });

    const { rows } = await query<{ revoked_at: Date | null; replaced_by: string | null }>(
      'SELECT revoked_at, replaced_by FROM refresh_tokens WHERE token_hash = $1',
      [hashToken(user.refreshToken)],
    );
    expect(rows[0]).toEqual({ revoked_at: null, replaced_by: null });
    // Not treated as reuse: the user keeps the session.
    expectStatus(await refresh(user.refreshToken), 200);
  });

  it("removes the user's tokens expired for more than 30 days, and keeps recent ones", async () => {
    const user = await registerUser(app);
    const insertExpired = (daysAgo: number, hash: string) =>
      query(
        `INSERT INTO refresh_tokens (user_id, token_hash, family_id, expires_at, revoked_at)
         VALUES ($1, $2, gen_random_uuid(), now() - $3 * interval '1 day', now() - $3 * interval '1 day')`,
        [user.id, hash, daysAgo],
      );
    await insertExpired(45, 'old-expired-hash');
    await insertExpired(10, 'recent-expired-hash');

    expectStatus(await refresh(user.refreshToken), 200);

    const left = await count('SELECT count(*) FROM refresh_tokens WHERE token_hash = $1', [
      'old-expired-hash',
    ]);
    const recent = await count('SELECT count(*) FROM refresh_tokens WHERE token_hash = $1', [
      'recent-expired-hash',
    ]);
    expect({ left, recent }).toEqual({ left: 0, recent: 1 });
  });

  it('revokes a family through an index on family_id', async () => {
    // One client: SET applies to its own connection, and the pool may hand out another.
    const client = await pool.connect();
    try {
      await client.query('SET enable_seqscan = off');
      const { rows } = await client.query<{ 'QUERY PLAN': string }>(
        `EXPLAIN UPDATE refresh_tokens SET revoked_at = now()
         WHERE family_id = '00000000-0000-4000-8000-000000000000' AND revoked_at IS NULL`,
      );
      const plan = rows.map((r) => r['QUERY PLAN']).join(' | ');
      // An index scan or a bitmap index scan, as long as it is this index.
      expect(plan).toMatch(/Index Scan (using|on) refresh_tokens_family_id_index/);
    } finally {
      await client.query('RESET enable_seqscan');
      client.release();
    }
  });
});
