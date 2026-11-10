import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
  type InfiniteData,
  type QueryKey,
} from '@tanstack/react-query';

import { canTransition } from './transitions';
import { useToast } from '../../components/ui';
import { ApiError, apiClient } from '../../lib/api-client';
import type { Task, TaskPage, TaskPriority, TaskStatus } from '../../lib/api-types';
import { projectKeys } from '../projects/projects-api';

export const PAGE_SIZE = 20;

export const taskKeys = {
  all: ['tasks'] as const,
  project: (projectId: string) => [...taskKeys.all, 'project', projectId] as const,
  lists: (projectId: string) => [...taskKeys.project(projectId), 'list'] as const,
  /** `query` is the API query string, so two views with the same filters share a cache entry. */
  list: (projectId: string, query: string) => [...taskKeys.lists(projectId), query] as const,
  detail: (taskId: string) => [...taskKeys.all, 'detail', taskId] as const,
};

/**
 * One keyset-paginated list of a project's tasks. A change of filters is a new key; TanStack
 * Query aborts the superseded request through `signal`, so a slow earlier response can never
 * overwrite a newer one.
 */
export function useTaskPages(
  projectId: string,
  query: URLSearchParams,
  { enabled = true }: { enabled?: boolean } = {},
) {
  const qs = query.toString();
  return useInfiniteQuery({
    queryKey: taskKeys.list(projectId, qs),
    enabled,
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => {
      const params = new URLSearchParams(qs);
      params.set('limit', String(PAGE_SIZE));
      if (pageParam) params.set('cursor', pageParam);
      return apiClient.get<TaskPage>(`/projects/${projectId}/tasks?${params.toString()}`, {
        signal,
      });
    },
    getNextPageParam: (last) => (last.pagination.hasMore ? last.pagination.nextCursor : null),
  });
}

type TaskPages = InfiniteData<TaskPage, string | null>;

/** Status filter carried by a cached list's key, or [] for an unfiltered (list-layout) query. */
function statusesOf(key: QueryKey): string[] {
  const qs = key[4];
  return typeof qs === 'string' ? new URLSearchParams(qs).getAll('status') : [];
}

function moveInCache(data: TaskPages, key: QueryKey, task: Task): TaskPages {
  const statuses = statusesOf(key);
  if (statuses.length === 0) {
    // An unfiltered list keeps the task where it is, with its new status.
    return {
      ...data,
      pages: data.pages.map((page) => ({
        ...page,
        data: page.data.map((t) => (t.id === task.id ? task : t)),
      })),
    };
  }
  const without = data.pages.map((page) => ({
    ...page,
    data: page.data.filter((t) => t.id !== task.id),
  }));
  if (statuses.includes(task.status) && without[0]) {
    without[0] = { ...without[0], data: [task, ...without[0].data] };
  }
  return { ...data, pages: without };
}

/**
 * Changes a task's status with an optimistic move, following the project's mutation pattern:
 * cancel in-flight list queries, snapshot every cached list, apply the move; on error restore the
 * snapshot **and** tell the user; on settle, refetch.
 */
export function useChangeTaskStatus(projectId: string) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  return useMutation({
    mutationFn: ({ task, to }: { task: Task; to: TaskStatus }) =>
      apiClient
        .patch<{ task: Task }>(`/tasks/${task.id}/status`, { status: to })
        .then((res) => res.task),
    onMutate: async ({ task, to }) => {
      await queryClient.cancelQueries({ queryKey: taskKeys.lists(projectId) });
      const snapshot = queryClient.getQueriesData<TaskPages>({
        queryKey: taskKeys.lists(projectId),
      });
      const moved: Task = { ...task, status: to };
      for (const [key, data] of snapshot) {
        if (data) queryClient.setQueryData<TaskPages>(key, moveInCache(data, key, moved));
      }
      return { snapshot };
    },
    onError: (error, { task, to }, context) => {
      for (const [key, data] of context?.snapshot ?? []) queryClient.setQueryData(key, data);
      showToast({
        type: 'error',
        title: `Could not move “${task.title}” to ${to.replace('_', ' ')}`,
        description: error instanceof ApiError ? error.message : 'Network error',
        requestId: error instanceof ApiError ? error.requestId : undefined,
      });
    },
    onSettled: (_data, _error, { task }) => {
      void queryClient.invalidateQueries({ queryKey: taskKeys.project(projectId) });
      void queryClient.invalidateQueries({ queryKey: taskKeys.detail(task.id) });
      void queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) });
    },
  });
}

export interface CreateTaskInput {
  title: string;
  description?: string | null;
  priority: TaskPriority;
  dueDate?: string | null;
  assigneeId?: string | null;
  /** Column the task was created from. The API always creates `todo`; others are a second step. */
  status: TaskStatus;
}

export function useCreateTask(projectId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ status, ...input }: CreateTaskInput) => {
      const { task } = await apiClient.post<{ task: Task }>(`/projects/${projectId}/tasks`, input);
      if (status === task.status || !canTransition(task.status, status)) return task;
      const moved = await apiClient.patch<{ task: Task }>(`/tasks/${task.id}/status`, { status });
      return moved.task;
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: taskKeys.project(projectId) });
      void queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) });
    },
  });
}

/** Writes a server-confirmed task into every cached list of its project (moving columns if needed). */
export function syncTaskIntoLists(queryClient: QueryClient, task: Task) {
  for (const [key, data] of queryClient.getQueriesData<TaskPages>({
    queryKey: taskKeys.lists(task.projectId),
  })) {
    if (data) queryClient.setQueryData<TaskPages>(key, moveInCache(data, key, task));
  }
}

export function useTask(taskId: string | undefined) {
  return useQuery({
    queryKey: taskKeys.detail(taskId ?? ''),
    queryFn: ({ signal }) =>
      apiClient.get<{ task: Task }>(`/tasks/${taskId}`, { signal }).then((res) => res.task),
    enabled: Boolean(taskId),
  });
}

/**
 * One field change. Only the field that changed is sent: a form that serialised every field would
 * silently clear what the user never touched. `null` clears a nullable field; absent leaves it.
 */
export type TaskChange =
  | { field: 'title'; value: string }
  | { field: 'description'; value: string | null }
  | { field: 'priority'; value: TaskPriority }
  | { field: 'dueDate'; value: string | null }
  | { field: 'status'; value: TaskStatus }
  | { field: 'assigneeId'; value: string | null };

function send(taskId: string, change: TaskChange) {
  const url =
    change.field === 'status'
      ? `/tasks/${taskId}/status`
      : change.field === 'assigneeId'
        ? `/tasks/${taskId}/assignee`
        : `/tasks/${taskId}`;
  const body =
    change.field === 'status' ? { status: change.value } : { [change.field]: change.value };
  return apiClient.patch<{ task: Task }>(url, body).then((res) => res.task);
}

/** Optimistic view of a change, applied to the cached task until the server answers. */
function applyChange(
  task: Task,
  change: TaskChange,
  members: { id: string; name: string }[],
): Task {
  switch (change.field) {
    case 'assigneeId': {
      const member = members.find((m) => m.id === change.value);
      return { ...task, assignee: member ? { id: member.id, name: member.name } : null };
    }
    case 'status':
      // completedAt is the server's to set; it arrives with the response.
      return { ...task, status: change.value };
    default:
      return { ...task, [change.field]: change.value };
  }
}

/**
 * Saves one field with the project's mutation pattern: snapshot, apply, restore on error. A 409
 * (someone changed the task meanwhile) is returned to the caller to render as a conflict — it is
 * never retried or silently overwritten.
 */
export function useUpdateTask(task: Task | undefined, members: { id: string; name: string }[]) {
  const queryClient = useQueryClient();
  const taskId = task?.id ?? '';

  return useMutation({
    mutationFn: (change: TaskChange) => send(taskId, change),
    onMutate: async (change) => {
      await queryClient.cancelQueries({ queryKey: taskKeys.detail(taskId) });
      const previous = queryClient.getQueryData<Task>(taskKeys.detail(taskId));
      if (previous) {
        queryClient.setQueryData<Task>(
          taskKeys.detail(taskId),
          applyChange(previous, change, members),
        );
      }
      return { previous };
    },
    onError: (_error, _change, context) => {
      if (context?.previous) queryClient.setQueryData(taskKeys.detail(taskId), context.previous);
    },
    onSuccess: (updated) => {
      queryClient.setQueryData(taskKeys.detail(taskId), updated);
      syncTaskIntoLists(queryClient, updated);
    },
    onSettled: () => {
      if (!task) return;
      void queryClient.invalidateQueries({ queryKey: taskKeys.detail(taskId) });
      void queryClient.invalidateQueries({ queryKey: taskKeys.project(task.projectId) });
      void queryClient.invalidateQueries({ queryKey: projectKeys.detail(task.projectId) });
    },
  });
}

export function useDeleteTask(projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (taskId: string) => apiClient.delete(`/tasks/${taskId}`),
    onSuccess: (_data, taskId) => {
      // Drop the card from every cached list now, rather than waiting for the refetch.
      for (const [key, data] of queryClient.getQueriesData<TaskPages>({
        queryKey: taskKeys.lists(projectId),
      })) {
        if (!data) continue;
        queryClient.setQueryData<TaskPages>(key, {
          ...data,
          pages: data.pages.map((page) => ({
            ...page,
            data: page.data.filter((t) => t.id !== taskId),
          })),
        });
      }
      queryClient.removeQueries({ queryKey: taskKeys.detail(taskId) });
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: taskKeys.project(projectId) });
      void queryClient.invalidateQueries({ queryKey: projectKeys.detail(projectId) });
    },
  });
}
