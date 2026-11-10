import { describe, expect, it } from 'vitest';

import { taskListQuerySchema } from '../../src/modules/tasks/tasks.schema.js';

describe('taskListQuerySchema.includeTotal', () => {
  it.each([
    ['true', true],
    ['1', true],
    ['false', false],
    ['0', false],
  ])('parses ?includeTotal=%s as %s', (raw, expected) => {
    expect(taskListQuerySchema.parse({ includeTotal: raw }).includeTotal).toBe(expected);
  });

  it('leaves it undefined when absent', () => {
    expect(taskListQuerySchema.parse({}).includeTotal).toBeUndefined();
  });

  it('rejects anything else instead of guessing', () => {
    expect(taskListQuerySchema.safeParse({ includeTotal: 'yes' }).success).toBe(false);
  });
});
