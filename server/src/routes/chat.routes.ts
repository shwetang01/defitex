import { Router } from 'express';
import { postChat } from '../controllers/chat.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { chatRateLimiter } from '../middleware/rateLimiters.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const chatRouter = Router();

chatRouter.use(requireAuth);
chatRouter.post('/', chatRateLimiter, asyncHandler(postChat));
