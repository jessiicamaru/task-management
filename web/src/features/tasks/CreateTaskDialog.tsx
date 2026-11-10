import { zodResolver } from '@hookform/resolvers/zod';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { useCreateTask } from './tasks-api';
import { STATUS_LABELS } from './transitions';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  useToast,
} from '../../components/ui';
import { ApiError, toFormErrors } from '../../lib/api-client';
import type { TaskStatus } from '../../lib/api-types';

const schema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200),
  priority: z.enum(['low', 'medium', 'high', 'urgent']),
  dueDate: z.string().optional(),
});
type FormData = z.infer<typeof schema>;

export interface CreateTaskDialogProps {
  projectId: string;
  /** The column the dialog was opened from; null when closed. */
  status: TaskStatus | null;
  onClose: () => void;
}

export function CreateTaskDialog({ projectId, status, onClose }: CreateTaskDialogProps) {
  const create = useCreateTask(projectId);
  const { showToast } = useToast();
  const {
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: { title: '', priority: 'medium', dueDate: '' },
  });

  const close = () => {
    reset();
    onClose();
  };

  const submit = handleSubmit(async (data) => {
    if (!status) return;
    try {
      await create.mutateAsync({
        title: data.title,
        priority: data.priority,
        // A local calendar day becomes the end of that day in the viewer's timezone.
        dueDate: data.dueDate ? new Date(`${data.dueDate}T23:59:59`).toISOString() : null,
        status,
      });
      showToast({ type: 'success', title: 'Task created' });
      close();
    } catch (error) {
      if (toFormErrors(error, setError)) return;
      showToast({
        type: 'error',
        title: 'Could not create the task',
        description: error instanceof ApiError ? error.message : 'Network error',
        requestId: error instanceof ApiError ? error.requestId : undefined,
      });
    }
  });

  return (
    <Dialog open={status !== null} onOpenChange={(open) => !open && close()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>New task</DialogTitle>
          <DialogDescription>
            Created in <strong>{status ? STATUS_LABELS[status] : ''}</strong>.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
          <Input label="Title" {...register('title')} error={errors.title?.message} />
          <label className="flex flex-col gap-1 text-sm font-medium text-fg">
            Priority
            <select
              className="rounded-md border border-border bg-surface px-3 py-2 text-sm"
              {...register('priority')}
            >
              <option value="low">Low</option>
              <option value="medium">Medium</option>
              <option value="high">High</option>
              <option value="urgent">Urgent</option>
            </select>
          </label>
          <Input label="Due date" type="date" {...register('dueDate')} />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              Cancel
            </Button>
            <Button type="submit" loading={create.isPending}>
              Create task
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
