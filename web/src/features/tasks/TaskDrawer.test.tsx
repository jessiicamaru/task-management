import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TaskDrawer } from './TaskDrawer';
import { TasksBoardPage } from './TasksBoardPage';
import { Providers } from '../../app/providers';
import type { ProjectDetail, ProjectMember, Task } from '../../lib/api-types';
import { mockApi, type Route as MockRoute } from '../../test/api-mock';

const project: ProjectDetail = {
  id: 'p1',
  name: 'Apollo',
  description: null,
  ownerId: 'u1',
  role: 'member',
  memberCount: 2,
  taskCounts: { todo: 1, inProgress: 0, done: 0, archived: 0, total: 1 },
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
};

const members: ProjectMember[] = [
  {
    id: 'u1',
    name: 'Ada',
    email: 'ada@example.com',
    role: 'owner',
    joinedAt: '2026-11-01T00:00:00Z',
  },
  {
    id: 'u2',
    name: 'Grace',
    email: 'grace@example.com',
    role: 'member',
    joinedAt: '2026-11-01T00:00:00Z',
  },
];

const baseTask: Task = {
  id: 't1',
  projectId: 'p1',
  title: 'Write the docs',
  description: 'First draft',
  status: 'todo',
  priority: 'medium',
  dueDate: '2026-11-20T16:59:59.000Z',
  completedAt: null,
  assignee: null,
  createdBy: { id: 'u1', name: 'Ada' },
  commentCount: 0,
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
};

function api(task: Task, extra: MockRoute[] = []) {
  let current = task;
  let deleted = false;
  const handle = mockApi([
    ...extra,
    { path: /^\/projects\/p1$/, reply: () => ({ body: { project } }) },
    { path: /^\/projects\/p1\/members$/, reply: () => ({ body: { members } }) },
    {
      path: /^\/projects\/p1\/tasks$/,
      reply: ({ url }) => {
        const status = url.searchParams.get('status');
        const data = !deleted && (!status || status === current.status) ? [current] : [];
        return { body: { data, pagination: { nextCursor: null, hasMore: false, limit: 20 } } };
      },
    },
    { path: /^\/tasks\/t1$/, reply: () => ({ body: { task: current } }) },
    {
      method: 'PATCH',
      path: /^\/tasks\/t1(\/status|\/assignee)?$/,
      reply: ({ body }) => {
        const patch = body as Record<string, unknown>;
        current = {
          ...current,
          ...(patch as Partial<Task>),
          ...(patch.status === 'done' ? { completedAt: '2026-11-10T09:00:00.000Z' } : {}),
        };
        return { body: { task: current } };
      },
    },
    {
      method: 'DELETE',
      path: /^\/tasks\/t1$/,
      reply: () => {
        deleted = true;
        return { status: 204 };
      },
    },
  ]);
  return { ...handle, setCurrent: (t: Task) => (current = t) };
}

function Back() {
  const navigate = useNavigate();
  return (
    <button type="button" onClick={() => void navigate(-1)}>
      history back
    </button>
  );
}

function renderAt(entries: string[]) {
  return render(
    <Providers>
      <MemoryRouter initialEntries={entries} initialIndex={entries.length - 1}>
        <Back />
        <Routes>
          <Route path="/projects/:projectId/tasks" element={<TasksBoardPage />}>
            <Route path=":taskId" element={<TaskDrawer />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </Providers>,
  );
}

const drawer = () => screen.findByRole('dialog', { name: 'Task' });

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('TaskDrawer', () => {
  it('is a route: opens from a card link, and the back button closes it', async () => {
    api(baseTask);
    renderAt(['/projects/p1/tasks']);

    fireEvent.click(await screen.findByRole('link', { name: 'Write the docs' }));
    expect(await drawer()).toBeInTheDocument();
    expect(await screen.findByDisplayValue('Write the docs')).toBeInTheDocument();

    // The modal marks the rest of the page aria-hidden, so find the probe by its text.
    fireEvent.click(screen.getByText('history back'));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Task' })).not.toBeInTheDocument(),
    );
  });

  it('offers exactly the status transitions the server permits', async () => {
    api({ ...baseTask, status: 'done' });
    renderAt(['/projects/p1/tasks/t1']);
    const status = await within(await drawer()).findByRole('combobox', { name: 'Status' });

    expect(
      within(status)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Done', 'In Progress', 'Archived']);
  });

  it('lists only project members plus “Unassigned” as assignees', async () => {
    api(baseTask);
    renderAt(['/projects/p1/tasks/t1']);
    const picker = await within(await drawer()).findByRole('combobox', { name: 'Assignee' });

    await waitFor(() =>
      expect(
        within(picker)
          .getAllByRole('option')
          .map((o) => o.textContent),
      ).toEqual(['Unassigned', 'Ada', 'Grace']),
    );
  });

  it('sends only the edited field: a title edit sends only `title`', async () => {
    const handle = api(baseTask);
    renderAt(['/projects/p1/tasks/t1']);
    const title = await screen.findByDisplayValue('Write the docs');

    fireEvent.change(title, { target: { value: 'Write the API docs' } });
    fireEvent.blur(title);

    await waitFor(() => expect(handle.find('PATCH', /\/tasks\/t1$/)).toHaveLength(1));
    expect(handle.find('PATCH', /\/tasks\/t1$/)[0]!.body).toEqual({ title: 'Write the API docs' });
  });

  it('clears a due date by sending null', async () => {
    const handle = api(baseTask);
    renderAt(['/projects/p1/tasks/t1']);
    await within(await drawer()).findByLabelText('Due date');

    fireEvent.click(await screen.findByRole('button', { name: 'Clear' }));

    await waitFor(() => expect(handle.find('PATCH', /\/tasks\/t1$/)).toHaveLength(1));
    expect(handle.find('PATCH', /\/tasks\/t1$/)[0]!.body).toEqual({ dueDate: null });
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Clear' })).not.toBeInTheDocument(),
    );
  });

  it('renders a 409 as a conflict with the current value, and overwrites nothing', async () => {
    const handle = api(baseTask, [
      {
        method: 'PATCH',
        path: /^\/tasks\/t1\/status$/,
        reply: () => {
          // Someone archived it meanwhile.
          handle.setCurrent({ ...baseTask, status: 'archived' });
          return {
            status: 409,
            body: {
              error: {
                code: 'conflict',
                message: 'Task was modified concurrently',
                requestId: 'r1',
              },
            },
          };
        },
      },
    ]);
    renderAt(['/projects/p1/tasks/t1']);
    const status = await within(await drawer()).findByRole('combobox', { name: 'Status' });

    fireEvent.change(status, { target: { value: 'in_progress' } });

    const alert = await screen.findByText('This task changed while you were editing.');
    await waitFor(() =>
      expect(alert.closest('[role="alert"]')).toHaveTextContent('Status is now Archived'),
    );
    expect(handle.find('PATCH', /\/tasks\/t1/)).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'Reapply my change' })).toBeInTheDocument();
  });

  it('shows completedAt read-only, and fills it in when the status moves to done', async () => {
    api(baseTask);
    renderAt(['/projects/p1/tasks/t1']);
    const completed = await within(await drawer()).findByLabelText('Completed at');
    expect(completed).toHaveTextContent('—');
    expect(completed.tagName).toBe('P');

    fireEvent.change(screen.getByRole('combobox', { name: 'Status' }), {
      target: { value: 'done' },
    });

    await waitFor(() => expect(screen.getByLabelText('Completed at')).not.toHaveTextContent('—'));
  });

  it('deletes behind a confirmation, closes the drawer and removes the card', async () => {
    const handle = api(baseTask);
    renderAt(['/projects/p1/tasks/t1']);
    await screen.findByDisplayValue('Write the docs');
    expect(
      await screen.findByRole('article', { name: 'Write the docs', hidden: true }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Delete task' }));
    expect(
      await screen.findByText(/and all of its comments will be permanently deleted/),
    ).toBeInTheDocument();
    const confirm = screen.getAllByRole('button', { name: 'Delete task' }).at(-1)!;
    fireEvent.click(confirm);

    await waitFor(() => expect(handle.find('DELETE', /\/tasks\/t1$/)).toHaveLength(1));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Task' })).not.toBeInTheDocument(),
    );
    await waitFor(() =>
      expect(screen.queryByRole('article', { name: 'Write the docs' })).not.toBeInTheDocument(),
    );
  });
});
