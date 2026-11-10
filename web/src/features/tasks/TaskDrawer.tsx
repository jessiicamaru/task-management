import * as DialogPrimitive from '@radix-ui/react-dialog';
import { AlertTriangle, Trash2, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';

import { formatDueDate } from './format';
import { TaskComments } from './TaskComments';
import { useDeleteTask, useTask, useUpdateTask, type TaskChange } from './tasks-api';
import { STATUS_LABELS, TASK_TRANSITIONS } from './transitions';
import {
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
import type { ProjectMember, Task, TaskPriority, TaskStatus } from '../../lib/api-types';
import { useAuth } from '../auth/session';
import { useProject, useProjectMembers } from '../projects/projects-api';

const PRIORITIES: TaskPriority[] = ['low', 'medium', 'high', 'urgent'];

const FIELD_LABELS: Record<TaskChange['field'], string> = {
  title: 'Title',
  description: 'Description',
  priority: 'Priority',
  dueDate: 'Due date',
  status: 'Status',
  assigneeId: 'Assignee',
};

/** `YYYY-MM-DD` in the viewer's timezone, for `<input type="date">`. */
function toDateInput(iso: string | null): string {
  if (!iso) return '';
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** The current server value of a field, as text for the conflict message. */
function describe(task: Task, field: TaskChange['field']): string {
  switch (field) {
    case 'status':
      return STATUS_LABELS[task.status];
    case 'assigneeId':
      return task.assignee?.name ?? 'Unassigned';
    case 'dueDate':
      return task.dueDate ? formatDueDate(task.dueDate) : 'No due date';
    case 'description':
      return task.description ?? 'No description';
    default:
      return String(task[field]);
  }
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[7rem_1fr] items-start gap-3 py-2">
      <span className="pt-1.5 text-sm text-fg-muted">{label}</span>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

const control =
  'w-full rounded-md border border-border bg-surface px-2 py-1.5 text-sm text-fg disabled:opacity-60';

/**
 * The task detail, as a route nested under the board (`/projects/:projectId/tasks/:taskId`): it is
 * linkable, and the back button closes it. A side drawer on wide screens, full screen on narrow.
 */
export function TaskDrawer() {
  const { projectId = '', taskId = '' } = useParams<{ projectId: string; taskId: string }>();
  const navigate = useNavigate();
  const { search } = useLocation();
  const { showToast } = useToast();

  const { user: currentUser } = useAuth();
  const project = useProject(projectId);
  const members = useProjectMembers(projectId);
  const taskQuery = useTask(taskId);
  const task = taskQuery.data;
  const update = useUpdateTask(task, members.data ?? []);
  const remove = useDeleteTask(projectId);

  const [conflict, setConflict] = useState<TaskChange | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editingDescription, setEditingDescription] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState<string | null>(null);

  const role = project.data?.role;
  const canEdit = role === 'owner' || role === 'admin' || role === 'member';

  // Closing returns to the board with its filters intact.
  const close = () => void navigate(`/projects/${projectId}/tasks${search}`);

  const save = (change: TaskChange) => {
    setConflict(null);
    update.mutate(change, {
      onError: (error) => {
        if (error instanceof ApiError && error.status === 409) {
          // Someone else changed the task: show what it is now and let the user reapply.
          setConflict(change);
          void taskQuery.refetch();
          return;
        }
        showToast({
          type: 'error',
          title: `Could not save ${FIELD_LABELS[change.field].toLowerCase()}`,
          description: error instanceof ApiError ? error.message : 'Network error',
          requestId: error instanceof ApiError ? error.requestId : undefined,
        });
      },
    });
  };

  const commitTitle = () => {
    if (!task || titleDraft === null) return;
    const title = titleDraft.trim();
    setTitleDraft(null);
    if (title && title !== task.title) save({ field: 'title', value: title });
  };

  const confirmAndDelete = () =>
    remove.mutate(taskId, {
      onSuccess: () => {
        setConfirmDelete(false);
        showToast({ type: 'success', title: 'Task deleted' });
        close();
      },
      onError: (error) =>
        showToast({
          type: 'error',
          title: 'Could not delete the task',
          description: error instanceof ApiError ? error.message : 'Network error',
          requestId: error instanceof ApiError ? error.requestId : undefined,
        }),
    });

  const assignable: ProjectMember[] = members.data ?? [];

  return (
    <DialogPrimitive.Root open onOpenChange={(open) => !open && close()}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-surface shadow-xl md:inset-y-0 md:left-auto md:right-0 md:w-[34rem] md:border-l md:border-border"
        >
          <div className="flex items-center justify-between border-b border-border px-5 py-3">
            <DialogPrimitive.Title className="text-sm font-medium text-fg-muted">
              Task
            </DialogPrimitive.Title>
            <DialogPrimitive.Close asChild>
              <Button variant="ghost" size="icon" aria-label="Close task">
                <X className="h-4 w-4" />
              </Button>
            </DialogPrimitive.Close>
          </div>

          {taskQuery.isPending && (
            <div className="flex flex-col gap-3 p-5" aria-busy="true">
              <Skeleton className="h-8 w-3/4" />
              <Skeleton className="h-24 w-full" />
              <Skeleton className="h-40 w-full" />
            </div>
          )}

          {taskQuery.isError && (
            <p role="alert" className="m-5 rounded-md bg-danger-muted p-3 text-sm text-danger">
              {taskQuery.error instanceof ApiError && taskQuery.error.status === 404
                ? 'This task does not exist.'
                : 'Could not load the task.'}
              {taskQuery.error instanceof ApiError && ` Request ${taskQuery.error.requestId}.`}
            </p>
          )}

          {task && (
            <div className="flex flex-col gap-4 p-5">
              {conflict && (
                <div
                  role="alert"
                  className="rounded-md border border-warning bg-warning-muted p-3 text-sm"
                >
                  <p className="flex items-center gap-2 font-medium text-warning-fg">
                    <AlertTriangle className="h-4 w-4" aria-hidden="true" />
                    This task changed while you were editing.
                  </p>
                  <p className="mt-1 text-fg">
                    {FIELD_LABELS[conflict.field]} is now{' '}
                    <strong>{describe(task, conflict.field)}</strong>. Your change was not applied.
                  </p>
                  <div className="mt-2 flex gap-2">
                    <Button size="sm" onClick={() => save(conflict)}>
                      Reapply my change
                    </Button>
                    <Button size="sm" variant="ghost" onClick={() => setConflict(null)}>
                      Keep theirs
                    </Button>
                  </div>
                </div>
              )}

              <label className="block">
                <span className="sr-only">Title</span>
                <input
                  value={titleDraft ?? task.title}
                  disabled={!canEdit}
                  onChange={(event) => setTitleDraft(event.target.value)}
                  onBlur={commitTitle}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') event.currentTarget.blur();
                    if (event.key === 'Escape') {
                      event.stopPropagation();
                      setTitleDraft(null);
                    }
                  }}
                  className="w-full rounded-md border border-transparent bg-transparent px-1 py-1 text-xl font-semibold text-fg hover:border-border focus:border-border"
                />
              </label>

              <div className="divide-y divide-border">
                <Field label="Status">
                  <select
                    aria-label="Status"
                    className={control}
                    disabled={!canEdit}
                    value={task.status}
                    onChange={(event) =>
                      save({ field: 'status', value: event.target.value as TaskStatus })
                    }
                  >
                    <option value={task.status}>{STATUS_LABELS[task.status]}</option>
                    {/* Only the transitions the server permits, from the shared table. */}
                    {TASK_TRANSITIONS[task.status].map((status) => (
                      <option key={status} value={status}>
                        {STATUS_LABELS[status]}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Priority">
                  <select
                    aria-label="Priority"
                    className={control}
                    disabled={!canEdit}
                    value={task.priority}
                    onChange={(event) =>
                      save({ field: 'priority', value: event.target.value as TaskPriority })
                    }
                  >
                    {PRIORITIES.map((p) => (
                      <option key={p} value={p}>
                        {p[0]!.toUpperCase() + p.slice(1)}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Assignee">
                  <select
                    aria-label="Assignee"
                    className={control}
                    disabled={!canEdit}
                    value={task.assignee?.id ?? ''}
                    onChange={(event) =>
                      save({ field: 'assigneeId', value: event.target.value || null })
                    }
                  >
                    {/* Project members only: assigning anyone else is a 422. */}
                    <option value="">Unassigned</option>
                    {assignable.map((member) => (
                      <option key={member.id} value={member.id}>
                        {member.name}
                      </option>
                    ))}
                  </select>
                </Field>

                <Field label="Due date">
                  <div className="flex items-center gap-2">
                    <input
                      type="date"
                      aria-label="Due date"
                      className={control}
                      disabled={!canEdit}
                      value={toDateInput(task.dueDate)}
                      onChange={(event) => {
                        const day = event.target.value;
                        if (day) {
                          save({
                            field: 'dueDate',
                            value: new Date(`${day}T23:59:59`).toISOString(),
                          });
                        }
                      }}
                    />
                    {canEdit && task.dueDate && (
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => save({ field: 'dueDate', value: null })}
                      >
                        Clear
                      </Button>
                    )}
                  </div>
                </Field>

                <Field label="Description">
                  {editingDescription === null ? (
                    <div className="flex flex-col items-start gap-2">
                      {/* Plain text, rendered escaped (React escapes; no HTML is ever injected). */}
                      <p className="whitespace-pre-wrap break-words text-sm text-fg">
                        {task.description ?? (
                          <span className="italic text-fg-muted">No description</span>
                        )}
                      </p>
                      {canEdit && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => setEditingDescription(task.description ?? '')}
                        >
                          Edit description
                        </Button>
                      )}
                    </div>
                  ) : (
                    <div className="flex flex-col gap-2">
                      <textarea
                        aria-label="Description"
                        className={`${control} min-h-32`}
                        maxLength={5000}
                        value={editingDescription}
                        onChange={(event) => setEditingDescription(event.target.value)}
                      />
                      <div className="flex gap-2">
                        <Button
                          size="sm"
                          onClick={() => {
                            const value = editingDescription.trim() || null;
                            setEditingDescription(null);
                            if (value !== task.description) save({ field: 'description', value });
                          }}
                        >
                          Save
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => setEditingDescription(null)}
                        >
                          Cancel
                        </Button>
                      </div>
                    </div>
                  )}
                </Field>

                <Field label="Created by">
                  <p className="pt-1.5 text-sm">{task.createdBy.name}</p>
                </Field>
                <Field label="Created">
                  <p className="pt-1.5 text-sm">{new Date(task.createdAt).toLocaleString()}</p>
                </Field>
                <Field label="Updated">
                  <p className="pt-1.5 text-sm">{new Date(task.updatedAt).toLocaleString()}</p>
                </Field>
                <Field label="Completed">
                  {/* Server-owned: set when the task reaches done, cleared when it leaves. */}
                  <p className="pt-1.5 text-sm" aria-label="Completed at">
                    {task.completedAt ? new Date(task.completedAt).toLocaleString() : '—'}
                  </p>
                </Field>
              </div>

              {update.isPending && (
                <p aria-live="polite" className="text-xs text-fg-muted">
                  Saving…
                </p>
              )}

              {canEdit && (
                <div className="border-t border-border pt-4">
                  <Button variant="destructive" onClick={() => setConfirmDelete(true)}>
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                    Delete task
                  </Button>
                </div>
              )}

              <TaskComments taskId={task.id} projectId={projectId} role={role} user={currentUser} />
            </div>
          )}

          <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Delete this task?</DialogTitle>
                <DialogDescription>
                  “{task?.title}” and all of its comments will be permanently deleted.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <Button variant="outline" onClick={() => setConfirmDelete(false)}>
                  Cancel
                </Button>
                <Button variant="destructive" loading={remove.isPending} onClick={confirmAndDelete}>
                  Delete task
                </Button>
              </DialogFooter>
            </DialogContent>
          </Dialog>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
