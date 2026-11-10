import type { Response } from 'supertest';

/**
 * Asserts a status and, when it is wrong, fails with the endpoint and the body — not just
 * "expected 200, got 500". The body of an error response carries its code and request id, which is
 * usually the whole diagnosis.
 */
export function expectStatus(res: Response, status: number): Response {
  if (res.status !== status) {
    const req = (res as Response & { req?: { method?: string; path?: string } }).req;
    const endpoint = `${req?.method ?? '?'} ${req?.path ?? '?'}`;
    const body = res.text.length > 2000 ? `${res.text.slice(0, 2000)}…` : res.text;
    throw new Error(`${endpoint} → expected ${status}, got ${res.status}\n${body}`);
  }
  return res;
}
