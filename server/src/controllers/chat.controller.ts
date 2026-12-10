import type { Request, Response } from 'express';
import { z } from 'zod';
import { runAgentChat } from '../agent/agent.service.js';
import { sendSuccess } from '../utils/apiResponse.js';

const chatRequestSchema = z.object({
  message: z.string().trim().min(1, 'Message cannot be empty').max(2000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(4000),
      }),
    )
    .max(20)
    .optional()
    .default([]),
});

export async function postChat(req: Request, res: Response): Promise<void> {
  const { message, history } = chatRequestSchema.parse(req.body);
  const result = await runAgentChat({
    user: req.user!,
    message,
    history,
  });
  sendSuccess(res, result);
}
