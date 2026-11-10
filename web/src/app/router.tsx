import { createBrowserRouter, Navigate, type RouteObject } from 'react-router';

import { RouteErrorBoundary } from './ErrorBoundary';
import { ProtectedRoute, PublicOnlyRoute } from './ProtectedRoute';
import { AppShell } from '../components/layout';
import { LoginScreen, RegisterScreen } from '../features/auth';
import { ProjectDetailPage, ProjectsListPage } from '../features/projects';
import { TaskDrawer, TasksBoardPage } from '../features/tasks';
import { DevUi } from './routes/DevUi';
import { NotFound } from './routes/NotFound';

/**
 * Every route group has its own error boundary, so a screen that throws shows a fallback with a
 * reload instead of taking the whole app down.
 */
export const routes: RouteObject[] = [
  {
    path: '/',
    element: <Navigate to="/projects" replace />,
  },
  {
    element: <PublicOnlyRoute />,
    errorElement: <RouteErrorBoundary />,
    children: [
      { path: '/login', element: <LoginScreen /> },
      { path: '/register', element: <RegisterScreen /> },
    ],
  },
  {
    path: '/dev/ui',
    element: <DevUi />,
  },
  {
    element: <ProtectedRoute />,
    errorElement: <RouteErrorBoundary />,
    children: [
      {
        element: <AppShell />,
        errorElement: <RouteErrorBoundary />,
        children: [
          { path: '/projects', element: <ProjectsListPage /> },
          { path: '/projects/:projectId', element: <ProjectDetailPage /> },
          {
            path: '/projects/:projectId/tasks',
            element: <TasksBoardPage />,
            // The task drawer is a nested route: linkable, and the back button closes it.
            children: [{ path: ':taskId', element: <TaskDrawer /> }],
          },
        ],
      },
    ],
  },
  {
    path: '*',
    element: <NotFound />,
  },
];

export const router = createBrowserRouter(routes);
