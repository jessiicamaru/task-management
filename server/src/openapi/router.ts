import { Router } from 'express';
import swaggerUi from 'swagger-ui-express';

import { buildOpenApiDocument } from './document.js';

/**
 * GET /openapi.json for tooling and GET /docs for people (Swagger UI), both under /api/v1.
 * swagger-ui-express serves its init script as a file, so helmet's `script-src 'self'` holds.
 */
export function createDocsRouter(): Router {
  const document = buildOpenApiDocument();
  const router = Router();

  router.get('/openapi.json', (_req, res) => {
    res.json(document);
  });
  router.use(
    '/docs',
    swaggerUi.serve,
    swaggerUi.setup(document, {
      customSiteTitle: 'Task Management API',
      swaggerOptions: { persistAuthorization: true },
    }),
  );

  return router;
}
