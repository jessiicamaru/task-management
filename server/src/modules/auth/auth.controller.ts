import type { NextFunction, Request, Response } from 'express';

import type { LoginInput, RegisterInput } from './auth.schema.js';
import { authService, type AuthService } from './auth.service.js';
import { clearRefreshCookie, readRefreshCookie, setRefreshCookie } from './refresh-cookie.js';
import { UnauthorizedError } from '../../utils/errors.js';

export class AuthController {
  constructor(private readonly service: AuthService = authService) {}

  register = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const input = req.body as RegisterInput;
      const user = await this.service.register(input);
      res.setHeader('Location', `/api/v1/users/${user.id}`);
      res.status(201).json({
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          createdAt: user.createdAt,
        },
      });
    } catch (err) {
      next(err);
    }
  };

  login = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const input = req.body as LoginInput;
      const clientMeta = {
        userAgent: req.headers['user-agent'],
        ip: req.ip,
      };
      const { refreshToken, ...session } = await this.service.login(input, clientMeta);
      // The refresh token goes in the HttpOnly cookie only, never the body (#152).
      setRefreshCookie(res, refreshToken);
      res.status(200).json(session);
    } catch (err) {
      next(err);
    }
  };

  refresh = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const presented = readRefreshCookie(req);
      if (!presented) throw new UnauthorizedError('No refresh token cookie', 'invalid_token');
      const clientMeta = {
        userAgent: req.headers['user-agent'],
        ip: req.ip,
      };
      const { refreshToken, ...pair } = await this.service.refresh(presented, clientMeta);
      setRefreshCookie(res, refreshToken);
      res.status(200).json(pair);
    } catch (err) {
      // Invalid, expired, reused: the cookie is worthless, so the browser should stop sending it.
      if (err instanceof UnauthorizedError) clearRefreshCookie(res);
      next(err);
    }
  };

  logout = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      await this.service.logout(readRefreshCookie(req));
      clearRefreshCookie(res);
      res.status(204).end();
    } catch (err) {
      next(err);
    }
  };

  me = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      // authenticate runs first on this route and either sets req.user or answers 401 itself.
      const user = await this.service.getMe(req.user!.id);
      res.status(200).json({
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          createdAt: user.createdAt,
        },
      });
    } catch (err) {
      next(err);
    }
  };
}

export const authController = new AuthController();
