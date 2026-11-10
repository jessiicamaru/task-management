import { Router } from 'express';

import { config } from '../config/index.js';
import { globalLimiter } from '../middlewares/rate-limit.js';
import { createAuthRouter } from '../modules/auth/auth.routes.js';
import { createCommentsRouter } from '../modules/comments/comments.routes.js';
import { createProjectsRouter } from '../modules/projects/projects.routes.js';
import { createTasksRouter } from '../modules/tasks/tasks.routes.js';
import { createDocsRouter } from '../openapi/router.js';

/**
 * Builds the `/api/v1` router. Adding a module is one line here:
 *
 *   router.use('/tasks', tasksRouter());
 */
export function createApiRouter({
  docsEnabled = config.docs.enabled,
}: { docsEnabled?: boolean } = {}): Router {
  const router = Router();

  router.use(globalLimiter);
  // The API reference (#32): /api/v1/openapi.json and /api/v1/docs, on unless API_DOCS_ENABLED=false.
  if (docsEnabled) router.use(createDocsRouter());
  router.use('/auth', createAuthRouter());
  router.use('/projects', createProjectsRouter());
  router.use('/tasks', createTasksRouter());
  router.use('/comments', createCommentsRouter());

  return router;
}
