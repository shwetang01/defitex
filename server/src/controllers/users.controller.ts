import type { Request, Response } from 'express';
import mongoose from 'mongoose';
import { UserModel } from '../models/user.model.js';
import { hashPassword } from '../services/auth.service.js';
import { recordAuditLog } from '../services/audit.service.js';
import { AppError } from '../utils/appError.js';
import { sendSuccess } from '../utils/apiResponse.js';
import { createUserSchema, updateUserRoleSchema } from '../validators/auth.validator.js';

export async function listUsers(req: Request, res: Response): Promise<void> {
  // ADMIN sees all users; RECRUITER/VIEWER only need basic recruiter list if needed or restricted
  if (req.user?.role !== 'ADMIN') {
    const recruiters = await UserModel.find({
      role: mongoose.trusted({ $in: ['ADMIN', 'RECRUITER'] }),
    })
      .select('name email role')
      .sort({ name: 1 })
      .lean();

    sendSuccess(
      res,
      recruiters.map((u) => ({
        id: u._id.toString(),
        name: u.name,
        email: u.email,
        role: u.role,
      })),
    );
    return;
  }

  const users = await UserModel.find().select('-passwordHash').sort({ createdAt: -1 }).lean();
  sendSuccess(
    res,
    users.map((u) => ({
      id: u._id.toString(),
      name: u.name,
      email: u.email,
      role: u.role,
      createdAt: u.createdAt,
      updatedAt: u.updatedAt,
    })),
  );
}

export async function createUser(req: Request, res: Response): Promise<void> {
  const input = createUserSchema.parse(req.body);

  const existing = await UserModel.findOne({ email: input.email }).lean();
  if (existing) {
    throw new AppError(409, 'DUPLICATE_USER', 'A user with this email already exists.');
  }

  const passwordHash = await hashPassword(input.password);
  const created = await UserModel.create({
    name: input.name,
    email: input.email,
    passwordHash,
    role: input.role,
  });

  await recordAuditLog({
    actor: req.user,
    action: 'USER_CREATE',
    targetEntity: 'User',
    targetId: created._id.toString(),
    newValue: {
      name: created.name,
      email: created.email,
      role: created.role,
    },
    outcome: 'SUCCESS',
  });

  sendSuccess(
    res,
    {
      id: created._id.toString(),
      name: created.name,
      email: created.email,
      role: created.role,
      createdAt: created.createdAt,
    },
    201,
  );
}

export async function updateUserRole(req: Request, res: Response): Promise<void> {
  const { role } = updateUserRoleSchema.parse(req.body);
  const targetUser = await UserModel.findById(req.params.id);

  if (!targetUser) {
    throw new AppError(404, 'USER_NOT_FOUND', 'User not found.');
  }

  const previousRole = targetUser.role;
  targetUser.role = role;
  await targetUser.save();

  await recordAuditLog({
    actor: req.user,
    action: 'USER_ROLE_UPDATE',
    targetEntity: 'User',
    targetId: targetUser._id.toString(),
    previousValue: { role: previousRole },
    newValue: { role: targetUser.role },
    outcome: 'SUCCESS',
  });

  sendSuccess(res, {
    id: targetUser._id.toString(),
    name: targetUser.name,
    email: targetUser.email,
    role: targetUser.role,
  });
}
