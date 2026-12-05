import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { buildOpenApiDocument } from '../../src/openapi/document.js';

/*
 * The README's endpoint table (#49) is written by hand for people, and checked here against the
 * OpenAPI document — itself checked against the router (tests/integration/openapi.test.ts). An
 * endpoint added, removed or made public without the README following fails here.
 */

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

const readme = readFileSync(new URL('../../../README.md', import.meta.url), 'utf8');
const ROW = /^\| (GET|POST|PUT|PATCH|DELETE) \| `([^`]+)` \| (–|bearer|cookie) \|/gm;
const listed = [...readme.matchAll(ROW)].map(
  ([, method, path, auth]) => `${method} ${path} ${auth}`,
);

const document = buildOpenApiDocument();
const actual = Object.entries(document.paths ?? {}).flatMap(([path, item]) =>
  METHODS.filter((method) => item?.[method]).map((method) => {
    const operation = item?.[method] as { security?: Record<string, unknown>[] };
    // An operation without its own `security` inherits the document's (bearer).
    const security = operation.security ?? document.security ?? [];
    const schemes = security.flatMap((requirement) => Object.keys(requirement));
    const auth = schemes.includes('refreshCookie') ? 'cookie' : schemes.length > 0 ? 'bearer' : '–';
    return `${method.toUpperCase()} ${path} ${auth}`;
  }),
);

describe('the README endpoint table', () => {
  it('lists every endpoint of the API, with its auth, and nothing else', () => {
    expect(listed.length).toBeGreaterThan(20);
    expect([...listed].sort()).toEqual([...actual].sort());
  });
});
