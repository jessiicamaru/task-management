import type {
  Comment,
  ProjectDetail,
  ProjectMember,
  ProjectRole,
  Task,
  User,
} from '../../lib/api-types';

/*
 * Response fixtures in the API's real shapes (server/openapi.json, #32), typed against
 * src/lib/api-types.ts — itself checked against the OpenAPI document by tasks-logic.test.ts. A
 * change to the contract is an edit here, and the compiler points at every fixture it breaks.
 */

const AT = '2026-11-02T12:00:00.000Z';

export function makeUser(overrides: Partial<User> = {}): User {
  return {
    id: 'usr_ada',
    email: 'ada@example.com',
    name: 'Ada Lovelace',
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

export function makeMember(
  role: ProjectRole,
  overrides: Partial<ProjectMember> = {},
): ProjectMember {
  return {
    id: `usr_${role}`,
    name: `${role[0]!.toUpperCase()}${role.slice(1)} Person`,
    email: `${role}@example.com`,
    role,
    joinedAt: AT,
    ...overrides,
  };
}

export function makeProjectDetail(overrides: Partial<ProjectDetail> = {}): ProjectDetail {
  return {
    id: 'prj_1',
    name: 'Apollo',
    description: 'Ship it',
    ownerId: 'usr_owner',
    role: 'owner',
    memberCount: 4,
    taskCounts: { todo: 1, inProgress: 0, done: 0, archived: 0, total: 1 },
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

export function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'tsk_1',
    projectId: 'prj_1',
    title: 'Write the docs',
    description: null,
    status: 'todo',
    priority: 'medium',
    dueDate: null,
    completedAt: null,
    assignee: null,
    createdBy: { id: 'usr_owner', name: 'Owner Person' },
    commentCount: 0,
    createdAt: AT,
    updatedAt: AT,
    ...overrides,
  };
}

export function makeComment(overrides: Partial<Comment> = {}): Comment {
  return {
    id: 'cmt_1',
    taskId: 'tsk_1',
    body: 'Looks good',
    author: { id: 'usr_owner', name: 'Owner Person' },
    createdAt: AT,
    updatedAt: AT,
    editedAt: null,
    ...overrides,
  };
}
