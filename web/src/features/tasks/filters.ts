import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';

import type { TaskPriority, TaskStatus } from '../../lib/api-types';

/**
 * Board filters live in the URL, not in component state: a filtered board is a link someone can
 * send, the back button works, and a reload keeps the view. Every control reads and writes here.
 */

export type SortField = 'createdAt' | 'dueDate' | 'priority' | 'status';
/** Exactly the server's sort allowlist (#29); the UI offers nothing the API would reject. */
export const SORT_FIELDS: readonly SortField[] = ['createdAt', 'dueDate', 'priority', 'status'];
export const SORT_LABELS: Record<SortField, string> = {
  createdAt: 'Created',
  dueDate: 'Due date',
  priority: 'Priority',
  status: 'Status',
};

export type Layout = 'board' | 'list';

export interface TaskFilters {
  status: TaskStatus[];
  priority: TaskPriority[];
  /** `me`, `unassigned` or a member's user id. */
  assignee: string | null;
  /** Local calendar days (`YYYY-MM-DD`), as the date inputs hold them. */
  dueAfter: string | null;
  dueBefore: string | null;
  q: string | null;
  sortField: SortField;
  sortDir: 'asc' | 'desc';
}

const STATUSES: readonly TaskStatus[] = ['todo', 'in_progress', 'done', 'archived'];
const PRIORITIES: readonly TaskPriority[] = ['low', 'medium', 'high', 'urgent'];
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export const DEFAULT_SORT: Pick<TaskFilters, 'sortField' | 'sortDir'> = {
  sortField: 'createdAt',
  sortDir: 'desc',
};

/** Reads filters from search params, dropping anything the API would not accept. */
export function parseFilters(params: URLSearchParams): TaskFilters {
  const sort = params.get('sort') ?? '';
  const sortField = sort.replace(/^-/, '') as SortField;
  const validSort = SORT_FIELDS.includes(sortField);
  const day = (key: string) => {
    const value = params.get(key);
    return value && DAY.test(value) ? value : null;
  };
  const q = params.get('q')?.trim() ?? '';

  return {
    status: params.getAll('status').filter((s): s is TaskStatus => STATUSES.includes(s as never)),
    priority: params
      .getAll('priority')
      .filter((p): p is TaskPriority => PRIORITIES.includes(p as never)),
    assignee: params.get('assignee') || null,
    dueAfter: day('dueAfter'),
    dueBefore: day('dueBefore'),
    // The API rejects searches under 2 characters; a 1-character box is treated as empty.
    q: q.length >= 2 ? q : null,
    sortField: validSort ? sortField : DEFAULT_SORT.sortField,
    sortDir: validSort ? (sort.startsWith('-') ? 'desc' : 'asc') : DEFAULT_SORT.sortDir,
  };
}

/** Number of narrowing filters in effect (sort is not a filter). */
export function activeFilterCount(filters: TaskFilters): number {
  return (
    filters.status.length +
    filters.priority.length +
    (filters.assignee ? 1 : 0) +
    (filters.dueAfter ? 1 : 0) +
    (filters.dueBefore ? 1 : 0) +
    (filters.q ? 1 : 0)
  );
}

export function sortParam(filters: Pick<TaskFilters, 'sortField' | 'sortDir'>): string {
  return `${filters.sortDir === 'desc' ? '-' : ''}${filters.sortField}`;
}

const FILTER_KEYS = ['status', 'priority', 'assignee', 'dueAfter', 'dueBefore', 'q'] as const;

/** The board's filter, sort and layout state, read from and written to the URL. */
export function useTaskFilters() {
  const [params, setParams] = useSearchParams();
  const filters = useMemo(() => parseFilters(params), [params]);

  const update = useCallback(
    (mutate: (next: URLSearchParams) => void) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          mutate(next);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const setList = useCallback(
    (key: 'status' | 'priority', values: string[]) =>
      update((next) => {
        next.delete(key);
        for (const value of values) next.append(key, value);
      }),
    [update],
  );

  const setValue = useCallback(
    (key: 'assignee' | 'dueAfter' | 'dueBefore' | 'q' | 'sort' | 'view', value: string | null) =>
      update((next) => {
        if (value) next.set(key, value);
        else next.delete(key);
      }),
    [update],
  );

  const clearFilters = useCallback(
    () =>
      update((next) => {
        for (const key of FILTER_KEYS) next.delete(key);
      }),
    [update],
  );

  return { filters, params, setList, setValue, clearFilters };
}

/** The query string the API's task list understands, from the board filters. */
export function toApiQuery(
  filters: TaskFilters,
  convert: { startOfDay: (day: string) => string; endOfDay: (day: string) => string },
): URLSearchParams {
  const query = new URLSearchParams();
  for (const status of filters.status) query.append('status', status);
  for (const priority of filters.priority) query.append('priority', priority);
  if (filters.assignee) query.set('assigneeId', filters.assignee);
  if (filters.dueAfter) query.set('dueAfter', convert.startOfDay(filters.dueAfter));
  if (filters.dueBefore) query.set('dueBefore', convert.endOfDay(filters.dueBefore));
  if (filters.q) query.set('q', filters.q);
  query.set('sort', sortParam(filters));
  return query;
}
