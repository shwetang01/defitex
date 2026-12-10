import type { Request, Response } from 'express';
import { AuditLogModel } from '../models/auditLog.model.js';
import { sendSuccess } from '../utils/apiResponse.js';

export async function listAuditLogs(req: Request, res: Response): Promise<void> {
  const page = Math.max(1, Number(req.query.page ?? 1) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 25) || 25));
  const action = typeof req.query.action === 'string' && req.query.action.trim() ? req.query.action.trim() : undefined;
  const targetEntity =
    typeof req.query.targetEntity === 'string' && req.query.targetEntity.trim()
      ? req.query.targetEntity.trim()
      : undefined;

  const filter: Record<string, unknown> = {};
  if (action) filter.action = action;
  if (targetEntity) filter.targetEntity = targetEntity;

  // Recruiters see their own audit trail; Admins and Viewers see system audit trail
  if (req.user?.role === 'RECRUITER') {
    filter.actorId = req.user.id;
  }

  const [logs, total] = await Promise.all([
    AuditLogModel.find(filter)
      .sort({ timestamp: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .lean(),
    AuditLogModel.countDocuments(filter),
  ]);

  sendSuccess(
    res,
    logs.map((log) => ({
      id: log._id.toString(),
      actorId: log.actorId ? log.actorId.toString() : null,
      actorName: log.actorName,
      actorRole: log.actorRole,
      action: log.action,
      targetEntity: log.targetEntity,
      targetId: log.targetId,
      previousValue: log.previousValue,
      newValue: log.newValue,
      outcome: log.outcome,
      metadata: log.metadata,
      timestamp: log.timestamp,
    })),
    200,
    {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
  );
}
