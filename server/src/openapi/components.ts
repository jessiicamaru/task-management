import { z } from 'zod';

/** The error shape every endpoint answers with (#7). */
export const errorSchema = z.object({
  error: z.object({
    code: z.string().describe('Machine-readable, snake_case; clients switch on it'),
    message: z.string(),
    details: z
      .array(
        z.object({
          path: z.string(),
          message: z.string(),
          code: z.string(),
        }),
      )
      .describe('Field-level problems for 422 validation_failed; empty otherwise'),
    requestId: z.string().describe('Matches the x-request-id response header and the logs'),
  }),
});

/** Keyset pagination metadata (#29). Pass `nextCursor` back as `cursor` for the next page. */
export const paginationSchema = z.object({
  nextCursor: z.string().nullable(),
  hasMore: z.boolean(),
  limit: z.number().int(),
});

/** A page of items under `data`, with `pagination` beside it. */
export const page = <Item extends z.ZodType>(item: Item, pagination = paginationSchema) =>
  z.object({ data: z.array(item), pagination });
