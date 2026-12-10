import { Router } from 'express';
import {
  approveAction,
  getActionById,
  listActions,
  rejectAction,
} from '../controllers/actions.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { actionRateLimiter } from '../middleware/rateLimiters.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const actionsRouter = Router();

actionsRouter.use(requireAuth);
actionsRouter.use(actionRateLimiter);
actionsRouter.get('/', asyncHandler(listActions));
actionsRouter.get('/:id', asyncHandler(getActionById));
actionsRouter.post('/:id/approve', asyncHandler(approveAction));
actionsRouter.post('/:id/reject', asyncHandler(rejectAction));
