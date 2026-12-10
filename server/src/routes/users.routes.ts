import { Router } from 'express';
import { createUser, listUsers, updateUserRole } from '../controllers/users.controller.js';
import { requireAuth, requireRole } from '../middleware/auth.middleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const usersRouter = Router();

usersRouter.use(requireAuth);
usersRouter.get('/', asyncHandler(listUsers));
usersRouter.post('/', requireRole('ADMIN'), asyncHandler(createUser));
usersRouter.patch('/:id/role', requireRole('ADMIN'), asyncHandler(updateUserRole));
