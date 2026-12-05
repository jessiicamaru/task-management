import type { RouteConfig } from '@asteasolutions/zod-to-openapi';
import type { z } from 'zod';

/*
 * The building blocks of the OpenAPI document (document.ts): the shape of one operation, the shared
 * error descriptions, and the helpers that name schemas and derive operation ids.
 */

export type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 422 | 429;

export const ERROR_DESCRIPTIONS: Record<ErrorStatus, string> = {
  400: 'Malformed request body (invalid JSON, unsupported encoding)',
  401: 'Missing, expired or invalid access token',
  403: 'Authenticated, but the caller’s project role does not allow this',
  404: 'Not found — also returned to non-members, so a project’s existence is not disclosed',
  409: 'Conflicts with the current state',
  422: 'Request validation failed; `details` names each field',
  429: 'Rate limit exceeded; retry after the window in `RateLimit-Reset`',
};

export interface Operation {
  method: RouteConfig['method'];
  path: string;
  tag: string;
  summary: string;
  description?: string;
  /** Public endpoints carry no bearer requirement. */
  public?: boolean;
  params?: z.ZodObject;
  query?: z.ZodObject;
  body?: z.ZodType;
  /** Success status → body schema, or `null` for no content. */
  success: [status: number, description: string, body: z.ZodType | null];
  errors: ErrorStatus[];
  /** Per-operation wording where the shared description would mislead. */
  errorDescriptions?: Partial<Record<ErrorStatus, string>>;
  /** What the success response does to the refresh-token cookie (#152). */
  setsCookie?: string;
  /** Authenticated by the refresh-token cookie instead of a bearer token. */
  cookieAuth?: boolean;
}

export const REFRESH_COOKIE_NOTE =
  '`tm_refresh`: HttpOnly; SameSite=Strict; Path=/api/v1/auth; Secure in production.';
export const ORIGIN_403 =
  'The request’s `Origin` is not in `CORS_ORIGINS` (`origin_not_allowed`): a cross-site request is refused before any token is read';

export const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });

/**
 * Names a schema so it is emitted once under components/schemas and referenced by `$ref`. Uses
 * zod 4's native `.meta({ id })`; the library's `.openapi()` patch does not reach zod's ESM build
 * here (`zodSchema.openapi is not a function`).
 */
export const named = <Schema extends z.ZodType>(id: string, schema: Schema): Schema =>
  schema.meta({ id });

/** `Change a task’s status` → `changeTaskStatus`: stable ids for client generators. */
export function operationId(summary: string): string {
  const words = summary
    .replace(/[’']s\b/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter((w) => w && !['a', 'an', 'the'].includes(w.toLowerCase()));
  return words
    .map((w, i) => (i === 0 ? w.toLowerCase() : w[0]!.toUpperCase() + w.slice(1).toLowerCase()))
    .join('');
}
