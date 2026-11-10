import { Ban, Plus } from 'lucide-react';
import { useEffect, useState, type DragEvent } from 'react';

import { LoadMore } from './LoadMore';
import { TaskCard } from './TaskCard';
import { useTaskPages } from './tasks-api';
import { canTransition, STATUS_LABELS } from './transitions';
import { Button, Skeleton } from '../../components/ui';
import { ApiError } from '../../lib/api-client';
import type { Task, TaskStatus } from '../../lib/api-types';
import { cn } from '../../lib/utils';

export interface TaskColumnProps {
  projectId: string;
  status: TaskStatus;
  /** API query for every other filter; this column adds its own status. */
  baseQuery: URLSearchParams;
  canEdit: boolean;
  dragging: Task | null;
  onDragStart: (task: Task) => void;
  onDragEnd: () => void;
  onMove: (task: Task, to: TaskStatus) => void;
  onCreate: (status: TaskStatus) => void;
  /** Reports whether this column's first page came back empty, for the board's empty states. */
  onLoaded?: (status: TaskStatus, empty: boolean) => void;
}

/**
 * One board column, paginated on its own: with keyset pagination a single query grouped client
 * side breaks as soon as one status exceeds the page size, so each column is its own query.
 */
export function TaskColumn({
  projectId,
  status,
  baseQuery,
  canEdit,
  dragging,
  onDragStart,
  onDragEnd,
  onMove,
  onCreate,
  onLoaded,
}: TaskColumnProps) {
  const query = new URLSearchParams(baseQuery);
  query.delete('status');
  query.set('status', status);
  const pages = useTaskPages(projectId, query);
  const tasks = pages.data?.pages.flatMap((page) => page.data) ?? [];
  const [over, setOver] = useState(false);

  const empty = pages.isSuccess && tasks.length === 0;
  useEffect(() => {
    if (pages.isSuccess) onLoaded?.(status, empty);
  }, [pages.isSuccess, empty, status, onLoaded]);

  // A drop is accepted only when the server would accept the transition — no request that 422s.
  const accepts =
    dragging !== null && dragging.status !== status && canTransition(dragging.status, status);
  const rejects = dragging !== null && dragging.status !== status && !accepts;

  return (
    <section
      aria-label={`${STATUS_LABELS[status]} column`}
      onDragOver={(event: DragEvent) => {
        if (!accepts) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = 'move';
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(event: DragEvent) => {
        event.preventDefault();
        setOver(false);
        if (dragging && accepts) onMove(dragging, status);
      }}
      className={cn(
        'flex w-72 shrink-0 flex-col rounded-xl border border-border bg-surface-muted/60 p-2',
        over && 'border-accent ring-2 ring-accent/40',
        rejects && 'opacity-60',
      )}
    >
      <header className="mb-2 flex items-center justify-between px-1">
        <h2 className="text-sm font-semibold text-fg">
          {STATUS_LABELS[status]}{' '}
          <span className="font-normal text-fg-muted">
            {tasks.length}
            {pages.hasNextPage ? '+' : ''}
          </span>
        </h2>
        <div className="flex items-center gap-1">
          {rejects && (
            <span className="inline-flex items-center gap-1 text-xs text-fg-muted">
              <Ban className="h-3.5 w-3.5" aria-hidden="true" />
              Not allowed
            </span>
          )}
          {canEdit && (
            <Button
              variant="ghost"
              size="icon"
              aria-label={`Create a task in ${STATUS_LABELS[status]}`}
              onClick={() => onCreate(status)}
            >
              <Plus className="h-4 w-4" />
            </Button>
          )}
        </div>
      </header>

      <div className="flex flex-col gap-2">
        {pages.isPending &&
          Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-24 w-full" />)}

        {pages.isError && (
          <p role="alert" className="rounded-md bg-danger-muted p-2 text-xs text-danger">
            Could not load tasks.
            {pages.error instanceof ApiError && ` Request ${pages.error.requestId}.`}{' '}
            <button type="button" className="underline" onClick={() => void pages.refetch()}>
              Retry
            </button>
          </p>
        )}

        {tasks.map((task) => (
          <TaskCard
            key={task.id}
            task={task}
            canEdit={canEdit}
            onStatusChange={onMove}
            onDragStart={onDragStart}
            onDragEnd={onDragEnd}
          />
        ))}

        <LoadMore
          hasNextPage={pages.hasNextPage}
          isFetchingNextPage={pages.isFetchingNextPage}
          fetchNextPage={pages.fetchNextPage}
        />
      </div>
    </section>
  );
}
