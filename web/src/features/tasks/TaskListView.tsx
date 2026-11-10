import { Link } from 'react-router';

import { LoadMore } from './LoadMore';
import { DueDate } from './TaskCard';
import type { useTaskPages } from './tasks-api';
import { PriorityBadge, Skeleton, StatusBadge } from '../../components/ui';
import { ApiError } from '../../lib/api-client';

/** The dense layout: one table over a single filtered, sorted query. */
export function TaskListView({ pages }: { pages: ReturnType<typeof useTaskPages> }) {
  const tasks = pages.data?.pages.flatMap((page) => page.data) ?? [];

  if (pages.isPending) {
    return (
      <div className="flex flex-col gap-2" aria-busy="true">
        {Array.from({ length: 6 }, (_, i) => (
          <Skeleton key={i} className="h-10 w-full" />
        ))}
      </div>
    );
  }
  if (pages.isError) {
    return (
      <p role="alert" className="rounded-md bg-danger-muted p-3 text-sm text-danger">
        Could not load tasks.
        {pages.error instanceof ApiError && ` Request ${pages.error.requestId}.`}{' '}
        <button type="button" className="underline" onClick={() => void pages.refetch()}>
          Retry
        </button>
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-left text-sm">
        <thead className="bg-surface-muted text-xs uppercase text-fg-muted">
          <tr>
            <th className="px-3 py-2">Title</th>
            <th className="px-3 py-2">Status</th>
            <th className="px-3 py-2">Priority</th>
            <th className="px-3 py-2">Assignee</th>
            <th className="px-3 py-2">Due</th>
            <th className="px-3 py-2">Comments</th>
          </tr>
        </thead>
        <tbody>
          {tasks.map((task) => (
            <tr key={task.id} className="border-t border-border">
              <td className="px-3 py-2">
                <Link
                  to={`/projects/${task.projectId}/tasks/${task.id}`}
                  className="font-medium hover:underline"
                >
                  {task.title}
                </Link>
              </td>
              <td className="px-3 py-2">
                <StatusBadge status={task.status} />
              </td>
              <td className="px-3 py-2">
                <PriorityBadge priority={task.priority} />
              </td>
              <td className="px-3 py-2">{task.assignee?.name ?? '—'}</td>
              <td className="px-3 py-2 text-xs">
                <DueDate task={task} />
              </td>
              <td className="px-3 py-2">{task.commentCount}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <LoadMore
        hasNextPage={pages.hasNextPage}
        isFetchingNextPage={pages.isFetchingNextPage}
        fetchNextPage={pages.fetchNextPage}
      />
    </div>
  );
}
