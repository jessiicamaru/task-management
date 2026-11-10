import type { TaskStatus } from '../../lib/api-types';

/**
 * The status rules the API enforces (#30), held in one place for every control that changes a
 * status — the board's drop targets, the card's status menu, the detail drawer.
 *
 * The server publishes the same table as `info['x-task-status-transitions']` in its OpenAPI
 * document; transitions.test.ts fails if the two ever differ.
 */
export const TASK_TRANSITIONS: Readonly<Record<TaskStatus, readonly TaskStatus[]>> = {
  todo: ['in_progress', 'done', 'archived'],
  in_progress: ['todo', 'done', 'archived'],
  done: ['in_progress', 'archived'],
  archived: ['todo'],
};

export const TASK_STATUSES: readonly TaskStatus[] = ['todo', 'in_progress', 'done', 'archived'];

export const STATUS_LABELS: Record<TaskStatus, string> = {
  todo: 'To Do',
  in_progress: 'In Progress',
  done: 'Done',
  archived: 'Archived',
};

export function canTransition(from: TaskStatus, to: TaskStatus): boolean {
  return TASK_TRANSITIONS[from].includes(to);
}
