import { vi } from 'vitest';

export interface ApiCall {
  method: string;
  url: URL;
  body: unknown;
}

export interface Route {
  method?: string;
  /** Matched against the path after /api/v1, e.g. /projects/p1/tasks. */
  path: RegExp;
  reply: (
    call: ApiCall,
  ) => { status?: number; body?: unknown } | Promise<{ status?: number; body?: unknown }>;
}

/**
 * Routes `fetch` to in-test handlers and records every call, so a test can assert what was sent
 * (e.g. that a forbidden drop sent nothing). Unmatched requests answer 404 in the API's error shape.
 */
export function mockApi(routes: Route[]) {
  const calls: ApiCall[] = [];
  const spy = vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    );
    const method = (init?.method ?? 'GET').toUpperCase();
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    const call = { method, url, body };
    calls.push(call);
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const route = routes.find((r) => (r.method ?? 'GET') === method && r.path.test(path));
    const reply = route
      ? await route.reply(call)
      : {
          status: 404,
          body: { error: { code: 'not_found', message: 'No mock', requestId: 'req-mock' } },
        };
    const status = reply.status ?? 200;
    return new Response(status === 204 ? null : JSON.stringify(reply.body ?? {}), {
      status,
      headers: { 'Content-Type': 'application/json', 'x-request-id': 'req-mock' },
    });
  });
  return {
    calls,
    spy,
    /** Calls matching a method and a path pattern. */
    find: (method: string, path: RegExp) =>
      calls.filter((c) => c.method === method && path.test(c.url.pathname)),
  };
}
