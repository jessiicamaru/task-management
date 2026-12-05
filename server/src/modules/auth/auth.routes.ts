import { Router } from 'express';

import { authController, type AuthController } from './auth.controller.js';
import { loginSchema, registerSchema } from './auth.schema.js';
import { requireAllowedOrigin } from './refresh-cookie.js';
import { authenticate } from '../../middlewares/authenticate.js';
import {
  loginAccountLimiter,
  loginAddressLimiter,
  refreshLimiter,
  registerLimiter,
} from '../../middlewares/rate-limit.js';
import { validate } from '../../middlewares/validate.js';

export interface CreateAuthRouterOptions {
  controller?: AuthController;
}

export function createAuthRouter({
  controller = authController,
}: CreateAuthRouterOptions = {}): Router {
  const router = Router();
  // The routes that set or read the refresh cookie refuse a foreign Origin (CSRF, #152).
  const sameOrigin = requireAllowedOrigin();

  router.post(
    '/register',
    registerLimiter,
    validate({ body: registerSchema }),
    controller.register,
  );
  router.post(
    '/login',
    sameOrigin,
    loginAddressLimiter,
    loginAccountLimiter,
    validate({ body: loginSchema }),
    controller.login,
  );
  // The refresh token comes from the HttpOnly cookie, not the body (#152): no body to validate.
  router.post('/refresh', sameOrigin, refreshLimiter, controller.refresh);
  router.post('/logout', sameOrigin, controller.logout);
  router.get('/me', authenticate, controller.me);

  return router;
}
