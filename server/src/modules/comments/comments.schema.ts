import { z } from 'zod';

export const commentBodySchema = z
  .string()
  .trim()
  .min(1, 'Body must not be empty')
  .max(5000, 'Body must not exceed 5000 characters');

// Strict, like every request body (#25): an unknown key is a 422 naming it, not silently dropped.
export const createCommentSchema = z.strictObject({
  body: commentBodySchema,
});

export const updateCommentSchema = z.strictObject({
  body: commentBodySchema,
});

export const commentIdParamSchema = z.object({
  id: z.string().uuid('Invalid comment ID'),
});

export const taskCommentParamSchema = z.object({
  taskId: z.string().uuid('Invalid task ID'),
});

export const commentListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().optional(),
});

export type CreateCommentInput = z.infer<typeof createCommentSchema>;
export type UpdateCommentInput = z.infer<typeof updateCommentSchema>;
export type CommentListQuery = z.infer<typeof commentListQuerySchema>;

// ── Responses ────────────────────────────────────────────────────────────────────────────────────
// Documented in the OpenAPI spec (#32) and kept type-equal to CommentDto by
// tests/unit/openapi.types.test.ts.

export const commentSchema = z.object({
  id: z.uuid(),
  taskId: z.uuid(),
  body: z.string(),
  author: z.object({ id: z.uuid(), name: z.string() }),
  createdAt: z.string(),
  updatedAt: z.string(),
  editedAt: z.string().nullable().describe('Set when the body was edited after creation'),
});
