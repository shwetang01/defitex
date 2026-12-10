import { Router } from 'express';
import {
  createJob,
  deleteJob,
  getJobById,
  listJobs,
  updateJob,
} from '../controllers/jobs.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const jobsRouter = Router();

jobsRouter.use(requireAuth);
jobsRouter.get('/', asyncHandler(listJobs));
jobsRouter.get('/:id', asyncHandler(getJobById));
jobsRouter.post('/', asyncHandler(createJob));
jobsRouter.patch('/:id', asyncHandler(updateJob));
jobsRouter.delete('/:id', asyncHandler(deleteJob));
