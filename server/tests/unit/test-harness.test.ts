import type { Response } from 'supertest';
import { describe, expect, it } from 'vitest';

import { assertSafeTestDatabase, withSearchPath } from '../db/guard.js';
import { expectStatus } from '../helpers/http.js';

describe('test database guard', () => {
  it.each(['localhost', '127.0.0.1', 'db'])('allows %s', (host) => {
    expect(() => assertSafeTestDatabase(`postgres://u:p@${host}:5432/t`, false)).not.toThrow();
  });

  it('refuses a remote host before anything connects', () => {
    expect(() =>
      assertSafeTestDatabase('postgres://u:p@dpg-abc.oregon-postgres.render.com/prod', false),
    ).toThrow(/Refusing to run the database suite against "dpg-abc.oregon-postgres.render.com"/);
  });

  it('allows a remote host only with the explicit override', () => {
    expect(() => assertSafeTestDatabase('postgres://u:p@ci-db.internal/t', true)).not.toThrow();
  });

  it('pins every connection to the file’s schema', () => {
    const url = new URL(withSearchPath('postgres://u:p@localhost:5433/t', 'test_abc'));
    expect(url.searchParams.get('options')).toBe('-c search_path=test_abc,public');
  });
});

describe('expectStatus', () => {
  it('names the endpoint and shows the body when the status is wrong', () => {
    const res = {
      status: 500,
      text: '{"error":{"code":"internal_error","requestId":"req-1"}}',
      req: { method: 'POST', path: '/api/v1/projects' },
    } as unknown as Response;

    expect(() => expectStatus(res, 201)).toThrow(
      'POST /api/v1/projects → expected 201, got 500\n{"error":{"code":"internal_error","requestId":"req-1"}}',
    );
  });
});
