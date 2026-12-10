import type { ClientSession } from 'mongoose';
import type { AuditOutcome, UserRole } from '@recruitflow/shared';
import { AuditLogModel } from '../models/auditLog.model.js';
import type { AuthUser } from '../types/auth.js';
import { redactSensitiveData } from '../utils/logger.js';

export interface RecordAuditInput {
  actor?: AuthUser | null;
  action: string;
  targetEntity: string;
  targetId?: string | null;
  previousValue?: Record<string, unknown> | null;
  newValue?: Record<string, unknown> | null;
  outcome: AuditOutcome;
  metadata?: Record<string, unknown> | null;
  session?: ClientSession;
}

export async function recordAuditLog(input: RecordAuditInput): Promise<void> {
  const doc = {
    actorId: input.actor ? input.actor.id : null,
    actorName: input.actor ? input.actor.name : null,
    actorRole: input.actor ? (input.actor.role as UserRole) : null,
    action: input.action,
    targetEntity: input.targetEntity,
    targetId: input.targetId ?? null,
    previousValue: input.previousValue
      ? (redactSensitiveData(input.previousValue) as Record<string, unknown>)
      : null,
    newValue: input.newValue
      ? (redactSensitiveData(input.newValue) as Record<string, unknown>)
      : null,
    outcome: input.outcome,
    metadata: input.metadata
      ? (redactSensitiveData(input.metadata) as Record<string, unknown>)
      : null,
    timestamp: new Date(),
  };

  if (input.session) {
    await AuditLogModel.create([doc], { session: input.session });
  } else {
    await AuditLogModel.create(doc);
  }
}
