import {
  OpenAPIRegistry,
  OpenApiGeneratorV31,
  type RouteConfig,
} from '@asteasolutions/zod-to-openapi';
import { z } from 'zod';

import { errorSchema, page, paginationSchema } from './components.js';
import { appVersion } from '../config/version.js';
import {
  authSessionSchema,
  loginSchema,
  publicUserSchema,
  registerSchema,
  tokenPairSchema,
} from '../modules/auth/auth.schema.js';
import {
  commentIdParamSchema,
  commentListQuerySchema,
  commentSchema,
  createCommentSchema,
  taskCommentParamSchema,
  updateCommentSchema,
} from '../modules/comments/comments.schema.js';
import {
  addMemberSchema,
  createProjectSchema,
  projectDetailSchema,
  projectIdParamSchema,
  projectListItemSchema,
  projectMemberParamSchema,
  projectMemberSchema,
  projectSchema,
  projectWithRoleSchema,
  transferOwnershipSchema,
  updateMemberRoleSchema,
  updateProjectSchema,
} from '../modules/projects/projects.schema.js';
import {
  createTaskSchema,
  taskIdParamSchema,
  taskListQuerySchema,
  taskSchema,
  updateTaskAssigneeSchema,
  updateTaskSchema,
  updateTaskStatusSchema,
} from '../modules/tasks/tasks.schema.js';
import { ALLOWED_TRANSITIONS } from '../modules/tasks/tasks.service.js';
import { paginationQuery } from '../utils/schemas.js';

/*
 * The OpenAPI 3.1 document, generated from the same zod schemas the routes validate with, so the
 * reference cannot disagree with the validation. Response schemas live beside their module and
 * are kept type-equal to the service results (tests/unit/openapi.types.test.ts). The committed
 * copy in server/openapi.json is compared with this output by tests/integration/openapi.test.ts —
 * run `npm run openapi:generate` after changing a schema.
 */

export const projectPage = page(projectListItemSchema);
export const taskPage = page(
  taskSchema,
  paginationSchema.extend({
    total: z.number().int().optional().describe('Present only when `includeTotal=true`'),
  }),
);
export const commentPage = page(commentSchema);

const API = '/api/v1';

type ErrorStatus = 400 | 401 | 403 | 404 | 409 | 422 | 429;

const ERROR_DESCRIPTIONS: Record<ErrorStatus, string> = {
  400: 'Malformed request body (invalid JSON, unsupported encoding)',
  401: 'Missing, expired or invalid access token',
  403: 'Authenticated, but the caller’s project role does not allow this',
  404: 'Not found — also returned to non-members, so a project’s existence is not disclosed',
  409: 'Conflicts with the current state',
  422: 'Request validation failed; `details` names each field',
  429: 'Rate limit exceeded; retry after the window in `RateLimit-Reset`',
};

interface Operation {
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

const REFRESH_COOKIE_NOTE =
  '`tm_refresh`: HttpOnly; SameSite=Strict; Path=/api/v1/auth; Secure in production.';
const ORIGIN_403 =
  'The request’s `Origin` is not in `CORS_ORIGINS` (`origin_not_allowed`): a cross-site request is refused before any token is read';

const json = (schema: z.ZodType) => ({ content: { 'application/json': { schema } } });

/**
 * Names a schema so it is emitted once under components/schemas and referenced by `$ref`. Uses
 * zod 4's native `.meta({ id })`; the library's `.openapi()` patch does not reach zod's ESM build
 * here (`zodSchema.openapi is not a function`).
 */
const named = <Schema extends z.ZodType>(id: string, schema: Schema): Schema => schema.meta({ id });

/** `Change a task’s status` → `changeTaskStatus`: stable ids for client generators. */
function operationId(summary: string): string {
  const words = summary
    .replace(/[’']s\b/g, '')
    .split(/[^A-Za-z0-9]+/)
    .filter((w) => w && !['a', 'an', 'the'].includes(w.toLowerCase()));
  return words
    .map((w, i) => (i === 0 ? w.toLowerCase() : w[0]!.toUpperCase() + w.slice(1).toLowerCase()))
    .join('');
}

/** Builds the document. Pure: the same input schemas always produce the same output. */
export function buildOpenApiDocument(): ReturnType<OpenApiGeneratorV31['generateDocument']> {
  const registry = new OpenAPIRegistry();

  registry.registerComponent('securitySchemes', 'refreshCookie', {
    type: 'apiKey',
    in: 'cookie',
    name: 'tm_refresh',
    description: `The refresh token, set by \`POST /auth/login\` and rotated by \`POST /auth/refresh\`. ${REFRESH_COOKIE_NOTE} Script cannot read it; the browser sends it.`,
  });

  registry.registerComponent('securitySchemes', 'bearerAuth', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
    description: 'Access token from `POST /auth/login` or `POST /auth/refresh`.',
  });

  const Error = named('Error', errorSchema);
  const PublicUser = named('PublicUser', publicUserSchema);
  const AuthSession = named('AuthSession', authSessionSchema);
  const TokenPair = named('TokenPair', tokenPairSchema);
  const Project = named('Project', projectSchema);
  const ProjectWithRole = named('ProjectWithRole', projectWithRoleSchema);
  const ProjectDetail = named('ProjectDetail', projectDetailSchema);
  const ProjectMember = named('ProjectMember', projectMemberSchema);
  const Task = named('Task', taskSchema);
  const Comment = named('Comment', commentSchema);
  const ProjectPage = named('ProjectPage', projectPage);
  const TaskPage = named('TaskPage', taskPage);
  const CommentPage = named('CommentPage', commentPage);

  const transitions = Object.entries(ALLOWED_TRANSITIONS)
    .map(([from, to]) => `| \`${from}\` | ${to.map((s) => `\`${s}\``).join(', ')} |`)
    .join('\n');
  const transitionTable = `Allowed status transitions:\n\n| From | To |\n| --- | --- |\n${transitions}\n\nAny other transition answers 422.`;
  const patchSemantics =
    'Partial update: an **absent** field is left unchanged; an explicit **`null`** clears it (for nullable fields).';

  const operations: Operation[] = [
    // ── Health ──────────────────────────────────────────────────────────────────────────────
    {
      method: 'get',
      path: '/healthz',
      tag: 'Health',
      summary: 'Liveness',
      description: 'Process state only; never touches the database.',
      public: true,
      success: [
        200,
        'The process is running',
        z.object({ status: z.literal('ok'), uptime: z.number(), version: z.string() }),
      ],
      errors: [],
    },
    {
      method: 'get',
      path: '/readyz',
      tag: 'Health',
      summary: 'Readiness',
      description:
        'One database round trip, bounded at 2 s. Answers 503 (not an `Error` body) when the database is unreachable or the instance is shutting down.',
      public: true,
      success: [
        200,
        'Ready to serve',
        z.object({
          status: z.literal('ready'),
          checks: z.object({ database: z.literal('ok'), latencyMs: z.number() }),
        }),
      ],
      errors: [],
    },

    // ── Auth ────────────────────────────────────────────────────────────────────────────────
    {
      method: 'post',
      path: `${API}/auth/register`,
      tag: 'Auth',
      summary: 'Register',
      public: true,
      body: registerSchema,
      success: [201, 'Account created', z.object({ user: PublicUser })],
      errors: [400, 409, 422, 429],
    },
    {
      method: 'post',
      path: `${API}/auth/login`,
      tag: 'Auth',
      summary: 'Log in',
      description:
        'Returns an access token in the body and sets the single-use refresh token as an HttpOnly cookie. The body never carries the refresh token.',
      public: true,
      body: loginSchema,
      success: [200, 'Signed in', AuthSession],
      errors: [400, 401, 403, 422, 429],
      errorDescriptions: { 403: ORIGIN_403 },
      setsCookie: `Sets the refresh token. ${REFRESH_COOKIE_NOTE} \`Max-Age\` is \`JWT_REFRESH_TTL\`.`,
    },
    {
      method: 'post',
      path: `${API}/auth/refresh`,
      tag: 'Auth',
      summary: 'Rotate the refresh token',
      description:
        'Exchanges the refresh-token cookie for a new access token and a new cookie. No body. The old refresh token is spent; presenting it again revokes its whole family. A 401 also clears the cookie.',
      cookieAuth: true,
      success: [200, 'New access token', TokenPair],
      errors: [401, 403, 429],
      errorDescriptions: {
        401: 'No refresh-token cookie, or it is invalid, expired or reused (the cookie is cleared)',
        403: ORIGIN_403,
      },
      setsCookie: `Sets the rotated refresh token. ${REFRESH_COOKIE_NOTE}`,
    },
    {
      method: 'post',
      path: `${API}/auth/logout`,
      tag: 'Auth',
      summary: 'Log out',
      description:
        'Revokes the refresh token in the cookie, if any, and clears the cookie. **The access token is not invalidated**: it stays valid until it expires (`JWT_ACCESS_TTL`), so clients must discard it.',
      cookieAuth: true,
      success: [204, 'Logged out', null],
      errors: [403, 429],
      errorDescriptions: { 403: ORIGIN_403 },
      setsCookie: 'Clears the refresh-token cookie (`Max-Age=0`, expired).',
    },
    {
      method: 'get',
      path: `${API}/auth/me`,
      tag: 'Auth',
      summary: 'Current user',
      success: [200, 'The caller', z.object({ user: PublicUser })],
      errors: [401, 429],
    },

    // ── Projects ────────────────────────────────────────────────────────────────────────────
    {
      method: 'post',
      path: `${API}/projects`,
      tag: 'Projects',
      summary: 'Create a project',
      description: 'The caller becomes its owner.',
      body: createProjectSchema,
      success: [201, 'Created', z.object({ project: ProjectWithRole })],
      errors: [400, 401, 422, 429],
    },
    {
      method: 'get',
      path: `${API}/projects`,
      tag: 'Projects',
      summary: 'List my projects',
      query: paginationQuery,
      success: [200, 'A page of projects the caller belongs to', ProjectPage],
      errors: [401, 422, 429],
    },
    {
      method: 'get',
      path: `${API}/projects/{id}`,
      tag: 'Projects',
      summary: 'Get a project',
      params: projectIdParamSchema,
      success: [200, 'The project with counts', z.object({ project: ProjectDetail })],
      errors: [401, 404, 422, 429],
    },
    {
      method: 'patch',
      path: `${API}/projects/{id}`,
      tag: 'Projects',
      summary: 'Update a project',
      description: `Owner or admin. ${patchSemantics}`,
      params: projectIdParamSchema,
      body: updateProjectSchema,
      success: [200, 'Updated', z.object({ project: Project })],
      errors: [400, 401, 403, 404, 422, 429],
    },
    {
      method: 'delete',
      path: `${API}/projects/{id}`,
      tag: 'Projects',
      summary: 'Delete a project',
      description: 'Owner only. Deletes its tasks and comments.',
      params: projectIdParamSchema,
      success: [204, 'Deleted', null],
      errors: [401, 403, 404, 422, 429],
    },
    {
      method: 'get',
      path: `${API}/projects/{id}/members`,
      tag: 'Members',
      summary: 'List members',
      params: projectIdParamSchema,
      success: [200, 'Members and their roles', z.object({ members: z.array(ProjectMember) })],
      errors: [401, 404, 422, 429],
    },
    {
      method: 'post',
      path: `${API}/projects/{id}/members`,
      tag: 'Members',
      summary: 'Add a member',
      description:
        'Owner or admin; admins cannot grant `admin`. The user must already have an account.',
      params: projectIdParamSchema,
      body: addMemberSchema,
      success: [201, 'Added', z.object({ member: ProjectMember })],
      errors: [400, 401, 403, 404, 409, 422, 429],
    },
    {
      method: 'delete',
      path: `${API}/projects/{id}/members/me`,
      tag: 'Members',
      summary: 'Leave a project',
      description: 'The last owner cannot leave (409); transfer ownership first.',
      params: projectIdParamSchema,
      success: [204, 'Left', null],
      errors: [401, 403, 404, 409, 422, 429],
    },
    {
      method: 'patch',
      path: `${API}/projects/{id}/members/{userId}`,
      tag: 'Members',
      summary: 'Change a member’s role',
      description: 'Owner or admin; nobody changes their own role or the owner’s.',
      params: projectMemberParamSchema,
      body: updateMemberRoleSchema,
      success: [200, 'Updated', z.object({ member: ProjectMember })],
      errors: [400, 401, 403, 404, 422, 429],
    },
    {
      method: 'delete',
      path: `${API}/projects/{id}/members/{userId}`,
      tag: 'Members',
      summary: 'Remove a member',
      description:
        'Owner or admin; admins cannot remove admins or owners. The last owner cannot be removed (409).',
      params: projectMemberParamSchema,
      success: [204, 'Removed', null],
      errors: [401, 403, 404, 409, 422, 429],
    },
    {
      method: 'post',
      path: `${API}/projects/{id}/transfer-ownership`,
      tag: 'Members',
      summary: 'Transfer ownership',
      description:
        'Owner only; the target must already be a member. The previous owner becomes an admin.',
      params: projectIdParamSchema,
      body: transferOwnershipSchema,
      success: [200, 'Transferred', z.object({ message: z.string() })],
      errors: [400, 401, 403, 404, 422, 429],
    },
    {
      method: 'post',
      path: `${API}/projects/{id}/tasks`,
      tag: 'Tasks',
      summary: 'Create a task',
      description: 'Owner, admin or member. The assignee, if any, must be a project member.',
      params: projectIdParamSchema,
      body: createTaskSchema,
      success: [201, 'Created', z.object({ task: Task })],
      errors: [400, 401, 403, 404, 422, 429],
    },
    {
      method: 'get',
      path: `${API}/projects/{id}/tasks`,
      tag: 'Tasks',
      summary: 'List tasks',
      description:
        'Filter by `status` / `priority` (repeat the parameter for several), `assigneeId` (`me`, `unassigned` or a user id), due-date range and `q` (title search). Keyset pagination: pass `pagination.nextCursor` back as `cursor`.',
      params: projectIdParamSchema,
      query: taskListQuerySchema,
      success: [200, 'A page of tasks', TaskPage],
      errors: [401, 404, 422, 429],
    },

    // ── Tasks ───────────────────────────────────────────────────────────────────────────────
    {
      method: 'get',
      path: `${API}/tasks/{id}`,
      tag: 'Tasks',
      summary: 'Get a task',
      params: taskIdParamSchema,
      success: [200, 'The task', z.object({ task: Task })],
      errors: [401, 404, 422, 429],
    },
    {
      method: 'patch',
      path: `${API}/tasks/{id}`,
      tag: 'Tasks',
      summary: 'Update a task',
      description: `${patchSemantics}\n\nA \`status\` change follows the same rules as \`PATCH /tasks/{id}/status\`.\n\n${transitionTable}`,
      params: taskIdParamSchema,
      body: updateTaskSchema,
      success: [200, 'Updated', z.object({ task: Task })],
      errors: [400, 401, 403, 404, 409, 422, 429],
    },
    {
      method: 'patch',
      path: `${API}/tasks/{id}/status`,
      tag: 'Tasks',
      summary: 'Change a task’s status',
      description: transitionTable,
      params: taskIdParamSchema,
      body: updateTaskStatusSchema,
      success: [200, 'Updated', z.object({ task: Task })],
      errors: [400, 401, 403, 404, 409, 422, 429],
    },
    {
      method: 'patch',
      path: `${API}/tasks/{id}/assignee`,
      tag: 'Tasks',
      summary: 'Assign or unassign a task',
      description:
        '`assigneeId: null` unassigns. The assignee must be a project member (422 otherwise).',
      params: taskIdParamSchema,
      body: updateTaskAssigneeSchema,
      success: [200, 'Updated', z.object({ task: Task })],
      errors: [400, 401, 403, 404, 422, 429],
    },
    {
      method: 'delete',
      path: `${API}/tasks/{id}`,
      tag: 'Tasks',
      summary: 'Delete a task',
      params: taskIdParamSchema,
      success: [204, 'Deleted', null],
      errors: [401, 403, 404, 422, 429],
    },

    // ── Comments ────────────────────────────────────────────────────────────────────────────
    {
      method: 'get',
      path: `${API}/tasks/{taskId}/comments`,
      tag: 'Comments',
      summary: 'List a task’s comments',
      params: taskCommentParamSchema,
      query: commentListQuerySchema,
      success: [200, 'A page of comments, oldest first', CommentPage],
      errors: [401, 404, 422, 429],
    },
    {
      method: 'post',
      path: `${API}/tasks/{taskId}/comments`,
      tag: 'Comments',
      summary: 'Comment on a task',
      description: 'Any member except viewers.',
      params: taskCommentParamSchema,
      body: createCommentSchema,
      success: [201, 'Created', z.object({ comment: Comment })],
      errors: [400, 401, 403, 404, 422, 429],
    },
    {
      method: 'patch',
      path: `${API}/comments/{id}`,
      tag: 'Comments',
      summary: 'Edit a comment',
      description: 'Author only.',
      params: commentIdParamSchema,
      body: updateCommentSchema,
      success: [200, 'Updated', z.object({ comment: Comment })],
      errors: [400, 401, 403, 404, 422, 429],
    },
    {
      method: 'delete',
      path: `${API}/comments/{id}`,
      tag: 'Comments',
      summary: 'Delete a comment',
      description: 'The author, or a project owner or admin.',
      params: commentIdParamSchema,
      success: [204, 'Deleted', null],
      errors: [401, 403, 404, 422, 429],
    },
  ];

  for (const op of operations) {
    const [status, description, body] = op.success;
    const headers = op.setsCookie
      ? {
          headers: {
            'Set-Cookie': { description: op.setsCookie, schema: { type: 'string' as const } },
          },
        }
      : {};
    const responses: RouteConfig['responses'] = {
      [status]: body ? { description, ...headers, ...json(body) } : { description, ...headers },
    };
    for (const code of op.errors) {
      responses[code] = {
        description: op.errorDescriptions?.[code] ?? ERROR_DESCRIPTIONS[code],
        ...json(Error),
      };
    }
    if (op.path === '/readyz') {
      responses[503] = {
        description: 'Not ready: database unreachable, or the instance is draining for shutdown',
        ...json(
          z.object({
            status: z.literal('not_ready'),
            checks: z.record(z.string(), z.string()),
          }),
        ),
      };
    }

    registry.registerPath({
      method: op.method,
      path: op.path,
      operationId: operationId(op.summary),
      tags: [op.tag],
      summary: op.summary,
      ...(op.description ? { description: op.description } : {}),
      ...(op.cookieAuth
        ? { security: [{ refreshCookie: [] }] }
        : op.public
          ? { security: [] }
          : {}),
      request: {
        ...(op.params ? { params: op.params } : {}),
        ...(op.query ? { query: op.query } : {}),
        ...(op.body ? { body: { required: true, ...json(op.body) } } : {}),
      },
      responses,
    });
  }

  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: '3.1.0',
    info: {
      title: 'Task Management API',
      version: appVersion(null),
      description:
        'Projects, role-based membership and tasks. Every error answers `{ "error": { "code", "message", "details", "requestId" } }`; quote `requestId` when reporting a problem.',
      license: { name: 'MIT', identifier: 'MIT' },
      // Machine-readable copy of the status rules, so clients (web/) can test their own table
      // against the contract instead of trusting a hand copy.
      'x-task-status-transitions': ALLOWED_TRANSITIONS,
    },
    servers: [{ url: '/', description: 'This server' }],
    security: [{ bearerAuth: [] }],
    tags: [
      {
        name: 'Health',
        description: 'Probes for the platform and compose; no auth, no rate limit.',
      },
      { name: 'Auth', description: 'Registration, sessions and token rotation.' },
      { name: 'Projects', description: 'Projects the caller belongs to.' },
      { name: 'Members', description: 'Membership and roles: owner, admin, member, viewer.' },
      { name: 'Tasks', description: 'Tasks within a project, their status and assignee.' },
      { name: 'Comments', description: 'Discussion on a task.' },
    ],
  });
}
