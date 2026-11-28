import { ArrowLeft, Edit2, LogOut, Trash2, Users } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router';

import { MemberTable } from './MemberTable';
import { can } from './permissions';
import {
  DeleteProjectDialog,
  LeaveProjectDialog,
  RemoveMemberDialog,
  TransferOwnershipDialog,
} from './ProjectConfirmDialogs';
import { AddMemberDialog, EditProjectDialog } from './ProjectDialogs';
import { useProject, useProjectMembers } from './projects-api';
import { ApiErrorView, Badge, Button, DelayedLoading, Skeleton } from '../../components/ui';
import type { ProjectDetail, ProjectMember, ProjectRole } from '../../lib/api-types';
import { useAuth } from '../auth/session';

type Tab = 'overview' | 'members';
type OpenDialog = 'edit' | 'add-member' | 'leave' | 'delete' | null;

/**
 * One project: its header and actions, an overview, and the member table. The dialogs and the
 * member table live in their own files (ProjectDialogs.tsx, ProjectConfirmDialogs.tsx,
 * MemberTable.tsx); this page decides
 * which is open.
 */
export function ProjectDetailPage() {
  const { projectId } = useParams<{ projectId: string }>();
  const { user: currentUser } = useAuth();

  const [activeTab, setActiveTab] = useState<Tab>('overview');
  const [openDialog, setOpenDialog] = useState<OpenDialog>(null);
  const [memberToRemove, setMemberToRemove] = useState<ProjectMember | null>(null);
  const [memberToTransfer, setMemberToTransfer] = useState<ProjectMember | null>(null);

  const {
    data: project,
    isLoading: isProjectLoading,
    isError: isProjectError,
    error: projectError,
  } = useProject(projectId);
  const { data: members = [], isLoading: isMembersLoading } = useProjectMembers(projectId);

  if (isProjectLoading) return <ProjectSkeleton />;

  if (isProjectError || !project) {
    return (
      <div className="flex flex-col gap-4">
        <ApiErrorView error={projectError} onRetry={() => window.location.reload()} />
        <Link
          to="/projects"
          className="inline-flex items-center gap-2 text-sm text-fg-muted hover:text-fg"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to projects
        </Link>
      </div>
    );
  }

  const callerRole: ProjectRole = project.role ?? 'viewer';
  const ownerCount = members.filter((m) => m.role === 'owner').length;
  const isCallerLastOwner = callerRole === 'owner' && ownerCount <= 1;
  const dialogProps = (name: Exclude<OpenDialog, null>) => ({
    open: openDialog === name,
    onOpenChange: (open: boolean) => setOpenDialog(open ? name : null),
  });

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/projects"
          className="inline-flex items-center text-sm font-medium text-fg-muted hover:text-fg focus:outline-none"
        >
          <ArrowLeft className="h-4 w-4 mr-1.5" />
          Back to Projects
        </Link>
      </div>

      <ProjectHeader
        project={project}
        callerRole={callerRole}
        isCallerLastOwner={isCallerLastOwner}
        onOpen={setOpenDialog}
      />

      <div className="border-b border-border">
        <nav className="flex space-x-6" aria-label="Tabs">
          <TabButton active={activeTab === 'overview'} onClick={() => setActiveTab('overview')}>
            Overview
          </TabButton>
          <TabButton active={activeTab === 'members'} onClick={() => setActiveTab('members')}>
            <Users className="h-4 w-4" />
            Members ({members.length})
          </TabButton>
        </nav>
      </div>

      {activeTab === 'overview' && (
        <ProjectOverview project={project} memberCount={members.length} />
      )}

      {activeTab === 'members' && (
        <MemberTable
          projectId={project.id}
          members={members}
          isLoading={isMembersLoading}
          callerRole={callerRole}
          currentUserId={currentUser?.id}
          onAdd={() => setOpenDialog('add-member')}
          onTransfer={setMemberToTransfer}
          onRemove={setMemberToRemove}
        />
      )}

      <EditProjectDialog project={project} {...dialogProps('edit')} />
      <AddMemberDialog
        projectId={project.id}
        callerRole={callerRole}
        {...dialogProps('add-member')}
      />
      <RemoveMemberDialog
        projectId={project.id}
        member={memberToRemove}
        onClose={() => setMemberToRemove(null)}
      />
      <LeaveProjectDialog
        project={project}
        isLastOwner={isCallerLastOwner}
        {...dialogProps('leave')}
      />
      <TransferOwnershipDialog
        projectId={project.id}
        member={memberToTransfer}
        onClose={() => setMemberToTransfer(null)}
      />
      <DeleteProjectDialog project={project} {...dialogProps('delete')} />
    </div>
  );
}

function ProjectSkeleton() {
  return (
    <DelayedLoading active>
      <div className="space-y-6">
        <Skeleton className="h-6 w-32" />
        <div className="rounded-lg border border-border bg-surface p-6 space-y-4">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-4 w-96" />
        </div>
      </div>
    </DelayedLoading>
  );
}

function ProjectHeader({
  project,
  callerRole,
  isCallerLastOwner,
  onOpen,
}: {
  project: ProjectDetail;
  callerRole: ProjectRole;
  isCallerLastOwner: boolean;
  onOpen: (dialog: OpenDialog) => void;
}) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 rounded-lg border border-border bg-surface p-6 shadow-xs">
      <div className="space-y-2">
        <div className="flex items-center gap-3">
          <h1 className="text-2xl font-bold tracking-tight text-fg">{project.name}</h1>
          <Badge variant={project.role === 'owner' ? 'default' : 'secondary'}>{project.role}</Badge>
        </div>
        <p className="text-sm text-fg-muted max-w-2xl">
          {project.description || 'No description provided.'}
        </p>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        {can(callerRole, 'project:edit') && (
          <Button variant="outline" size="sm" onClick={() => onOpen('edit')}>
            <Edit2 className="h-4 w-4 mr-1.5" />
            Edit
          </Button>
        )}

        {can(callerRole, 'member:leave', { isLastOwner: isCallerLastOwner }) && (
          <Button
            variant="outline"
            size="sm"
            className="text-danger hover:bg-danger/10"
            onClick={() => onOpen('leave')}
          >
            <LogOut className="h-4 w-4 mr-1.5" />
            Leave
          </Button>
        )}

        {can(callerRole, 'project:delete') && (
          <Button variant="destructive" size="sm" onClick={() => onOpen('delete')}>
            <Trash2 className="h-4 w-4 mr-1.5" />
            Delete Project
          </Button>
        )}
      </div>
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`py-3 text-sm font-medium border-b-2 -mb-px transition-colors flex items-center gap-2 ${
        active
          ? 'border-accent text-accent font-semibold'
          : 'border-transparent text-fg-muted hover:text-fg'
      }`}
    >
      {children}
    </button>
  );
}

function ProjectOverview({
  project,
  memberCount,
}: {
  project: ProjectDetail;
  memberCount: number;
}) {
  const counts = project.taskCounts;
  const stats = [
    { label: 'Total Members', value: project.memberCount ?? memberCount, className: 'text-fg' },
    {
      label: 'Open Tasks',
      value: (counts?.todo ?? 0) + (counts?.inProgress ?? 0),
      className: 'text-fg',
    },
    { label: 'Completed Tasks', value: counts?.done ?? 0, className: 'text-success' },
    { label: 'Total Tasks', value: counts?.total ?? 0, className: 'text-fg' },
  ];

  return (
    <>
      <div className="flex justify-end">
        <Link
          to={`/projects/${project.id}/tasks`}
          className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 text-sm font-medium text-accent-fg hover:opacity-90"
        >
          Open task board
        </Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {stats.map(({ label, value, className }) => (
          <div key={label} className="rounded-lg border border-border bg-surface p-5">
            <span className="text-xs font-medium text-fg-muted uppercase tracking-wider">
              {label}
            </span>
            <p className={`text-2xl font-bold mt-2 ${className}`}>{value}</p>
          </div>
        ))}
      </div>
    </>
  );
}
