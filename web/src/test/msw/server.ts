import { setupServer } from 'msw/node';
import { afterAll, afterEach, beforeAll } from 'vitest';

import { cookieJar } from './handlers';

/*
 * MSW intercepts at the network layer, so the real API client runs — headers, the refresh
 * interceptor, error parsing — instead of a stubbed `fetch`. Opt in per test file with
 * `setupMswServer()`; files still using src/test/api-mock.ts are unaffected.
 *
 * An unhandled request fails the test: a call nobody expected is a finding, not noise.
 */
export const server = setupServer();

export function setupMswServer() {
  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  afterEach(() => {
    server.resetHandlers();
    localStorage.clear();
    cookieJar.refresh = null;
  });
  afterAll(() => server.close());
  return server;
}
