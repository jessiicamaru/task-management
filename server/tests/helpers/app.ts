import type { Express } from 'express';

import { createApp } from '../../src/app.js';
import { createLogger } from '../../src/config/logger.js';

/**
 * The real app, for Supertest, without listening on a port: two suites binding the same port in
 * parallel is a flaky failure that looks like a real one. Pass a log level to see the app's logs.
 */
export function testApp({ logLevel = 'silent' }: { logLevel?: string } = {}): Express {
  return createApp({ logger: createLogger({ level: logLevel }) });
}
