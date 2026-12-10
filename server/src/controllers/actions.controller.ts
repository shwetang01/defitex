import type { Request, Response } from 'express';
import { serializePendingAction } from '../agent/types.js';
import { PendingActionModel } from '../models/pendingAction.model.js';
import {
  approvePendingAction,
  getPendingActionForUser,
  rejectPendingAction,
} from '../services/pendingAction.service.js';
import { sendSuccess } from '../utils/apiResponse.js';

export async function listActions(req: Request, res: Response): Promise<void> {
  const status =
    typeof req.query.status === 'string' && req.query.status.trim()
      ? req.query.status.trim().toUpperCase()
      : undefined;

  const filter: Record<string, unknown> =
    req.user!.role === 'ADMIN' ? {} : { requestingUserId: req.user!.id };

  if (status) {
    filter.status = status;
  }

  const actions = await PendingActionModel.find(filter)
    .sort({ createdAt: -1 })
    .limit(25)
    .exec();

  // Auto-mark expired pending actions on read
  const now = Date.now();
  for (const act of actions) {
    if (act.status === 'PENDING' && act.expiresAt.getTime() <= now) {
      act.status = 'EXPIRED';
      await act.save();
    }
  }

  sendSuccess(res, actions.map(serializePendingAction));
}

export async function getActionById(req: Request, res: Response): Promise<void> {
  const action = await getPendingActionForUser(String(req.params.id), req.user!);
  sendSuccess(res, {
    ...serializePendingAction(action),
    executedAt: action.executedAt ? action.executedAt.toISOString() : null,
  });
}

export async function approveAction(req: Request, res: Response): Promise<void> {
  // Intentionally ignore req.body: proposed values come strictly from server-side PendingAction
  const result = await approvePendingAction(String(req.params.id), req.user!);

  sendSuccess(res, {
    action: {
      ...serializePendingAction(result.action),
      executedAt: result.action.executedAt ? result.action.executedAt.toISOString() : null,
    },
    candidate: {
      id: result.candidate._id.toString(),
      fullName: result.candidate.fullName,
      stage: result.candidate.stage,
      notes: result.candidate.notes,
      version: result.candidate.version,
    },
  });
}

export async function rejectAction(req: Request, res: Response): Promise<void> {
  const action = await rejectPendingAction(String(req.params.id), req.user!);

  sendSuccess(res, {
    action: {
      ...serializePendingAction(action),
      executedAt: null,
    },
  });
}
