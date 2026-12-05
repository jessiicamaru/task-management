import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TaskComments } from './TaskComments';
import { TaskDrawer } from './TaskDrawer';
import { TasksBoardPage } from './TasksBoardPage';
import { Providers } from '../../app/providers';
import type { Comment, ProjectRole, Task, User } from '../../lib/api-types';
import { mockApi, type Route as MockRoute } from '../../test/api-mock';

const me: User = {
  id: 'u1',
  email: 'ada@example.com',
  name: 'Ada',
  createdAt: '2026-11-01T00:00:00Z',
  updatedAt: '2026-11-01T00:00:00Z',
};

const comment = (
  id: string,
  authorId: string,
  authorName: string,
  extra: Partial<Comment> = {},
): Comment => ({
  id,
  taskId: 't1',
  body: `Body ${id}`,
  author: { id: authorId, name: authorName },
  createdAt: '2026-11-09T10:00:00Z',
  updatedAt: '2026-11-09T10:00:00Z',
  editedAt: null,
  ...extra,
});

const page = (data: Comment[]) => ({
  data,
  pagination: { nextCursor: null, hasMore: false, limit: 50 },
});

function renderComments(role: ProjectRole, existing: Comment[], extra: MockRoute[] = []) {
  const api = mockApi([
    ...extra,
    { path: /^\/tasks\/t1\/comments$/, reply: () => ({ body: page(existing) }) },
  ]);
  render(
    <Providers>
      <TaskComments taskId="t1" projectId="p1" role={role} user={me} />
    </Providers>,
  );
  return api;
}

const composer = () => screen.getByRole('textbox', { name: 'Add a comment' });

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe('TaskComments', () => {
  it('shows a posted comment immediately, then replaces it with the server’s version', async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => (release = resolve));
    renderComments(
      'member',
      [],
      [
        {
          method: 'POST',
          path: /^\/tasks\/t1\/comments$/,
          reply: async ({ body }) => {
            await gate;
            return {
              status: 201,
              body: {
                comment: comment('c9', 'u1', 'Ada', { body: (body as { body: string }).body }),
              },
            };
          },
        },
      ],
    );
    await screen.findByText('Comments');

    fireEvent.change(composer(), { target: { value: '  Looks good  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post comment' }));

    const sending = await screen.findByRole('listitem', { name: 'Comment sending' });
    expect(within(sending).getByText('Looks good')).toBeInTheDocument();
    expect(composer()).toHaveValue('');

    await act(async () => {
      release();
      await gate;
    });

    const posted = await screen.findByRole('listitem', { name: 'Comment by Ada' });
    expect(within(posted).getByText('Looks good')).toBeInTheDocument();
    expect(screen.queryByRole('listitem', { name: 'Comment sending' })).not.toBeInTheDocument();
  });

  it('keeps a comment posted while the thread is still loading', async () => {
    // Seen on the deployed e2e: the drawer's first GET left before the POST and answered after
    // it, with the thread as it was before the comment existed. The append had nothing to append
    // to, and nothing fetched the thread again, so the comment vanished until a reload.
    let posted: Comment | null = null;
    let answerFirstLoad: () => void = () => {};
    const firstLoad = new Promise<void>((resolve) => (answerFirstLoad = resolve));
    let loads = 0;
    const member: ProjectRole = 'member';
    mockApi([
      {
        method: 'POST',
        path: /^\/tasks\/t1\/comments$/,
        reply: ({ body }) => {
          posted = comment('c9', 'u1', 'Ada', { body: (body as { body: string }).body });
          return { status: 201, body: { comment: posted } };
        },
      },
      {
        path: /^\/tasks\/t1\/comments$/,
        reply: async () => {
          loads += 1;
          if (loads === 1) {
            const before: Comment[] = [];
            await firstLoad;
            return { body: page(before) };
          }
          return { body: page(posted ? [posted] : []) };
        },
      },
    ]);
    render(
      <Providers>
        <TaskComments taskId="t1" projectId="p1" role={member} user={me} />
      </Providers>,
    );

    fireEvent.change(composer(), { target: { value: 'Deployed and checked.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post comment' }));
    await waitFor(() => expect(posted).not.toBeNull());
    await act(async () => {
      answerFirstLoad();
      await firstLoad;
    });

    const shown = await screen.findByRole('listitem', { name: 'Comment by Ada' });
    expect(within(shown).getByText('Deployed and checked.')).toBeInTheDocument();
  });

  it('keeps a failed comment on screen with a retry, and never loses the text', async () => {
    let attempts = 0;
    const api = renderComments(
      'member',
      [],
      [
        {
          method: 'POST',
          path: /^\/tasks\/t1\/comments$/,
          reply: () => {
            attempts += 1;
            return attempts === 1
              ? {
                  status: 503,
                  body: { error: { code: 'unavailable', message: 'Down', requestId: 'req-7' } },
                }
              : { status: 201, body: { comment: comment('c1', 'u1', 'Ada', { body: 'Keep me' }) } };
          },
        },
      ],
    );
    await screen.findByText('Comments');

    fireEvent.change(composer(), { target: { value: 'Keep me' } });
    fireEvent.keyDown(composer(), { key: 'Enter', ctrlKey: true });

    const failed = await screen.findByRole('listitem', { name: 'Comment not posted' });
    expect(within(failed).getByText('Keep me')).toBeInTheDocument();
    expect(within(failed).getByText(/req-7/)).toBeInTheDocument();

    fireEvent.click(within(failed).getByRole('button', { name: 'Retry' }));

    expect(await screen.findByRole('listitem', { name: 'Comment by Ada' })).toHaveTextContent(
      'Keep me',
    );
    expect(api.find('POST', /\/comments$/)).toHaveLength(2);
  });

  it('rejects a whitespace-only comment before any request', async () => {
    const api = renderComments('member', []);
    await screen.findByText('Comments');

    fireEvent.change(composer(), { target: { value: '   \n  ' } });
    fireEvent.keyDown(composer(), { key: 'Enter', metaKey: true });

    expect(screen.getByRole('button', { name: 'Post comment' })).toBeDisabled();
    expect(api.find('POST', /\/comments$/)).toHaveLength(0);
  });

  it('renders a body as literal text, never as HTML', async () => {
    const xss = '<img src=x onerror=alert(1)>';
    renderComments('member', [comment('c1', 'u2', 'Grace', { body: xss })]);

    const item = await screen.findByRole('listitem', { name: 'Comment by Grace' });
    expect(within(item).getByText(xss)).toBeInTheDocument();
    expect(item.querySelector('img[src="x"]')).toBeNull();
  });

  it('marks an edited comment', async () => {
    renderComments('member', [comment('c1', 'u2', 'Grace', { editedAt: '2026-11-09T11:00:00Z' })]);

    expect(await screen.findByText(/edited/)).toBeInTheDocument();
  });

  it.each([
    // [role, own comment actions, someone else's comment actions]
    ['member', ['Edit', 'Delete'], []],
    ['admin', ['Edit', 'Delete'], ['Delete']],
    ['owner', ['Edit', 'Delete'], ['Delete']],
  ] as const)('as %s, offers exactly what the API permits', async (role, own, others) => {
    renderComments(role, [comment('c1', 'u1', 'Ada'), comment('c2', 'u2', 'Grace')]);

    const mine = await screen.findByRole('listitem', { name: 'Comment by Ada' });
    const theirs = screen.getByRole('listitem', { name: 'Comment by Grace' });
    expect(
      within(mine)
        .queryAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(own);
    expect(
      within(theirs)
        .queryAllByRole('button')
        .map((b) => b.textContent),
    ).toEqual(others);
  });

  it('as a viewer, shows no composer', async () => {
    renderComments('viewer', [comment('c2', 'u2', 'Grace')]);

    await screen.findByRole('listitem', { name: 'Comment by Grace' });
    expect(screen.queryByRole('textbox', { name: 'Add a comment' })).not.toBeInTheDocument();
    expect(screen.getByText('Viewers can read comments but not post.')).toBeInTheDocument();
  });

  it('edits inline, and Cancel restores the original text', async () => {
    const api = renderComments(
      'member',
      [comment('c1', 'u1', 'Ada', { body: 'Original' })],
      [
        {
          method: 'PATCH',
          path: /^\/comments\/c1$/,
          reply: () => ({
            body: {
              comment: comment('c1', 'u1', 'Ada', {
                body: 'Changed',
                editedAt: '2026-11-09T12:00:00Z',
              }),
            },
          }),
        },
      ],
    );
    const item = await screen.findByRole('listitem', { name: 'Comment by Ada' });

    fireEvent.click(within(item).getByRole('button', { name: 'Edit' }));
    fireEvent.change(within(item).getByRole('textbox', { name: 'Edit comment' }), {
      target: { value: 'Discard me' },
    });
    fireEvent.click(within(item).getByRole('button', { name: 'Cancel' }));
    expect(within(item).getByText('Original')).toBeInTheDocument();

    fireEvent.click(within(item).getByRole('button', { name: 'Edit' }));
    fireEvent.change(within(item).getByRole('textbox', { name: 'Edit comment' }), {
      target: { value: 'Changed' },
    });
    fireEvent.click(within(item).getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(within(item).queryByRole('textbox', { name: 'Edit comment' })).not.toBeInTheDocument(),
    );
    expect(within(item).getByText('Changed', { selector: 'p' })).toBeInTheDocument();
    expect(api.find('PATCH', /\/comments\/c1$/)[0]!.body).toEqual({ body: 'Changed' });
  });
});

describe('comment count on the board card', () => {
  it('updates after posting and after deleting', async () => {
    const project = {
      id: 'p1',
      name: 'Apollo',
      description: null,
      ownerId: 'u1',
      role: 'owner' as const,
      memberCount: 1,
      taskCounts: { todo: 1, inProgress: 0, done: 0, archived: 0, total: 1 },
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-01T00:00:00Z',
    };
    const thread: Comment[] = [];
    const task = (): Task => ({
      id: 't1',
      projectId: 'p1',
      title: 'Ship it',
      description: null,
      status: 'todo',
      priority: 'medium',
      dueDate: null,
      completedAt: null,
      assignee: null,
      createdBy: { id: 'u1', name: 'Ada' },
      commentCount: thread.length,
      createdAt: '2026-11-01T00:00:00Z',
      updatedAt: '2026-11-01T00:00:00Z',
    });
    mockApi([
      { path: /^\/projects\/p1$/, reply: () => ({ body: { project } }) },
      { path: /^\/projects\/p1\/members$/, reply: () => ({ body: { members: [] } }) },
      {
        path: /^\/projects\/p1\/tasks$/,
        reply: ({ url }) => ({
          body: {
            data: url.searchParams.get('status') === 'todo' ? [task()] : [],
            pagination: { nextCursor: null, hasMore: false, limit: 20 },
          },
        }),
      },
      { path: /^\/tasks\/t1$/, reply: () => ({ body: { task: task() } }) },
      { path: /^\/tasks\/t1\/comments$/, reply: () => ({ body: page([...thread]) }) },
      {
        method: 'POST',
        path: /^\/tasks\/t1\/comments$/,
        reply: ({ body }) => {
          const created = comment(`c${thread.length + 1}`, 'u1', 'Ada', {
            body: (body as { body: string }).body,
          });
          thread.push(created);
          return { status: 201, body: { comment: created } };
        },
      },
      {
        method: 'DELETE',
        path: /^\/comments\/c\d+$/,
        reply: () => {
          thread.pop();
          return { status: 204 };
        },
      },
    ]);

    render(
      <Providers>
        <MemoryRouter initialEntries={['/projects/p1/tasks/t1']}>
          <Routes>
            <Route path="/projects/:projectId/tasks" element={<TasksBoardPage />}>
              <Route path=":taskId" element={<TaskDrawer />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </Providers>,
    );
    const card = await screen.findByRole('article', { name: 'Ship it', hidden: true });
    const count = () => within(card).getByTitle('Comments').textContent;
    expect(count()).toBe('0 comments');

    const box = await screen.findByRole('textbox', { name: 'Add a comment' });
    fireEvent.change(box, { target: { value: 'First!' } });
    fireEvent.click(screen.getByRole('button', { name: 'Post comment' }));
    await waitFor(() => expect(count()).toBe('1 comments'));

    const item = await screen.findByRole('listitem', { name: 'Comment by Ada' });
    fireEvent.click(within(item).getByRole('button', { name: 'Delete' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Delete comment' }));
    await waitFor(() => expect(count()).toBe('0 comments'));
  });
});
