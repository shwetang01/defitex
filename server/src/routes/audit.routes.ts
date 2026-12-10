import { Router } from 'express';
import { listAuditLogs } from '../controllers/audit.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const auditRouter = Router();

auditRouter.use(requireAuth);
auditRouter.get('/', asyncHandler(listAuditLogs));
