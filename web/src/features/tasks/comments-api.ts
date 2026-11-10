import {
  useInfiniteQuery,
  useMutation,
  useQueryClient,
  type InfiniteData,
} from '@tanstack/react-query';

import { taskKeys } from './tasks-api';
import { apiClient } from '../../lib/api-client';
import type { Comment, PaginationEnvelope } from '../../lib/api-types';

/** The API's limit (#13); the composer counts down to it. */
export const COMMENT_MAX_LENGTH = 5000;

type CommentPages = InfiniteData<PaginationEnvelope<Comment>, string | null>;

export const commentKeys = {
  list: (taskId: string) => [...taskKeys.detail(taskId), 'comments'] as const,
};

/** A task's comments, oldest first, paginated with the shared cursor envelope. */
export function useComments(taskId: string) {
  return useInfiniteQuery({
    queryKey: commentKeys.list(taskId),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) => {
      const params = new URLSearchParams({ limit: '50' });
      if (pageParam) params.set('cursor', pageParam);
      return apiClient.get<PaginationEnvelope<Comment>>(
        `/tasks/${taskId}/comments?${params.toString()}`,
        { signal },
      );
    },
    getNextPageParam: (last) => (last.pagination.hasMore ? last.pagination.nextCursor : null),
    // Real-time is out of scope; a returning tab refetches instead of every drawer polling.
    refetchOnWindowFocus: true,
  });
}

function editPages(data: CommentPages, edit: (comments: Comment[]) => Comment[]): CommentPages {
  return { ...data, pages: data.pages.map((page) => ({ ...page, data: edit(page.data) })) };
}

/** The board card's comment count and the task detail must not disagree with the thread. */
function invalidateCounts(
  queryClient: ReturnType<typeof useQueryClient>,
  taskId: string,
  projectId: string,
) {
  void queryClient.invalidateQueries({ queryKey: taskKeys.detail(taskId), exact: true });
  void queryClient.invalidateQueries({ queryKey: taskKeys.lists(projectId) });
}

export function usePostComment(taskId: string, projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: string) =>
      apiClient
        .post<{ comment: Comment }>(`/tasks/${taskId}/comments`, { body })
        .then((res) => res.comment),
    onSuccess: (comment) => {
      // Append the server's version to the last loaded page (the thread is oldest first).
      queryClient.setQueryData<CommentPages>(commentKeys.list(taskId), (data) => {
        if (!data) return data;
        const pages = [...data.pages];
        const last = pages.at(-1);
        if (last) pages[pages.length - 1] = { ...last, data: [...last.data, comment] };
        return { ...data, pages };
      });
      invalidateCounts(queryClient, taskId, projectId);
    },
  });
}

export function useEditComment(taskId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: string }) =>
      apiClient.patch<{ comment: Comment }>(`/comments/${id}`, { body }).then((res) => res.comment),
    onSuccess: (comment) => {
      queryClient.setQueryData<CommentPages>(commentKeys.list(taskId), (data) =>
        data
          ? editPages(data, (list) => list.map((c) => (c.id === comment.id ? comment : c)))
          : data,
      );
    },
  });
}

export function useDeleteComment(taskId: string, projectId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => apiClient.delete(`/comments/${id}`),
    onSuccess: (_data, id) => {
      // Hard delete, as the API does: the comment leaves the thread with no tombstone.
      queryClient.setQueryData<CommentPages>(commentKeys.list(taskId), (data) =>
        data ? editPages(data, (list) => list.filter((c) => c.id !== id)) : data,
      );
      invalidateCounts(queryClient, taskId, projectId);
    },
  });
}
