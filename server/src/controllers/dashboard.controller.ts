import type { Request, Response } from 'express';
import { getDashboardStats } from '../services/recruitment.service.js';
import { sendSuccess } from '../utils/apiResponse.js';

export async function getDashboard(req: Request, res: Response): Promise<void> {
  const stats = await getDashboardStats(req.user!);
  sendSuccess(res, stats);
}
