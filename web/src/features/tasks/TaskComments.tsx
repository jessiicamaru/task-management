import { AlertCircle, RotateCcw } from 'lucide-react';
import { useState } from 'react';

import {
  COMMENT_MAX_LENGTH,
  useComments,
  useDeleteComment,
  useEditComment,
  usePostComment,
} from './comments-api';
import { LoadMore } from './LoadMore';
import {
  Avatar,
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Skeleton,
  useToast,
} from '../../components/ui';
import { ApiError } from '../../lib/api-client';
import type { Comment, ProjectRole, User } from '../../lib/api-types';
import { cn } from '../../lib/utils';
import { can } from '../projects/permissions';

/** Drafts survive switching between tasks while the drawer stays open. */
const drafts = new Map<string, string>();

const relative = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
function timeAgo(iso: string, now = Date.now()): string {
  const seconds = Math.round((new Date(iso).getTime() - now) / 1000);
  const units: [Intl.RelativeTimeFormatUnit, number][] = [
    ['day', 86_400],
    ['hour', 3_600],
    ['minute', 60],
  ];
  for (const [unit, size] of units) {
    if (Math.abs(seconds) >= size) return relative.format(Math.round(seconds / size), unit);
  }
  return relative.format(seconds, 'second');
}

interface Pending {
  key: string;
  body: string;
  failed: boolean;
  requestId?: string | undefined;
}

export interface TaskCommentsProps {
  taskId: string;
  projectId: string;
  role: ProjectRole | undefined;
  user: User | null;
}

export function TaskComments({ taskId, projectId, role, user }: TaskCommentsProps) {
  const { showToast } = useToast();
  const comments = useComments(taskId);
  const post = usePostComment(taskId, projectId);
  const edit = useEditComment(taskId);
  const remove = useDeleteComment(taskId, projectId);

  const [draft, setDraftState] = useState(() => drafts.get(taskId) ?? '');
  const setDraft = (value: string) => {
    drafts.set(taskId, value);
    setDraftState(value);
  };
  const [pending, setPending] = useState<Pending[]>([]);
  const [editing, setEditing] = useState<{ id: string; body: string } | null>(null);
  const [deleting, setDeleting] = useState<Comment | null>(null);

  const ctx = (comment: Comment) => ({ authorId: comment.author.id, currentUserId: user?.id });
  const canPost = role ? can(role, 'comment:create') : false;
  const blank = draft.trim().length === 0;
  const remaining = COMMENT_MAX_LENGTH - draft.length;

  /**
   * Optimistic post: the comment shows at once as "sending". On success the server's version takes
   * its place; on failure it stays — text and all — with a retry, so nothing typed is ever lost.
   */
  const send = (body: string, key: string = crypto.randomUUID()) => {
    setPending((list) => [...list.filter((p) => p.key !== key), { key, body, failed: false }]);
    post.mutate(body, {
      onSuccess: () => setPending((list) => list.filter((p) => p.key !== key)),
      onError: (error) =>
        setPending((list) =>
          list.map((p) =>
            p.key === key
              ? {
                  ...p,
                  failed: true,
                  requestId: error instanceof ApiError ? error.requestId : undefined,
                }
              : p,
          ),
        ),
    });
  };

  const submit = () => {
    // Whitespace-only is rejected here, matching the API's constraint, before any request.
    if (blank) return;
    send(draft.trim());
    setDraft('');
  };

  const saveEdit = () => {
    if (!editing) return;
    const body = editing.body.trim();
    if (!body) return;
    edit.mutate(
      { id: editing.id, body },
      {
        onSuccess: () => setEditing(null),
        onError: (error) =>
          showToast({
            type: 'error',
            title: 'Could not save the comment',
            description: error instanceof ApiError ? error.message : 'Network error',
            requestId: error instanceof ApiError ? error.requestId : undefined,
          }),
      },
    );
  };

  const loaded = comments.data?.pages.flatMap((page) => page.data) ?? [];

  return (
    <section aria-labelledby="comments-heading" className="border-t border-border pt-4">
      <h3 id="comments-heading" className="text-sm font-semibold text-fg">
        Comments
      </h3>

      {comments.isPending && (
        <div className="mt-3 flex flex-col gap-2" aria-busy="true">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      )}
      {comments.isError && (
        <p role="alert" className="mt-3 text-sm text-danger">
          Could not load comments.
          {comments.error instanceof ApiError && ` Request ${comments.error.requestId}.`}
        </p>
      )}

      <ol className="mt-3 flex flex-col gap-3">
        {loaded.map((comment) => (
          <li
            key={comment.id}
            className="flex gap-3"
            aria-label={`Comment by ${comment.author.name}`}
          >
            <Avatar name={comment.author.name} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="text-xs text-fg-muted">
                <span className="font-medium text-fg">{comment.author.name}</span>{' '}
                <time
                  dateTime={comment.createdAt}
                  title={new Date(comment.createdAt).toLocaleString()}
                >
                  {timeAgo(comment.createdAt)}
                </time>
                {comment.editedAt && (
                  <span title={`Edited ${new Date(comment.editedAt).toLocaleString()}`}>
                    {' '}
                    · edited
                  </span>
                )}
              </p>

              {editing?.id === comment.id ? (
                <div className="mt-1 flex flex-col gap-2">
                  <textarea
                    aria-label="Edit comment"
                    value={editing.body}
                    maxLength={COMMENT_MAX_LENGTH}
                    onChange={(event) => setEditing({ id: comment.id, body: event.target.value })}
                    className="min-h-20 w-full rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
                  />
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      loading={edit.isPending}
                      disabled={!editing.body.trim()}
                      onClick={saveEdit}
                    >
                      Save
                    </Button>
                    {/* Cancel restores the original: the draft edit is simply dropped. */}
                    <Button size="sm" variant="ghost" onClick={() => setEditing(null)}>
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                // Plain text, escaped by React. The API stores exactly what was typed; it is never
                // rendered as HTML.
                <p className="mt-0.5 whitespace-pre-wrap break-words text-sm text-fg">
                  {comment.body}
                </p>
              )}

              {editing?.id !== comment.id && role && (
                <div className="mt-1 flex gap-3 text-xs">
                  {can(role, 'comment:edit', ctx(comment)) && (
                    <button
                      type="button"
                      className="text-fg-muted hover:text-fg"
                      onClick={() => setEditing({ id: comment.id, body: comment.body })}
                    >
                      Edit
                    </button>
                  )}
                  {can(role, 'comment:delete', ctx(comment)) && (
                    <button
                      type="button"
                      className="text-fg-muted hover:text-danger"
                      onClick={() => setDeleting(comment)}
                    >
                      Delete
                    </button>
                  )}
                </div>
              )}
            </div>
          </li>
        ))}

        {pending.map((item) => (
          <li
            key={item.key}
            className={cn('flex gap-3', !item.failed && 'opacity-60')}
            aria-label={item.failed ? 'Comment not posted' : 'Comment sending'}
          >
            <Avatar name={user?.name ?? ''} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="whitespace-pre-wrap break-words text-sm text-fg">{item.body}</p>
              {item.failed ? (
                <p
                  role="alert"
                  className="mt-1 flex flex-wrap items-center gap-2 text-xs text-danger"
                >
                  <AlertCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  Not posted{item.requestId && ` (request ${item.requestId})`}.
                  <button
                    type="button"
                    className="inline-flex items-center gap-1 underline"
                    onClick={() => send(item.body, item.key)}
                  >
                    <RotateCcw className="h-3 w-3" aria-hidden="true" />
                    Retry
                  </button>
                  <button
                    type="button"
                    className="underline"
                    onClick={() => {
                      setPending((list) => list.filter((p) => p.key !== item.key));
                      setDraft(item.body);
                    }}
                  >
                    Edit and resend
                  </button>
                </p>
              ) : (
                <p className="mt-1 text-xs text-fg-muted">Sending…</p>
              )}
            </div>
          </li>
        ))}
      </ol>

      <LoadMore
        hasNextPage={comments.hasNextPage}
        isFetchingNextPage={comments.isFetchingNextPage}
        fetchNextPage={comments.fetchNextPage}
        label="Load more comments"
      />

      {canPost ? (
        <form
          className="mt-4 flex flex-col gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <label htmlFor={`composer-${taskId}`} className="sr-only">
            Add a comment
          </label>
          <textarea
            id={`composer-${taskId}`}
            value={draft}
            maxLength={COMMENT_MAX_LENGTH}
            placeholder="Add a comment — Ctrl/⌘+Enter to post"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                event.preventDefault();
                submit();
              }
            }}
            className="min-h-20 w-full rounded-md border border-border bg-surface px-2 py-1.5 text-sm"
          />
          <div className="flex items-center justify-between">
            <span
              aria-live="polite"
              className={cn('text-xs', remaining < 100 ? 'text-danger' : 'text-fg-muted')}
            >
              {remaining <= 500 ? `${remaining} characters left` : ''}
            </span>
            <Button type="submit" size="sm" disabled={blank}>
              Post comment
            </Button>
          </div>
        </form>
      ) : (
        <p className="mt-4 text-xs text-fg-muted">Viewers can read comments but not post.</p>
      )}

      <Dialog open={deleting !== null} onOpenChange={(open) => !open && setDeleting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this comment?</DialogTitle>
            <DialogDescription>It will be removed permanently.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDeleting(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              loading={remove.isPending}
              onClick={() =>
                deleting &&
                remove.mutate(deleting.id, {
                  onSuccess: () => setDeleting(null),
                  onError: (error) =>
                    showToast({
                      type: 'error',
                      title: 'Could not delete the comment',
                      description: error instanceof ApiError ? error.message : 'Network error',
                      requestId: error instanceof ApiError ? error.requestId : undefined,
                    }),
                })
              }
            >
              Delete comment
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </section>
  );
}
