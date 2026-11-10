import { useQuery, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter, MemoryRouter, Route, RouterProvider, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RouteErrorBoundary } from './ErrorBoundary';
import { Providers } from './providers';
import { ProjectDetailPage, ProjectsListPage } from '../features/projects';
import { TaskDrawer, TasksBoardPage } from '../features/tasks';
import { ApiError, apiClient } from '../lib/api-client';
import { setFault } from '../lib/fault-injector';
import { createQueryClient } from '../lib/query';
import { onSessionExpired, resetSessionExpiry } from '../lib/session-expiry';
import { mockApi } from '../test/api-mock';

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  resetSessionExpiry();
});
afterEach(() => vi.restoreAllMocks());

describe('session expiry', () => {
  it('turns three concurrent 401s into one sign-in redirect', async () => {
    const expired = vi.fn();
    const stop = onSessionExpired(expired);
    const queryClient = createQueryClient();
    const unauthorized = () =>
      Promise.reject(
        new ApiError({ status: 401, code: 'invalid_token', message: 'No', requestId: 'r' }),
      );
    function Three() {
      useQuery({ queryKey: ['a'], queryFn: unauthorized });
      useQuery({ queryKey: ['b'], queryFn: unauthorized });
      useQuery({ queryKey: ['c'], queryFn: unauthorized });
      return null;
    }

    render(
      <QueryClientProvider client={queryClient}>
        <Three />
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(
        queryClient
          .getQueryCache()
          .findAll({ type: 'all' })
          .every((q) => q.state.status === 'error'),
      ).toBe(true),
    );
    expect(expired).toHaveBeenCalledTimes(1);
    stop();
  });
});

describe('api client failures', () => {
  it('reports a 429’s Retry-After', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: { code: 'rate_limited', message: 'Slow down', requestId: 'r429' },
        }),
        {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'Retry-After': '42' },
        },
      ),
    );

    await expect(apiClient.get('/projects')).rejects.toMatchObject({ status: 429, retryAfter: 42 });
  });

  it('turns an unreachable server into a network ApiError', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(apiClient.get('/projects')).rejects.toMatchObject({
      status: 0,
      code: 'network_error',
    });
  });

  it('injects the chosen fault in development without calling the API', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    setFault('500');

    await expect(apiClient.get('/projects')).rejects.toMatchObject({ status: 500 });
    expect(fetchSpy).not.toHaveBeenCalled();
    setFault('none');
  });
});

describe('every list and detail screen has an error state', () => {
  const screens = [
    ['projects list', '/projects', '/projects', <ProjectsListPage key="l" />],
    ['project detail', '/projects/:projectId', '/projects/p1', <ProjectDetailPage key="d" />],
    [
      'task board',
      '/projects/:projectId/tasks',
      '/projects/p1/tasks?view=list',
      <TasksBoardPage key="b" />,
    ],
  ] as const;

  it.each(screens)(
    '%s renders the 5xx treatment with a request id',
    async (_name, path, url, element) => {
      mockApi([
        {
          path: /.*/,
          reply: () => ({
            status: 500,
            body: {
              error: {
                code: 'internal_error',
                message: 'Internal server error',
                requestId: 'req-500',
              },
            },
          }),
        },
      ]);
      render(
        <Providers>
          <MemoryRouter initialEntries={[url]}>
            <Routes>
              <Route path={path} element={element} />
            </Routes>
          </MemoryRouter>
        </Providers>,
      );

      const alerts = await screen.findAllByText('The server had a problem', {}, { timeout: 4000 });
      expect(alerts.length).toBeGreaterThan(0);
      expect(screen.getAllByText(/req-500/).length).toBeGreaterThan(0);
    },
  );

  it('task drawer and its comments render the 5xx treatment', async () => {
    mockApi([
      {
        path: /.*/,
        reply: () => ({
          status: 500,
          body: {
            error: {
              code: 'internal_error',
              message: 'Internal server error',
              requestId: 'req-500',
            },
          },
        }),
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

    const dialog = await screen.findByRole('dialog', { name: 'Task' });
    await waitFor(() => expect(dialog).toHaveTextContent('The server had a problem'), {
      timeout: 4000,
    });
  });
});

describe('route error boundary', () => {
  it('replaces a crashing screen with a reload, never a white page', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Crash = () => {
      throw new ApiError({ status: 500, code: 'x', message: 'boom', requestId: 'req-crash' });
    };
    const router = createMemoryRouter([
      { path: '/', element: <Crash />, errorElement: <RouteErrorBoundary /> },
    ]);

    render(<RouterProvider router={router} />);

    expect(screen.getByRole('alert')).toHaveTextContent('Something went wrong');
    expect(screen.getByText(/req-crash/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reload' })).toBeInTheDocument();
  });
});
