import type { Request, Response } from 'express';
import { UserModel } from '../models/user.model.js';
import {
  AUTH_COOKIE_NAME,
  getAuthCookieOptions,
  getClearCookieOptions,
  signAuthToken,
  verifyPassword,
} from '../services/auth.service.js';
import { recordAuditLog } from '../services/audit.service.js';
import { AppError } from '../utils/appError.js';
import { sendSuccess } from '../utils/apiResponse.js';
import { loginSchema } from '../validators/auth.validator.js';

export async function login(req: Request, res: Response): Promise<void> {
  const { email, password } = loginSchema.parse(req.body);

  const user = await UserModel.findOne({ email }).exec();
  if (!user) {
    await recordAuditLog({
      actor: null,
      action: 'USER_LOGIN',
      targetEntity: 'User',
      newValue: { email },
      outcome: 'FAILURE',
      metadata: { reason: 'User not found' },
    });
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) {
    await recordAuditLog({
      actor: {
        id: user._id.toString(),
        name: user.name,
        email: user.email,
        role: user.role,
      },
      action: 'USER_LOGIN',
      targetEntity: 'User',
      targetId: user._id.toString(),
      outcome: 'FAILURE',
      metadata: { reason: 'Invalid password' },
    });
    throw new AppError(401, 'INVALID_CREDENTIALS', 'Invalid email or password.');
  }

  const authUser = {
    id: user._id.toString(),
    name: user.name,
    email: user.email,
    role: user.role,
  };

  const token = signAuthToken(authUser);
  res.cookie(AUTH_COOKIE_NAME, token, getAuthCookieOptions());

  await recordAuditLog({
    actor: authUser,
    action: 'USER_LOGIN',
    targetEntity: 'User',
    targetId: authUser.id,
    outcome: 'SUCCESS',
  });

  sendSuccess(res, { user: authUser });
}

export async function logout(req: Request, res: Response): Promise<void> {
  if (req.user) {
    await recordAuditLog({
      actor: req.user,
      action: 'USER_LOGOUT',
      targetEntity: 'User',
      targetId: req.user.id,
      outcome: 'SUCCESS',
    });
  }

  res.clearCookie(AUTH_COOKIE_NAME, getClearCookieOptions());
  sendSuccess(res, { message: 'Logged out successfully.' });
}

export async function getCurrentUser(req: Request, res: Response): Promise<void> {
  sendSuccess(res, { user: req.user });
}
