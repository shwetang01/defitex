import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import { AppError } from '../utils/appError.js';

const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

function hasUnsafeKey(value: unknown, depth = 0): boolean {
  if (depth > 8 || value === null || value === undefined || typeof value !== 'object') {
    return false;
  }
  if (Array.isArray(value)) {
    return value.some((item) => hasUnsafeKey(item, depth + 1));
  }
  for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
    if (key.startsWith('$') || key.includes('.')) {
      return true;
    }
    if (hasUnsafeKey(nested, depth + 1)) {
      return true;
    }
  }
  return false;
}

/**
 * Reject MongoDB operator keys ($ne, $gt, etc.) and dotted keys in request payloads.
 */
export function rejectUnsafeMongoKeys(req: Request, _res: Response, next: NextFunction): void {
  if (hasUnsafeKey(req.body) || hasUnsafeKey(req.query)) {
    next(new AppError(400, 'UNSAFE_INPUT', 'Request contains disallowed query or operator keys.'));
    return;
  }
  next();
}

/**
 * Validate Origin header on state-changing cookie-authenticated requests (CSRF defense).
 */
export function verifyCsrfOrigin(req: Request, _res: Response, next: NextFunction): void {
  if (!MUTATING_METHODS.has(req.method)) {
    next();
    return;
  }

  const origin = req.headers.origin;
  if (!origin) {
    // Non-browser API client or same-origin proxy omitting Origin
    next();
    return;
  }

  const allowedOrigins = env.CLIENT_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  if (!allowedOrigins.includes(origin)) {
    next(new AppError(403, 'CSRF_ORIGIN_REJECTED', 'Cross-origin state-changing request rejected.'));
    return;
  }

  next();
}
