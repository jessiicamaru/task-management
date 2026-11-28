import { zodResolver } from '@hookform/resolvers/zod';
import { Mail } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';

import { useAddMember, useUpdateProject } from './projects-api';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Select,
  Textarea,
  useToast,
} from '../../components/ui';
import { ApiError } from '../../lib/api-client';
import type { ProjectDetail, ProjectRole } from '../../lib/api-types';

/*
 * The project page's form dialogs: edit the project, add a member. Each owns its form, its mutation
 * and the toast that reports the result; the page only decides which one is open. Confirmations
 * (remove, leave, transfer, delete) are in ProjectConfirmDialogs.tsx.
 */

export const messageOf = (err: unknown, fallback: string) =>
  err instanceof ApiError ? err.message : fallback;

// ── Edit ────────────────────────────────────────────────────────────────────────────────────────

const editProjectSchema = z.object({
  name: z.string().trim().min(1, 'Project name is required').max(100),
  description: z.string().trim().max(1000).optional(),
});
type EditProjectFormData = z.infer<typeof editProjectSchema>;

export interface OpenProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function EditProjectDialog({
  project,
  open,
  onOpenChange,
}: OpenProps & { project: ProjectDetail }) {
  const { showToast } = useToast();
  const updateProject = useUpdateProject(project.id);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<EditProjectFormData>({
    resolver: zodResolver(editProjectSchema),
    values: { name: project.name, description: project.description ?? '' },
  });

  // Opening the dialog starts from the saved values, not from an abandoned edit.
  useEffect(() => {
    if (open) reset({ name: project.name, description: project.description ?? '' });
  }, [open, project.name, project.description, reset]);

  const save = async (formData: EditProjectFormData) => {
    try {
      await updateProject.mutateAsync({
        name: formData.name,
        description: formData.description || null,
      });
      onOpenChange(false);
      showToast({
        type: 'success',
        title: 'Project updated',
        description: 'Changes have been saved successfully.',
      });
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Could not update project',
        description: messageOf(err, 'Update failed'),
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit Project</DialogTitle>
          <DialogDescription>Update the name and description of your project.</DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(e) => {
            void handleSubmit(save)(e);
          }}
          className="space-y-4"
        >
          <Input label="Project Name" error={errors.name?.message} {...register('name')} />
          <Textarea
            label="Description"
            rows={3}
            error={errors.description?.message}
            {...register('description')}
          />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={updateProject.isPending}>
              Save Changes
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Add a member ────────────────────────────────────────────────────────────────────────────────

const addMemberSchema = z.object({
  email: z.string().trim().toLowerCase().email('Valid email is required'),
  role: z.enum(['admin', 'member', 'viewer']),
});
type AddMemberFormData = z.infer<typeof addMemberSchema>;
type GrantableRole = AddMemberFormData['role'];

const ROLE_OPTIONS: { value: GrantableRole; label: string }[] = [
  { value: 'viewer', label: 'Viewer - Read-only access' },
  { value: 'member', label: 'Member - Can create and manage tasks' },
  { value: 'admin', label: 'Admin - Can manage tasks and members' },
];

const ADD_MEMBER_ERRORS: Record<string, string> = {
  user_not_found: 'No user account exists with this email address.',
  member_already_exists: 'This user is already a member of the project.',
};

export function AddMemberDialog({
  projectId,
  callerRole,
  open,
  onOpenChange,
}: OpenProps & { projectId: string; callerRole: ProjectRole }) {
  const { showToast } = useToast();
  const addMember = useAddMember(projectId);
  const [selectedRole, setSelectedRole] = useState<GrantableRole>('member');
  const {
    register,
    handleSubmit,
    reset,
    setValue,
    formState: { errors },
  } = useForm<AddMemberFormData>({
    resolver: zodResolver(addMemberSchema),
    defaultValues: { email: '', role: 'member' },
  });

  const submit = async (formData: AddMemberFormData) => {
    try {
      await addMember.mutateAsync({ email: formData.email, role: selectedRole });
      onOpenChange(false);
      reset();
      setSelectedRole('member');
      showToast({
        type: 'success',
        title: 'Member added',
        description: `${formData.email} was added as ${selectedRole}.`,
      });
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Could not add member',
        description:
          err instanceof ApiError
            ? (ADD_MEMBER_ERRORS[err.code] ?? err.message)
            : 'Failed to add member.',
      });
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add Team Member</DialogTitle>
          <DialogDescription>
            Invite an existing user to collaborate on this project by entering their email address.
          </DialogDescription>
        </DialogHeader>

        <form
          onSubmit={(e) => {
            void handleSubmit(submit)(e);
          }}
          className="space-y-4"
        >
          <Input
            label="Email Address"
            type="email"
            placeholder="colleague@example.com"
            error={errors.email?.message}
            {...register('email')}
          />

          <Select
            label="Role"
            value={selectedRole}
            onValueChange={(value) => {
              const nextRole = value as GrantableRole;
              setSelectedRole(nextRole);
              setValue('role', nextRole);
            }}
            // An admin can grant member and viewer only (#27).
            options={
              callerRole === 'owner'
                ? ROLE_OPTIONS
                : ROLE_OPTIONS.filter((option) => option.value !== 'admin')
            }
          />

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={addMember.isPending}>
              <Mail className="h-4 w-4 mr-2" />
              Add Member
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
