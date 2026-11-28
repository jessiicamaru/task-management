import type { Request, Response } from 'express';
import rateLimit, { ipKeyGenerator, type Options } from 'express-rate-limit';

import { config } from '../config/index.js';
import { logger } from '../config/logger.js';
import { getRequestId } from '../utils/request-context.js';

const FIFTEEN_MINUTES = 15 * 60 * 1000;
const ONE_HOUR = 60 * 60 * 1000;

/** The error envelope (#7) for a 429, with Retry-After from the standard headers. */
const rejectWith = (label: string, message: string) => (req: Request, res: Response) => {
  logger.warn({ ip: req.ip, path: req.path }, `${label} rate limit exceeded`);
  res.status(429).json({
    error: { code: 'rate_limited', message, details: [], requestId: getRequestId() || 'unknown' },
  });
};

const limiter = (options: Partial<Options>) =>
  rateLimit({ standardHeaders: 'draft-7', legacyHeaders: false, ...options });

export const globalLimiter = limiter({
  windowMs: config.rateLimit.windowMs,
  max: config.rateLimit.max,
  handler: rejectWith('global', 'Too many requests, please try again later.'),
});

/*
 * Authentication limits (#24, #140). One limiter per endpoint, so a burst on one cannot spend
 * another's budget: failed refreshes from a buggy client used to count against password attempts.
 * The keys come from `ipKeyGenerator`, which groups an IPv6 caller by its /56 rather than letting
 * every address in it start a fresh bucket.
 */

const AUTH_MESSAGE = 'Too many authentication attempts, please try again later.';

/** The caller's address as a limiter key (req.ip is set behind the trusted proxy hop). */
const addressOf = (req: Request): string => ipKeyGenerator(req.ip ?? '');

/** The normalised email of a login attempt; empty when the body has none (validation answers). */
const emailOf = (req: Request): string =>
  typeof (req.body as { email?: unknown } | undefined)?.email === 'string'
    ? (req.body as { email: string }).email.trim().toLowerCase()
    : '';

/**
 * Guessing one account's password: 10 failures per email per address per 15 minutes. Keyed by both,
 * so a classroom or office behind one NAT is not locked out by a few people mistyping their own
 * passwords, and one person cannot lock someone else out from elsewhere.
 */
export const loginAccountLimiter = limiter({
  windowMs: FIFTEEN_MINUTES,
  max: 10,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => `${addressOf(req)}|${emailOf(req)}`,
  handler: rejectWith('login (account)', AUTH_MESSAGE),
});

/** Spraying many accounts from one address: 50 failed logins per address per 15 minutes. */
export const loginAddressLimiter = limiter({
  windowMs: FIFTEEN_MINUTES,
  max: 50,
  skipSuccessfulRequests: true,
  keyGenerator: addressOf,
  handler: rejectWith('login (address)', AUTH_MESSAGE),
});

/** Mass account creation: 20 registrations per address per hour, successful or not. */
export const registerLimiter = limiter({
  windowMs: ONE_HOUR,
  max: 20,
  keyGenerator: addressOf,
  handler: rejectWith(
    'register',
    'Too many registrations from this address, please try again later.',
  ),
});

/**
 * Failed refreshes: 60 per address per 15 minutes. Its own budget, sized for clients (every page
 * load refreshes), and never shared with password attempts.
 */
export const refreshLimiter = limiter({
  windowMs: FIFTEEN_MINUTES,
  max: 60,
  skipSuccessfulRequests: true,
  keyGenerator: addressOf,
  handler: rejectWith('refresh', AUTH_MESSAGE),
});
