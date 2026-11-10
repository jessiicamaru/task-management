import type { Task } from '../../lib/api-types';

/**
 * Due dates arrive as UTC timestamps (the server stores `timestamptz`, #12). Rendering the raw
 * string is wrong for everyone outside UTC, so every date goes through Intl in the viewer's
 * timezone.
 */
export function formatDueDate(iso: string, timeZone?: string): string {
  return new Intl.DateTimeFormat(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(timeZone ? { timeZone } : {}),
  }).format(new Date(iso));
}

/** Overdue: past its due date and not finished. Done and archived tasks are never overdue. */
export function isOverdue(task: Pick<Task, 'dueDate' | 'status'>, now = new Date()): boolean {
  if (!task.dueDate || task.status === 'done' || task.status === 'archived') return false;
  return new Date(task.dueDate).getTime() < now.getTime();
}

/** `<input type="date">` value (local day) → start of that day, as an ISO timestamp. */
export function startOfLocalDay(day: string): string {
  return new Date(`${day}T00:00:00`).toISOString();
}

/** `<input type="date">` value (local day) → end of that day, as an ISO timestamp. */
export function endOfLocalDay(day: string): string {
  return new Date(`${day}T23:59:59.999`).toISOString();
}
