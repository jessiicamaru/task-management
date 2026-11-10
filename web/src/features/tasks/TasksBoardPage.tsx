import { ArrowLeft, Columns3, FilterX, List, ListTodo } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { Link, Outlet, useParams } from 'react-router';

import { CreateTaskDialog } from './CreateTaskDialog';
import { FilterBar } from './FilterBar';
import { activeFilterCount, toApiQuery, useTaskFilters, type Layout } from './filters';
import { endOfLocalDay, startOfLocalDay } from './format';
import { TaskColumn } from './TaskColumn';
import { TaskListView } from './TaskListView';
import { useChangeTaskStatus, useTaskPages } from './tasks-api';
import { TASK_STATUSES } from './transitions';
import { Button, EmptyState, Skeleton } from '../../components/ui';
import type { Task, TaskStatus } from '../../lib/api-types';
import { cn } from '../../lib/utils';
import { useProject, useProjectMembers } from '../projects/projects-api';

const LAYOUT_STORAGE_KEY = 'tm_tasks_layout';

function storedLayout(): Layout {
  try {
    return localStorage.getItem(LAYOUT_STORAGE_KEY) === 'list' ? 'list' : 'board';
  } catch {
    return 'board';
  }
}

export function TasksBoardPage() {
  const { projectId = '' } = useParams<{ projectId: string }>();
  const project = useProject(projectId);
  const members = useProjectMembers(projectId);
  const state = useTaskFilters();
  const { filters, params, setValue, clearFilters } = state;

  // The URL wins (a shared link shows what was shared); otherwise the viewer's last choice.
  const urlView = params.get('view');
  const layout: Layout = urlView === 'list' || urlView === 'board' ? urlView : storedLayout();
  const setLayout = (next: Layout) => {
    try {
      localStorage.setItem(LAYOUT_STORAGE_KEY, next);
    } catch {
      // Storage unavailable: the URL still carries the choice.
    }
    setValue('view', next);
  };

  const apiQuery = useMemo(
    () => toApiQuery(filters, { startOfDay: startOfLocalDay, endOfDay: endOfLocalDay }),
    [filters],
  );
  const filtering = activeFilterCount(filters) > 0;
  const role = project.data?.role;
  const canEdit = role === 'owner' || role === 'admin' || role === 'member';

  const changeStatus = useChangeTaskStatus(projectId);
  const [dragging, setDragging] = useState<Task | null>(null);
  const [createIn, setCreateIn] = useState<TaskStatus | null>(null);
  const move = (task: Task, to: TaskStatus) => changeStatus.mutate({ task, to });

  // Columns shown on the board: the status filter narrows them; otherwise all four.
  const columns =
    filters.status.length > 0
      ? TASK_STATUSES.filter((s) => filters.status.includes(s))
      : TASK_STATUSES;

  // Which columns came back empty, to tell "no tasks" from "no matches". Keyed by the query, so a
  // filter change starts from "unknown" rather than showing the previous filters' answer.
  const queryKey = apiQuery.toString();
  const [emptiness, setEmptiness] = useState<{
    query: string;
    columns: Partial<Record<TaskStatus, boolean>>;
  }>({ query: queryKey, columns: {} });
  const emptyColumns = emptiness.query === queryKey ? emptiness.columns : {};
  const onLoaded = useCallback(
    (status: TaskStatus, empty: boolean) =>
      setEmptiness((prev) => {
        const columns = prev.query === queryKey ? prev.columns : {};
        return columns[status] === empty
          ? prev
          : { query: queryKey, columns: { ...columns, [status]: empty } };
      }),
    [queryKey],
  );
  const allColumnsEmpty = columns.every((status) => emptyColumns[status] === true);

  const listPages = useTaskPages(projectId, apiQuery, { enabled: layout === 'list' });
  const listEmpty = listPages.isSuccess && listPages.data.pages[0]?.data.length === 0;
  const projectHasNoTasks = project.data?.taskCounts.total === 0;
  const showEmpty = layout === 'board' ? allColumnsEmpty : listEmpty;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            to={`/projects/${projectId}`}
            className="inline-flex items-center gap-1 text-sm text-fg-muted hover:text-fg"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            Project
          </Link>
          <h1 className="mt-1 text-2xl font-semibold text-fg">
            {project.data ? `${project.data.name} — tasks` : <Skeleton className="h-8 w-64" />}
          </h1>
        </div>
        <div className="flex items-center gap-2">
          <div role="group" aria-label="Layout" className="flex rounded-md border border-border">
            {(['board', 'list'] as const).map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={layout === option}
                onClick={() => setLayout(option)}
                className={cn(
                  'inline-flex items-center gap-1 px-3 py-1.5 text-sm',
                  layout === option ? 'bg-surface-muted font-medium text-fg' : 'text-fg-muted',
                )}
              >
                {option === 'board' ? (
                  <Columns3 className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <List className="h-4 w-4" aria-hidden="true" />
                )}
                {option === 'board' ? 'Board' : 'List'}
              </button>
            ))}
          </div>
          {canEdit && <Button onClick={() => setCreateIn('todo')}>New task</Button>}
        </div>
      </div>

      <FilterBar state={state} members={members.data ?? []} showStatus={layout === 'list'} />

      {showEmpty && !filtering && projectHasNoTasks && (
        <EmptyState
          kind="none-yet"
          icon={<ListTodo className="h-6 w-6" aria-hidden="true" />}
          title="No tasks in this project yet"
          description="Create the first one to get the board started."
          action={
            canEdit ? <Button onClick={() => setCreateIn('todo')}>Create a task</Button> : undefined
          }
        />
      )}
      {showEmpty && filtering && (
        <EmptyState
          kind="no-matches"
          icon={<FilterX className="h-6 w-6" aria-hidden="true" />}
          title="No tasks match these filters"
          description="The project has tasks; none fit the current filters."
          action={
            <Button variant="outline" onClick={clearFilters}>
              Clear filters
            </Button>
          }
        />
      )}

      {layout === 'board' ? (
        <div className="flex gap-3 overflow-x-auto pb-2">
          {columns.map((status) => (
            <TaskColumn
              key={status}
              projectId={projectId}
              status={status}
              baseQuery={apiQuery}
              canEdit={canEdit}
              dragging={dragging}
              onDragStart={setDragging}
              onDragEnd={() => setDragging(null)}
              onMove={(task, to) => {
                setDragging(null);
                move(task, to);
              }}
              onCreate={setCreateIn}
              onLoaded={onLoaded}
            />
          ))}
        </div>
      ) : (
        !listEmpty && <TaskListView pages={listPages} />
      )}

      <CreateTaskDialog projectId={projectId} status={createIn} onClose={() => setCreateIn(null)} />
      {/* The task drawer (#60) renders here as a nested route. */}
      <Outlet />
    </div>
  );
}
