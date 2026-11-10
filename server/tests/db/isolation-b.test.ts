import { describe, expect, it } from 'vitest';

import { query } from '../../src/db/pool.js';
import { testApp } from '../helpers/app.js';
import { registerUser } from '../helpers/auth.js';

// isolation-b and isolation-a run in parallel and register the same email. With a shared schema
// one of them would get 409 email_already_registered; with a schema per file both succeed.
const SHARED_EMAIL = 'same-address@example.test';

describe('database harness: isolation (b)', () => {
  it('registers an email that the parallel file registers too', async () => {
    const user = await registerUser(testApp(), { email: SHARED_EMAIL });

    expect(user.email).toBe(SHARED_EMAIL);
    const { rows } = await query<{ count: number }>('SELECT count(*)::int AS count FROM users');
    expect(rows[0]?.count).toBe(1);
  });
});
