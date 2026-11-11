import { z } from 'zod';

export const projectRoleEnum = z.enum(['owner', 'admin', 'member', 'viewer']);
export type ProjectRole = z.infer<typeof projectRoleEnum>;

export const createProjectSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Project name is required')
      .max(100, 'Project name must be at most 100 characters'),
    // Nullable as on update: the client sends null for "no description" (#26).
    description: z
      .string()
      .trim()
      .max(1000, 'Description must be at most 1000 characters')
      .nullable()
      .optional(),
  })
  .strict();

export type CreateProjectInput = z.infer<typeof createProjectSchema>;

export const updateProjectSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, 'Project name cannot be empty')
      .max(100, 'Project name must be at most 100 characters')
      .optional(),
    description: z
      .string()
      .trim()
      .max(1000, 'Description must be at most 1000 characters')
      .nullable()
      .optional(),
  })
  .strict();

export type UpdateProjectInput = z.infer<typeof updateProjectSchema>;

export const addMemberSchema = z
  .object({
    email: z.string().trim().toLowerCase().pipe(z.string().email('Valid email is required')),
    role: z.enum(['admin', 'member', 'viewer']),
  })
  .strict();

export type AddMemberInput = z.infer<typeof addMemberSchema>;

export const updateMemberRoleSchema = z
  .object({
    role: z.enum(['admin', 'member', 'viewer']),
  })
  .strict();

export type UpdateMemberRoleInput = z.infer<typeof updateMemberRoleSchema>;

export const transferOwnershipSchema = z
  .object({
    userId: z.string().uuid('Valid userId is required'),
  })
  .strict();

export type TransferOwnershipInput = z.infer<typeof transferOwnershipSchema>;

export const projectIdParamSchema = z.object({
  id: z.string().uuid('Invalid project ID'),
});

export const projectMemberParamSchema = z.object({
  id: z.string().uuid('Invalid project ID'),
  userId: z.string().uuid('Invalid user ID'),
});

// ── Responses ────────────────────────────────────────────────────────────────────────────────────
// Documented in the OpenAPI spec (#32) and kept type-equal to the repository rows by
// tests/unit/openapi.types.test.ts.

export const projectSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  ownerId: z.uuid(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

/** A project together with the caller's role in it. */
export const projectWithRoleSchema = projectSchema.extend({ role: projectRoleEnum });

export const projectListItemSchema = projectWithRoleSchema.extend({
  memberCount: z.number().int(),
  taskCount: z.number().int(),
});

export const projectDetailSchema = projectWithRoleSchema.extend({
  memberCount: z.number().int(),
  taskCounts: z.object({
    todo: z.number().int(),
    inProgress: z.number().int(),
    done: z.number().int(),
    archived: z.number().int(),
    total: z.number().int(),
  }),
});

export const projectMemberSchema = z.object({
  id: z.uuid().describe('The member’s user id'),
  name: z.string(),
  email: z.string(),
  role: projectRoleEnum,
  joinedAt: z.string(),
});
