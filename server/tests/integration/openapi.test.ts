import { readFileSync } from 'node:fs';

import { Router } from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createApp } from '../../src/app.js';
import { createLogger } from '../../src/config/logger.js';
import { buildOpenApiDocument } from '../../src/openapi/document.js';
import { createApiRouter } from '../../src/routes/index.js';

type Document = ReturnType<typeof buildOpenApiDocument>;
type Operation = {
  security?: unknown[];
  responses: Record<string, { content?: Record<string, { schema: { $ref?: string } }> }>;
};

const document = buildOpenApiDocument();
const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

function operations(doc: Document): [path: string, method: string, op: Operation][] {
  return Object.entries(doc.paths ?? {}).flatMap(([path, item]) =>
    METHODS.filter((m) => item?.[m]).map(
      (m) => [path, m, item?.[m] as unknown as Operation] as [string, string, Operation],
    ),
  );
}

/**
 * Express 5 keeps no mount path on its router layers, so the route table is rebuilt by recording
 * every `get/post/…` and every `use(path, subRouter)` made while the API router is built.
 */
function recordApiRoutes(): string[] {
  // The methods live a couple of levels up router@2's prototype chain; find the owner.
  let owner: object | null = Object.getPrototypeOf(Router()) as object | null;
  while (owner && !Object.prototype.hasOwnProperty.call(owner, 'get')) {
    owner = Object.getPrototypeOf(owner) as object | null;
  }
  const proto = owner as Record<string, (...args: unknown[]) => unknown>;
  const routes: { router: unknown; method: string; path: string }[] = [];
  const mounts: { parent: unknown; path: string; child: unknown }[] = [];

  for (const method of METHODS) {
    const original = proto[method]!;
    vi.spyOn(proto, method).mockImplementation(function (this: unknown, ...args: unknown[]) {
      if (typeof args[0] === 'string') routes.push({ router: this, method, path: args[0] });
      return original.apply(this, args);
    });
  }
  const originalUse = proto.use!;
  vi.spyOn(proto, 'use').mockImplementation(function (this: unknown, ...args: unknown[]) {
    if (typeof args[0] === 'string' && typeof args[1] === 'function' && 'stack' in args[1]) {
      mounts.push({ parent: this, path: args[0], child: args[1] });
    }
    return originalUse.apply(this, args);
  });

  const api = createApiRouter({ docsEnabled: false });

  const prefix = (router: unknown): string | undefined => {
    if (router === api) return '/api/v1';
    const mount = mounts.find((m) => m.child === router);
    const parent = mount && prefix(mount.parent);
    return parent === undefined ? undefined : parent + mount!.path;
  };

  return routes
    .map(({ router, method, path }) => {
      const base = prefix(router);
      if (base === undefined) return undefined;
      const full = (base + (path === '/' ? '' : path)).replace(/:(\w+)/g, '{$1}');
      return `${method.toUpperCase()} ${full}`;
    })
    .filter((route): route is string => route !== undefined)
    .sort();
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the OpenAPI document', () => {
  it('matches the committed server/openapi.json — run `npm run openapi:generate` after a schema change', () => {
    const committed = JSON.parse(
      readFileSync(new URL('../../openapi.json', import.meta.url), 'utf8'),
    ) as unknown;

    expect(committed).toEqual(JSON.parse(JSON.stringify(document)));
  });

  it('documents every API route, and documents nothing that is not a route', () => {
    const routes = recordApiRoutes();
    const documented = operations(document)
      .filter(([path]) => path.startsWith('/api/v1/'))
      .map(([path, method]) => `${method.toUpperCase()} ${path}`)
      .sort();

    expect(routes.length).toBeGreaterThan(20);
    expect(documented).toEqual(routes);
  });

  it('documents the health probes', () => {
    expect(document.paths?.['/healthz']?.get).toBeDefined();
    expect(document.paths?.['/readyz']?.get).toBeDefined();
  });

  it('references the shared Error schema from every error response', () => {
    for (const [path, method, op] of operations(document)) {
      for (const [status, response] of Object.entries(op.responses)) {
        if (Number(status) < 400 || (path === '/readyz' && status === '503')) continue;
        expect(
          response.content?.['application/json']?.schema.$ref,
          `${method.toUpperCase()} ${path} ${status}`,
        ).toBe('#/components/schemas/Error');
      }
    }
  });

  it('marks exactly the public endpoints as needing no token', () => {
    const publicOps = operations(document)
      .filter(([, , op]) => Array.isArray(op.security) && op.security.length === 0)
      .map(([path, method]) => `${method.toUpperCase()} ${path}`)
      .sort();

    expect(document.security).toEqual([{ bearerAuth: [] }]);
    expect(publicOps).toEqual([
      'GET /healthz',
      'GET /readyz',
      'POST /api/v1/auth/login',
      'POST /api/v1/auth/register',
    ]);
  });

  it('authenticates refresh and logout by the refresh-token cookie, not a bearer token (#152)', () => {
    const cookieOps = operations(document)
      .filter(([, , op]) => JSON.stringify(op.security ?? []).includes('"refreshCookie"'))
      .map(([path, method]) => `${method.toUpperCase()} ${path}`)
      .sort();

    expect(cookieOps).toEqual(['POST /api/v1/auth/logout', 'POST /api/v1/auth/refresh']);
  });

  it('documents 401 and 429 on every authenticated API operation', () => {
    for (const [path, method, op] of operations(document)) {
      if (!path.startsWith('/api/v1/') || op.security) continue;
      expect(Object.keys(op.responses), `${method.toUpperCase()} ${path}`).toEqual(
        expect.arrayContaining(['401', '429']),
      );
    }
  });
});

describe('serving the reference', () => {
  const logger = createLogger({ level: 'silent' });

  it('serves the document at /api/v1/openapi.json', async () => {
    const res = await request(createApp({ logger })).get('/api/v1/openapi.json');

    expect(res.status).toBe(200);
    expect(res.body).toEqual(JSON.parse(JSON.stringify(document)));
  });

  it('serves Swagger UI at /api/v1/docs under the app CSP, with no inline script', async () => {
    const app = createApp({ logger });
    const res = await request(app).get('/api/v1/docs/');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.headers['content-security-policy']).toContain("script-src 'self'");
    // script-src 'self' blocks inline scripts: every <script> must load from a file.
    expect(res.text).not.toMatch(/<script>(?!\s*<\/script>)/);
    const init = await request(app).get('/api/v1/docs/swagger-ui-init.js');
    expect(init.status).toBe(200);
  });

  it('serves neither when the docs are disabled', async () => {
    const app = createApp({ logger, apiRouter: createApiRouter({ docsEnabled: false }) });

    expect((await request(app).get('/api/v1/openapi.json')).status).toBe(404);
    expect((await request(app).get('/api/v1/docs/')).status).toBe(404);
  });
});
