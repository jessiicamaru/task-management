import { Crown } from 'lucide-react';
import type { ReactNode } from 'react';
import { useNavigate } from 'react-router';

import { messageOf, type OpenProps } from './ProjectDialogs';
import {
  useDeleteProject,
  useLeaveProject,
  useRemoveMember,
  useTransferOwnership,
} from './projects-api';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  useToast,
} from '../../components/ui';
import { ApiError } from '../../lib/api-client';
import type { ProjectDetail, ProjectMember } from '../../lib/api-types';

/*
 * The project page's confirmations: remove a member, transfer ownership, leave, delete. One shape
 * (ConfirmDialog); each owns its mutation and the toast that reports the result.
 */

interface ConfirmDialogProps extends OpenProps {
  title: ReactNode;
  titleClassName?: string;
  children: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  disabled?: boolean;
  pending: boolean;
  onConfirm: () => void;
}

function ConfirmDialog({
  open,
  onOpenChange,
  title,
  titleClassName,
  children,
  confirmLabel,
  destructive = false,
  disabled = false,
  pending,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className={titleClassName}>{title}</DialogTitle>
          <DialogDescription>{children}</DialogDescription>
        </DialogHeader>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            variant={destructive ? 'destructive' : 'primary'}
            disabled={disabled}
            onClick={onConfirm}
            loading={pending}
          >
            {confirmLabel}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const LAST_OWNER_REMOVE =
  'Cannot remove the last owner. Transfer ownership to another member first.';
const LAST_OWNER_LEAVE =
  'You cannot leave as the last owner of the project. Please transfer ownership to another member first.';

/** `member` set means open; closing clears it. */
interface MemberDialogProps {
  projectId: string;
  member: ProjectMember | null;
  onClose: () => void;
}

export function RemoveMemberDialog({ projectId, member, onClose }: MemberDialogProps) {
  const { showToast } = useToast();
  const removeMember = useRemoveMember(projectId);

  const confirm = async () => {
    if (!member) return;
    try {
      await removeMember.mutateAsync(member.id);
      showToast({
        type: 'success',
        title: 'Member removed',
        description: `${member.name} was removed from the project.`,
      });
      onClose();
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Could not remove member',
        description:
          err instanceof ApiError && err.code === 'last_owner'
            ? LAST_OWNER_REMOVE
            : messageOf(err, 'Failed to remove member.'),
      });
    }
  };

  return (
    <ConfirmDialog
      open={Boolean(member)}
      onOpenChange={(open) => !open && onClose()}
      title="Remove Member"
      titleClassName="text-danger"
      confirmLabel="Remove Member"
      destructive
      pending={removeMember.isPending}
      onConfirm={() => void confirm()}
    >
      Are you sure you want to remove <strong className="text-fg">{member?.name}</strong> from this
      project?
      <br />
      They will immediately lose access to all tasks and project resources.
    </ConfirmDialog>
  );
}

export function TransferOwnershipDialog({ projectId, member, onClose }: MemberDialogProps) {
  const { showToast } = useToast();
  const transferOwnership = useTransferOwnership(projectId);

  const confirm = async () => {
    if (!member) return;
    try {
      await transferOwnership.mutateAsync(member.id);
      showToast({
        type: 'success',
        title: 'Ownership transferred',
        description: `${member.name} is now the project owner. Your role has been changed to admin.`,
      });
      onClose();
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Could not transfer ownership',
        description: messageOf(err, 'Transfer failed'),
      });
    }
  };

  return (
    <ConfirmDialog
      open={Boolean(member)}
      onOpenChange={(open) => !open && onClose()}
      title={
        <>
          <Crown className="h-5 w-5" />
          Transfer Ownership
        </>
      }
      titleClassName="text-accent flex items-center gap-2"
      confirmLabel="Confirm Transfer"
      pending={transferOwnership.isPending}
      onConfirm={() => void confirm()}
    >
      Are you sure you want to transfer ownership of this project to{' '}
      <strong className="text-fg">{member?.name}</strong>?
      <br />
      <span className="block mt-2 font-medium text-warning">
        Important: You will become an Admin and will no longer have owner privileges. You will not
        be able to undo this action alone.
      </span>
    </ConfirmDialog>
  );
}

export function LeaveProjectDialog({
  project,
  isLastOwner,
  open,
  onOpenChange,
}: OpenProps & { project: ProjectDetail; isLastOwner: boolean }) {
  const { showToast } = useToast();
  const navigate = useNavigate();
  const leaveProject = useLeaveProject(project.id);

  const confirm = async () => {
    try {
      await leaveProject.mutateAsync();
      showToast({
        type: 'success',
        title: 'Left project',
        description: `You have left ${project.name}.`,
      });
      void navigate('/projects');
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Could not leave project',
        description:
          err instanceof ApiError && err.code === 'last_owner'
            ? LAST_OWNER_LEAVE
            : messageOf(err, 'Failed to leave project.'),
      });
    }
  };

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Leave Project"
      confirmLabel="Leave Project"
      destructive
      disabled={isLastOwner}
      pending={leaveProject.isPending}
      onConfirm={() => void confirm()}
    >
      {isLastOwner ? (
        <span className="text-danger">
          You are the only owner of this project. You must transfer ownership to another member
          before leaving.
        </span>
      ) : (
        <>
          Are you sure you want to leave <strong className="text-fg">{project.name}</strong>? You
          will lose access to this project.
        </>
      )}
    </ConfirmDialog>
  );
}

export function DeleteProjectDialog({
  project,
  open,
  onOpenChange,
}: OpenProps & { project: ProjectDetail }) {
  const { showToast } = useToast();
  const navigate = useNavigate();
  const deleteProject = useDeleteProject();

  const confirm = async () => {
    try {
      await deleteProject.mutateAsync(project.id);
      showToast({
        type: 'success',
        title: 'Project deleted',
        description: `Project "${project.name}" was permanently deleted.`,
      });
      void navigate('/projects');
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Could not delete project',
        description: messageOf(err, 'Delete failed'),
      });
    }
  };

  return (
    <ConfirmDialog
      open={open}
      onOpenChange={onOpenChange}
      title="Delete Project"
      titleClassName="text-danger"
      confirmLabel="Delete Project Permanently"
      destructive
      pending={deleteProject.isPending}
      onConfirm={() => void confirm()}
    >
      Are you sure you want to delete <strong className="text-fg">{project.name}</strong>?
      <br />
      <span className="text-danger font-medium block mt-2">
        Warning: Deleting this project will permanently remove all tasks, comments, and member
        associations. This action cannot be reversed.
      </span>
    </ConfirmDialog>
  );
}
