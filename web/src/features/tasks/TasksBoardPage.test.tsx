import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useEffect } from 'react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TasksBoardPage } from './TasksBoardPage';
import { Providers } from '../../app/providers';
import type { ProjectDetail, Task, TaskStatus } from '../../lib/api-types';
import { mockApi, type Route as MockRoute } from '../../test/api-mock';

const project: ProjectDetail = {
  id: 'p1',
  name: 'Apollo',
  description: null,
  ownerId: 'u1',
  role: 'member',
  memberCount: 2,
  taskCounts: { todo: 1, inProgress: 0, done: 1, archived: 0, total: 2 },
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
};

const makeTask = (id: string, status: TaskStatus, extra: Partial<Task> = {}): Task => ({
  id,
  projectId: 'p1',
  title: `Task ${id}`,
  description: null,
  status,
  priority: 'medium',
  dueDate: null,
  completedAt: null,
  assignee: null,
  createdBy: { id: 'u1', name: 'Ada' },
  commentCount: 0,
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
  ...extra,
});

const page = (data: Task[], nextCursor: string | null = null) => ({
  data,
  pagination: { nextCursor, hasMore: nextCursor !== null, limit: 20 },
});

function baseRoutes(tasksByStatus: Partial<Record<TaskStatus, Task[]>>, extra: MockRoute[] = []) {
  return mockApi([
    ...extra,
    { path: /^\/projects\/p1$/, reply: () => ({ body: { project } }) },
    { path: /^\/projects\/p1\/members$/, reply: () => ({ body: { members: [] } }) },
    {
      path: /^\/projects\/p1\/tasks$/,
      reply: ({ url }) => {
        const status = url.searchParams.get('status') as TaskStatus | null;
        return {
          body: page(status ? (tasksByStatus[status] ?? []) : Object.values(tasksByStatus).flat()),
        };
      },
    },
  ]);
}

const probe = { search: '' };
function LocationProbe() {
  const { search } = useLocation();
  useEffect(() => {
    probe.search = search;
  }, [search]);
  return null;
}

function renderBoard(url = '/projects/p1/tasks') {
  return render(
    <Providers>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route
            path="/projects/:projectId/tasks"
            element={
              <>
                <TasksBoardPage />
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </Providers>,
  );
}

beforeEach(() => {
  localStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('TasksBoardPage', () => {
  it('renders one column per status, each from its own query', async () => {
    const api = baseRoutes({ todo: [makeTask('a', 'todo')], done: [makeTask('b', 'done')] });

    renderBoard();

    const todo = await screen.findByRole('region', { name: 'To Do column' });
    expect(await within(todo).findByText('Task a')).toBeInTheDocument();
    const done = screen.getByRole('region', { name: 'Done column' });
    expect(await within(done).findByText('Task b')).toBeInTheDocument();
    const statuses = api
      .find('GET', /\/projects\/p1\/tasks$/)
      .map((c) => c.url.searchParams.get('status'));
    expect(new Set(statuses)).toEqual(new Set(['todo', 'in_progress', 'done', 'archived']));
  });

  it('restores filters and layout from the URL and sends them to the API', async () => {
    const api = baseRoutes({ todo: [makeTask('a', 'todo', { priority: 'high' })] });

    renderBoard('/projects/p1/tasks?view=list&priority=high&assignee=me&sort=dueDate');

    expect(await screen.findByRole('table')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'High', pressed: true })).toBeInTheDocument();
    const listCall = api.find('GET', /\/projects\/p1\/tasks$/).at(-1)!;
    expect(listCall.url.searchParams.getAll('priority')).toEqual(['high']);
    expect(listCall.url.searchParams.get('assigneeId')).toBe('me');
    expect(listCall.url.searchParams.get('sort')).toBe('dueDate');
  });

  it('writes filter changes to the URL so the view is shareable', async () => {
    baseRoutes({});
    renderBoard();

    fireEvent.click(await screen.findByRole('button', { name: 'Urgent' }));

    await waitFor(() => expect(probe.search).toContain('priority=urgent'));
    expect(screen.getByText('1 filter active')).toBeInTheDocument();
  });

  it('debounces search: one request for the final text, none per keystroke', async () => {
    const api = baseRoutes({});
    renderBoard('/projects/p1/tasks?view=list');
    const box = await screen.findByRole('searchbox', { name: 'Search tasks' });

    fireEvent.change(box, { target: { value: 'de' } });
    fireEvent.change(box, { target: { value: 'dep' } });
    fireEvent.change(box, { target: { value: 'deploy' } });

    await waitFor(() => expect(probe.search).toContain('q=deploy'));
    await waitFor(() => {
      const qs = api.find('GET', /\/projects\/p1\/tasks$/).map((c) => c.url.searchParams.get('q'));
      expect(qs.filter(Boolean)).toEqual(['deploy']);
    });
  });

  it('rejects a drop on a column the transition rules forbid, without a request', async () => {
    const api = baseRoutes({ done: [makeTask('b', 'done')] });
    renderBoard();
    const card = await screen.findByRole('article', { name: 'Task b' });
    const todo = screen.getByRole('region', { name: 'To Do column' });

    fireEvent.dragStart(card, { dataTransfer: { setData: vi.fn(), effectAllowed: '' } });
    expect(within(todo).getByText('Not allowed')).toBeInTheDocument();
    fireEvent.drop(todo, { dataTransfer: { dropEffect: '' } });

    expect(api.find('PATCH', /\/tasks\//)).toHaveLength(0);
  });

  it('moves a card optimistically and rolls it back with a toast when the server refuses', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    baseRoutes({ todo: [makeTask('a', 'todo')] }, [
      {
        method: 'PATCH',
        path: /^\/tasks\/a\/status$/,
        reply: async () => {
          await gate;
          return {
            status: 500,
            body: {
              error: {
                code: 'internal_error',
                message: 'Internal server error',
                requestId: 'req-42',
              },
            },
          };
        },
      },
    ]);
    renderBoard();
    const todo = await screen.findByRole('region', { name: 'To Do column' });
    const done = screen.getByRole('region', { name: 'Done column' });
    const card = await within(todo).findByRole('article', { name: 'Task a' });

    fireEvent.dragStart(card, { dataTransfer: { setData: vi.fn(), effectAllowed: '' } });
    fireEvent.dragOver(done, { dataTransfer: { dropEffect: '' } });
    fireEvent.drop(done, { dataTransfer: { dropEffect: '' } });

    // Optimistic: already in Done before the server answers.
    expect(await within(done).findByText('Task a')).toBeInTheDocument();
    expect(within(todo).queryByText('Task a')).not.toBeInTheDocument();

    await act(async () => {
      release();
      await gate;
    });

    expect(await within(todo).findByText('Task a')).toBeInTheDocument();
    expect(await screen.findByText(/Could not move “Task a”/)).toBeInTheDocument();
    expect(screen.getByText(/req-42/)).toBeInTheDocument();
  });

  it('changes status from the keyboard through the card’s status control', async () => {
    const api = baseRoutes({ todo: [makeTask('a', 'todo')] }, [
      {
        method: 'PATCH',
        path: /^\/tasks\/a\/status$/,
        reply: () => ({ body: { task: makeTask('a', 'in_progress') } }),
      },
    ]);
    renderBoard();
    const control = await screen.findByRole('combobox', { name: 'Change status of Task a' });

    // Only permitted targets are offered.
    expect(
      within(control)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['To Do', 'In Progress', 'Done', 'Archived']);
    fireEvent.change(control, { target: { value: 'in_progress' } });

    await waitFor(() => expect(api.find('PATCH', /\/tasks\/a\/status$/)).toHaveLength(1));
    expect(api.find('PATCH', /\/tasks\/a\/status$/)[0]!.body).toEqual({ status: 'in_progress' });
  });

  it('loads further pages with no duplicated task across the page boundary', async () => {
    mockApi([
      { path: /^\/projects\/p1$/, reply: () => ({ body: { project } }) },
      { path: /^\/projects\/p1\/members$/, reply: () => ({ body: { members: [] } }) },
      {
        path: /^\/projects\/p1\/tasks$/,
        reply: ({ url }) => {
          if (url.searchParams.get('status') !== 'todo') return { body: page([]) };
          return url.searchParams.get('cursor') === 'c1'
            ? { body: page([makeTask('t3', 'todo')]) }
            : { body: page([makeTask('t1', 'todo'), makeTask('t2', 'todo')], 'c1') };
        },
      },
    ]);
    renderBoard();
    const todo = await screen.findByRole('region', { name: 'To Do column' });
    await within(todo).findByText('Task t2');

    fireEvent.click(within(todo).getByRole('button', { name: 'Load more' }));

    await within(todo).findByText('Task t3');
    expect(
      within(todo)
        .getAllByRole('article')
        .map((a) => a.getAttribute('aria-label')),
    ).toEqual(['Task t1', 'Task t2', 'Task t3']);
    expect(within(todo).queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('tells “no tasks in this project” apart from “no tasks match these filters”', async () => {
    const emptyProject = {
      ...project,
      taskCounts: { ...project.taskCounts, todo: 0, done: 0, total: 0 },
    };
    mockApi([
      { path: /^\/projects\/p1$/, reply: () => ({ body: { project: emptyProject } }) },
      { path: /^\/projects\/p1\/members$/, reply: () => ({ body: { members: [] } }) },
      { path: /^\/projects\/p1\/tasks$/, reply: () => ({ body: page([]) }) },
    ]);
    const first = renderBoard();
    expect(await screen.findByText('No tasks in this project yet')).toBeInTheDocument();
    first.unmount();

    baseRoutes({});
    renderBoard('/projects/p1/tasks?priority=urgent');
    expect(await screen.findByText('No tasks match these filters')).toBeInTheDocument();
    expect(screen.queryByText('No tasks in this project yet')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    await waitFor(() => expect(probe.search).not.toContain('priority'));
  });
});
