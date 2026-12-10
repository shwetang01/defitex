import { Router } from 'express';
import {
  createCandidate,
  deleteCandidate,
  getCandidateById,
  listCandidates,
  updateCandidate,
  updateCandidateStage,
} from '../controllers/candidates.controller.js';
import { requireAuth } from '../middleware/auth.middleware.js';
import { asyncHandler } from '../utils/asyncHandler.js';

export const candidatesRouter = Router();

candidatesRouter.use(requireAuth);
candidatesRouter.get('/', asyncHandler(listCandidates));
candidatesRouter.get('/:id', asyncHandler(getCandidateById));
candidatesRouter.post('/', asyncHandler(createCandidate));
candidatesRouter.patch('/:id', asyncHandler(updateCandidate));
candidatesRouter.patch('/:id/stage', asyncHandler(updateCandidateStage));
candidatesRouter.delete('/:id', asyncHandler(deleteCandidate));
