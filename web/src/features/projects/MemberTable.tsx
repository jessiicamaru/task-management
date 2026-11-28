import { Crown, MoreVertical, Plus, Shield, UserMinus, Users } from 'lucide-react';

import { can } from './permissions';
import { useUpdateMemberRole } from './projects-api';
import {
  Avatar,
  Badge,
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  useToast,
} from '../../components/ui';
import { ApiError } from '../../lib/api-client';
import type { ProjectMember, ProjectRole } from '../../lib/api-types';

interface MemberTableProps {
  projectId: string;
  members: ProjectMember[];
  isLoading: boolean;
  callerRole: ProjectRole;
  currentUserId: string | undefined;
  onAdd: () => void;
  onTransfer: (member: ProjectMember) => void;
  onRemove: (member: ProjectMember) => void;
}

/** The Members tab: who is in the project, and what the caller may do to each of them. */
export function MemberTable({
  projectId,
  members,
  isLoading,
  callerRole,
  currentUserId,
  onAdd,
  onTransfer,
  onRemove,
}: MemberTableProps) {
  const ownerCount = members.filter((m) => m.role === 'owner').length;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-fg">Project Collaborators</h2>
        {can(callerRole, 'member:add') && (
          <Button size="sm" onClick={onAdd}>
            <Plus className="h-4 w-4 mr-1.5" />
            Add Member
          </Button>
        )}
      </div>

      <div className="rounded-lg border border-border bg-surface overflow-hidden">
        <table className="w-full text-left text-sm">
          <thead className="bg-surface-muted border-b border-border text-xs uppercase text-fg-muted">
            <tr>
              <th scope="col" className="px-6 py-3 font-medium">
                User
              </th>
              <th scope="col" className="px-6 py-3 font-medium">
                Email
              </th>
              <th scope="col" className="px-6 py-3 font-medium">
                Role
              </th>
              <th scope="col" className="px-6 py-3 font-medium">
                Joined
              </th>
              <th scope="col" className="px-6 py-3 font-medium text-right">
                Actions
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {isLoading ? (
              <MessageRow text="Loading members..." />
            ) : members.length === 0 ? (
              <MessageRow text="No members in this project." />
            ) : (
              members.map((member) => (
                <MemberRow
                  key={member.id}
                  projectId={projectId}
                  member={member}
                  callerRole={callerRole}
                  currentUserId={currentUserId}
                  isLastOwner={member.role === 'owner' && ownerCount <= 1}
                  onTransfer={onTransfer}
                  onRemove={onRemove}
                />
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function MessageRow({ text }: { text: string }) {
  return (
    <tr>
      <td colSpan={5} className="px-6 py-4 text-center text-fg-muted">
        {text}
      </td>
    </tr>
  );
}

const ROLE_BADGE = {
  owner: 'default',
  admin: 'secondary',
  member: 'outline',
  viewer: 'outline',
} as const;

interface MemberRowProps {
  projectId: string;
  member: ProjectMember;
  callerRole: ProjectRole;
  currentUserId: string | undefined;
  isLastOwner: boolean;
  onTransfer: (member: ProjectMember) => void;
  onRemove: (member: ProjectMember) => void;
}

function MemberRow({
  projectId,
  member,
  callerRole,
  currentUserId,
  isLastOwner,
  onTransfer,
  onRemove,
}: MemberRowProps) {
  return (
    <tr className="hover:bg-surface-hover/50 transition-colors">
      <td className="px-6 py-4 font-medium text-fg flex items-center gap-3">
        <Avatar name={member.name} size="sm" />
        <div>
          <span className="block font-medium">{member.name}</span>
          {member.id === currentUserId && <span className="text-xs text-fg-subtle">(you)</span>}
        </div>
      </td>
      <td className="px-6 py-4 text-fg-muted">{member.email}</td>
      <td className="px-6 py-4">
        <Badge variant={ROLE_BADGE[member.role]}>{member.role}</Badge>
      </td>
      <td className="px-6 py-4 text-fg-subtle text-xs">
        {new Date(member.joinedAt).toLocaleDateString()}
      </td>
      <td className="px-6 py-4 text-right">
        <MemberActions
          projectId={projectId}
          member={member}
          callerRole={callerRole}
          currentUserId={currentUserId}
          isLastOwner={isLastOwner}
          onTransfer={onTransfer}
          onRemove={onRemove}
        />
      </td>
    </tr>
  );
}

const ROLE_CHANGES = [
  { role: 'admin', label: 'Make Admin', icon: Shield },
  { role: 'member', label: 'Make Member', icon: Users },
  { role: 'viewer', label: 'Make Viewer', icon: null },
] as const;

/**
 * The row's menu. Each item is shown only when `can()` allows it — a usability affordance; the
 * server checks every request on its own (features/projects/member-table-gating.test.tsx).
 */
function MemberActions({
  projectId,
  member,
  callerRole,
  currentUserId,
  isLastOwner,
  onTransfer,
  onRemove,
}: MemberRowProps) {
  const { showToast } = useToast();
  const updateMemberRole = useUpdateMemberRole(projectId);
  const target = { targetUserId: member.id, targetRole: member.role, currentUserId };

  const changeRole = async (newRole: ProjectRole) => {
    try {
      await updateMemberRole.mutateAsync({ userId: member.id, role: newRole });
      showToast({
        type: 'success',
        title: 'Role updated',
        description: `${member.name}'s role was updated to ${newRole}.`,
      });
    } catch (err) {
      showToast({
        type: 'error',
        title: 'Could not update role',
        description: err instanceof ApiError ? err.message : 'Role update failed',
      });
    }
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="h-8 w-8 p-0">
          <MoreVertical className="h-4 w-4" />
          <span className="sr-only">Actions</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {ROLE_CHANGES.filter(
          ({ role }) =>
            member.role !== role &&
            can(callerRole, 'member:update_role', { ...target, newRole: role }),
        ).map(({ role, label, icon: Icon }) => (
          <DropdownMenuItem key={role} onClick={() => void changeRole(role)}>
            {Icon && <Icon className="h-4 w-4 mr-2" />}
            {label}
          </DropdownMenuItem>
        ))}

        {can(callerRole, 'project:transfer_ownership') && member.id !== currentUserId && (
          <DropdownMenuItem onClick={() => onTransfer(member)} className="text-accent">
            <Crown className="h-4 w-4 mr-2" />
            Transfer Ownership
          </DropdownMenuItem>
        )}

        {can(callerRole, 'member:remove', { ...target, isLastOwner }) && (
          <DropdownMenuItem
            onClick={() => onRemove(member)}
            className="text-danger focus:text-danger"
          >
            <UserMinus className="h-4 w-4 mr-2" />
            Remove from Project
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
