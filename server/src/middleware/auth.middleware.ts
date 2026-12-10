import type { NextFunction, Request, Response } from 'express';
import type { UserRole } from '@recruitflow/shared';
import { UserModel } from '../models/user.model.js';
import { AUTH_COOKIE_NAME, verifyAuthToken } from '../services/auth.service.js';
import { AppError } from '../utils/appError.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const requireAuth = asyncHandler(async (req: Request, _res: Response, next: NextFunction) => {
  const token = req.cookies?.[AUTH_COOKIE_NAME] as string | undefined;

  if (!token) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  let payload: { sub: string };
  try {
    payload = verifyAuthToken(token);
  } catch {
    throw new AppError(401, 'UNAUTHORIZED', 'Invalid or expired authentication session.');
  }

  // Always load current user & role from DB rather than trusting token claims
  const user = await UserModel.findById(payload.sub).select('name email role').lean();
  if (!user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authenticated user account no longer exists.');
  }

  req.user = {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
  };

  next();
});

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(new AppError(401, 'UNAUTHORIZED', 'Authentication is required.'));
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(new AppError(403, 'FORBIDDEN', 'You do not have permission to perform this action.'));
      return;
    }

    next();
  };
}
