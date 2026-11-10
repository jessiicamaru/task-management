import type { Response } from 'supertest';

/**
 * Asserts a status and, when it is wrong, fails with the endpoint and the body — not just
 * "expected 200, got 500". The body of an error response carries its code and request id, which is
 * usually the whole diagnosis.
 *
 * Every 4xx/5xx it sees must also carry the error envelope (#7) — see `assertErrorEnvelope`. Because
 * every integration test goes through here, a handler answering with a bare string or a
 * hand-rolled body fails somewhere, without each test having to remember to check.
 */
export function expectStatus(res: Response, status: number): Response {
  if (res.status !== status) {
    throw new Error(`${endpointOf(res)} → expected ${status}, got ${res.status}\n${bodyOf(res)}`);
  }
  if (status >= 400) assertErrorEnvelope(res);
  return res;
}

/** Asserts an error status, the envelope, and the machine-readable `code`. */
export function expectError(res: Response, status: number, code: string): Response {
  expectStatus(res, status);
  const actual = (res.body as { error: { code: string } }).error.code;
  if (actual !== code) {
    throw new Error(
      `${endpointOf(res)} → expected code "${code}", got "${actual}"\n${bodyOf(res)}`,
    );
  }
  return res;
}

/**
 * `{ error: { code, message, details, requestId } }` — exactly those keys, nothing else at the top
 * level, so a stack trace or a database detail added to an error body is caught too.
 */
export function assertErrorEnvelope(res: Response): void {
  const fail = (why: string) => {
    throw new Error(
      `${endpointOf(res)} → ${res.status} without the error envelope: ${why}\n${bodyOf(res)}`,
    );
  };
  if (!res.headers['content-type']?.includes('application/json')) fail('not JSON');
  const body = res.body as Record<string, unknown> | null;
  if (!body || typeof body !== 'object') fail('no body');
  if (Object.keys(body!).join() !== 'error') fail('top-level keys other than "error"');
  const error = body!.error as Record<string, unknown> | null;
  if (!error || typeof error !== 'object') fail('"error" is not an object');
  const keys = Object.keys(error!).sort().join();
  if (keys !== 'code,details,message,requestId') fail(`error keys are [${keys}]`);
  if (typeof error!.code !== 'string' || !/^[a-z][a-z0-9_]*$/.test(error!.code)) {
    fail('code is not snake_case');
  }
  if (typeof error!.message !== 'string' || error!.message === '') fail('empty message');
  if (!Array.isArray(error!.details)) fail('details is not an array');
  if (typeof error!.requestId !== 'string' || error!.requestId === '') fail('no requestId');
  if (res.headers['x-request-id'] !== error!.requestId) fail('requestId differs from X-Request-Id');
}

function endpointOf(res: Response): string {
  const req = (res as Response & { req?: { method?: string; path?: string } }).req;
  return `${req?.method ?? '?'} ${req?.path ?? '?'}`;
}

function bodyOf(res: Response): string {
  return res.text.length > 2000 ? `${res.text.slice(0, 2000)}…` : res.text;
}
