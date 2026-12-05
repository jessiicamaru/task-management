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
  // TEMPORARY (#152, #47): echoes which client address the API sees, directly and through the
  // static site's /api proxy, so `trust proxy` and the limiter key can be set from evidence. It
  // reflects only the caller's own request. Removed by the #152 change.
  router.get('/_probe/client-address', (req, res) => {
    const h = (name: string) => req.headers[name] ?? null;
    res.json({
      ip: req.ip,
      ips: req.ips,
      remoteAddress: req.socket.remoteAddress ?? null,
      xForwardedFor: h('x-forwarded-for'),
      cfConnectingIp: h('cf-connecting-ip'),
      trueClientIp: h('true-client-ip'),
      xRealIp: h('x-real-ip'),
      forwarded: h('forwarded'),
      via: h('via'),
      rndrId: h('rndr-id'),
      host: h('host'),
    });
  });
  // The API reference (#32): /api/v1/openapi.json and /api/v1/docs, on unless API_DOCS_ENABLED=false.
  if (docsEnabled) router.use(createDocsRouter());
  router.use('/auth', createAuthRouter());
  router.use('/projects', createProjectsRouter());
  router.use('/tasks', createTasksRouter());
  router.use('/comments', createCommentsRouter());

  return router;
}
