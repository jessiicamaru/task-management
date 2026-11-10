import { AlertTriangle, CalendarDays, MessageSquare } from 'lucide-react';
import type { DragEvent } from 'react';
import { Link } from 'react-router';

import { formatDueDate, isOverdue } from './format';
import { STATUS_LABELS, TASK_TRANSITIONS } from './transitions';
import { Avatar, PriorityBadge, StatusBadge } from '../../components/ui';
import type { Task, TaskStatus } from '../../lib/api-types';
import { cn } from '../../lib/utils';

export interface TaskCardProps {
  task: Task;
  /** Keyboard equivalent of drag-and-drop; offers only the transitions the server permits. */
  onStatusChange: (task: Task, to: TaskStatus) => void;
  canEdit: boolean;
  onDragStart?: (task: Task) => void;
  onDragEnd?: () => void;
}

export function DueDate({ task }: { task: Task }) {
  if (!task.dueDate) return null;
  const overdue = isOverdue(task);
  return (
    <span
      className={cn('inline-flex items-center gap-1', overdue && 'font-semibold text-danger')}
      title={new Date(task.dueDate).toLocaleString()}
    >
      {/* Overdue is marked by an icon and a word, not by colour alone. */}
      {overdue ? (
        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
      ) : (
        <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
      )}
      {overdue && <span>Overdue ·</span>}
      <time dateTime={task.dueDate}>{formatDueDate(task.dueDate)}</time>
    </span>
  );
}

export function TaskCard({ task, onStatusChange, canEdit, onDragStart, onDragEnd }: TaskCardProps) {
  const allowed = TASK_TRANSITIONS[task.status];

  return (
    <article
      draggable={canEdit}
      onDragStart={(event: DragEvent) => {
        event.dataTransfer.effectAllowed = 'move';
        event.dataTransfer.setData('text/plain', task.id);
        onDragStart?.(task);
      }}
      onDragEnd={onDragEnd}
      aria-label={task.title}
      className={cn(
        'rounded-lg border border-border bg-surface p-3 shadow-sm',
        canEdit && 'cursor-grab active:cursor-grabbing',
      )}
    >
      <Link
        to={`/projects/${task.projectId}/tasks/${task.id}`}
        className="block text-sm font-medium text-fg hover:underline focus-visible:underline"
      >
        {task.title}
      </Link>

      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <StatusBadge status={task.status} />
        <PriorityBadge priority={task.priority} />
      </div>

      <div className="mt-3 flex items-center justify-between gap-2 text-xs text-fg-muted">
        <div className="flex items-center gap-3">
          <DueDate task={task} />
          <span className="inline-flex items-center gap-1" title="Comments">
            <MessageSquare className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {task.commentCount}
              <span className="sr-only"> comments</span>
            </span>
          </span>
        </div>
        {task.assignee ? (
          <Avatar name={task.assignee.name} size="sm" title={task.assignee.name} />
        ) : (
          <span className="italic">Unassigned</span>
        )}
      </div>

      {canEdit && allowed.length > 0 && (
        <label className="mt-3 flex items-center gap-2 text-xs text-fg-muted">
          <span>Move to</span>
          <select
            className="rounded-md border border-border bg-surface px-2 py-1 text-xs text-fg"
            value=""
            aria-label={`Change status of ${task.title}`}
            onChange={(event) => {
              const to = event.target.value as TaskStatus;
              if (to) onStatusChange(task, to);
            }}
          >
            <option value="">{STATUS_LABELS[task.status]}</option>
            {allowed.map((status) => (
              <option key={status} value={status}>
                {STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </label>
      )}
    </article>
  );
}
