import { describe, expectTypeOf, it } from 'vitest';
import type { z } from 'zod';

import type { UserRow } from '../../src/modules/auth/auth.repository.js';
import type {
  authSessionSchema,
  tokenPairSchema,
  userSchema,
} from '../../src/modules/auth/auth.schema.js';
import type { AuthSessionResult, RefreshResult } from '../../src/modules/auth/auth.service.js';
import type {
  CommentDto,
  CommentListResult,
} from '../../src/modules/comments/comments.repository.js';
import type { commentSchema } from '../../src/modules/comments/comments.schema.js';
import type {
  ProjectDetailRow,
  ProjectListItemRow,
  ProjectMemberDetailRow,
  ProjectRow,
  ProjectWithRoleRow,
} from '../../src/modules/projects/projects.repository.js';
import type {
  projectDetailSchema,
  projectListItemSchema,
  projectMemberSchema,
  projectSchema,
  projectWithRoleSchema,
} from '../../src/modules/projects/projects.schema.js';
import type { ProjectListResult } from '../../src/modules/projects/projects.service.js';
import type { TaskDto, TaskListResult } from '../../src/modules/tasks/tasks.repository.js';
import type { taskSchema } from '../../src/modules/tasks/tasks.schema.js';
import type { commentPage, projectPage, taskPage } from '../../src/openapi/document.js';

/*
 * The OpenAPI response schemas are hand-written zod objects; the handlers return TypeScript types.
 * These assertions are checked by `npm run typecheck` (tsc covers tests/): if a service's return
 * type changes and its response schema does not, the type check fails, so the published spec
 * cannot silently disagree with what the API returns.
 */
describe('OpenAPI response schemas match the service return types', () => {
  it('auth', () => {
    expectTypeOf<z.output<typeof userSchema>>().toEqualTypeOf<UserRow>();
    // The service also returns the refresh token; the controller moves it to the cookie (#152).
    expectTypeOf<z.output<typeof authSessionSchema>>().toEqualTypeOf<
      Omit<AuthSessionResult, 'refreshToken'>
    >();
    expectTypeOf<z.output<typeof tokenPairSchema>>().toEqualTypeOf<
      Omit<RefreshResult, 'refreshToken'>
    >();
  });

  it('projects', () => {
    expectTypeOf<z.output<typeof projectSchema>>().toEqualTypeOf<ProjectRow>();
    expectTypeOf<z.output<typeof projectWithRoleSchema>>().toEqualTypeOf<ProjectWithRoleRow>();
    expectTypeOf<z.output<typeof projectListItemSchema>>().toEqualTypeOf<ProjectListItemRow>();
    expectTypeOf<z.output<typeof projectDetailSchema>>().toEqualTypeOf<ProjectDetailRow>();
    expectTypeOf<z.output<typeof projectMemberSchema>>().toEqualTypeOf<ProjectMemberDetailRow>();
    expectTypeOf<z.output<typeof projectPage>>().toEqualTypeOf<ProjectListResult>();
  });

  it('tasks', () => {
    expectTypeOf<z.output<typeof taskSchema>>().toEqualTypeOf<TaskDto>();
    // `pagination.total` is optional; zod and the interface spell the modifier differently, so this
    // one is checked as assignable in both directions rather than identical.
    expectTypeOf<z.output<typeof taskPage>>().toExtend<TaskListResult>();
    expectTypeOf<TaskListResult>().toExtend<z.output<typeof taskPage>>();
  });

  it('comments', () => {
    expectTypeOf<z.output<typeof commentSchema>>().toEqualTypeOf<CommentDto>();
    expectTypeOf<z.output<typeof commentPage>>().toEqualTypeOf<CommentListResult>();
  });
});
