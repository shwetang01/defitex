import crypto from 'node:crypto';
import mongoose from 'mongoose';
import { isValidStageTransition, type ActionType, type HiringStage } from '@recruitflow/shared';
import { CandidateModel } from '../models/candidate.model.js';
import {
  PendingActionModel,
  type PendingActionDocument,
} from '../models/pendingAction.model.js';
import type { AuthUser } from '../types/auth.js';
import { recordAuditLog } from './audit.service.js';
import { assertCanModifyRecord } from './authorization.service.js';
import { applyCandidateNotesUpdate, applyCandidateStageChange } from './candidate.service.js';
import { AppError } from '../utils/appError.js';

const PENDING_ACTION_TTL_MS = 15 * 60 * 1000;

export function computeActionPayloadHash(input: {
  actionId: string;
  requestingUserId: string;
  actionType: ActionType;
  targetCandidateId: string;
  previousValue: Record<string, unknown>;
  proposedValue: Record<string, unknown>;
  candidateVersion: number;
}): string {
  const canonical = JSON.stringify({
    actionId: input.actionId,
    requestingUserId: input.requestingUserId,
    actionType: input.actionType,
    targetCandidateId: input.targetCandidateId,
    previousValue: input.previousValue,
    proposedValue: input.proposedValue,
    candidateVersion: input.candidateVersion,
  });
  return crypto.createHash('sha256').update(canonical).digest('hex');
}

export async function createStageChangeProposal({
  user,
  candidateId,
  newStage,
  reason,
}: {
  user: AuthUser;
  candidateId: string;
  newStage: HiringStage;
  reason?: string;
}): Promise<PendingActionDocument> {
  const candidate = await CandidateModel.findById(candidateId).exec();
  if (!candidate) {
    throw new AppError(404, 'CANDIDATE_NOT_FOUND', 'Candidate record not found.');
  }

  assertCanModifyRecord(user, candidate.assignedRecruiterId, 'candidate');

  if (!isValidStageTransition(candidate.stage, newStage)) {
    throw new AppError(
      400,
      'INVALID_STAGE_TRANSITION',
      `Transition from ${candidate.stage} to ${newStage} is not allowed.`,
    );
  }

  const actionId = crypto.randomUUID();
  const previousValue = { stage: candidate.stage };
  const proposedValue = { stage: newStage };
  const payloadHash = computeActionPayloadHash({
    actionId,
    requestingUserId: user.id,
    actionType: 'STAGE_CHANGE',
    targetCandidateId: candidate._id.toString(),
    previousValue,
    proposedValue,
    candidateVersion: candidate.version,
  });

  const pendingAction = await PendingActionModel.create({
    actionId,
    requestingUserId: user.id,
    actionType: 'STAGE_CHANGE',
    targetCandidateId: candidate._id,
    candidateName: candidate.fullName,
    previousValue,
    proposedValue,
    candidateVersion: candidate.version,
    payloadHash,
    reason: reason?.trim() ?? '',
    status: 'PENDING',
    expiresAt: new Date(Date.now() + PENDING_ACTION_TTL_MS),
    executedAt: null,
  });

  await recordAuditLog({
    actor: user,
    action: 'AI_ACTION_PROPOSED',
    targetEntity: 'PendingAction',
    targetId: pendingAction.actionId,
    previousValue,
    newValue: {
      ...proposedValue,
      candidateId: candidate._id.toString(),
      candidateVersion: candidate.version,
    },
    outcome: 'SUCCESS',
    metadata: reason ? { reason } : null,
  });

  return pendingAction;
}

export async function createNotesUpdateProposal({
  user,
  candidateId,
  notes,
  reason,
}: {
  user: AuthUser;
  candidateId: string;
  notes: string;
  reason?: string;
}): Promise<PendingActionDocument> {
  const candidate = await CandidateModel.findById(candidateId).exec();
  if (!candidate) {
    throw new AppError(404, 'CANDIDATE_NOT_FOUND', 'Candidate record not found.');
  }

  assertCanModifyRecord(user, candidate.assignedRecruiterId, 'candidate');

  const trimmedNotes = notes.trim();
  if (!trimmedNotes) {
    throw new AppError(400, 'INVALID_NOTES', 'Proposed notes cannot be empty.');
  }

  const actionId = crypto.randomUUID();
  const previousValue = { notes: candidate.notes };
  const proposedValue = { notes: trimmedNotes };
  const payloadHash = computeActionPayloadHash({
    actionId,
    requestingUserId: user.id,
    actionType: 'NOTES_UPDATE',
    targetCandidateId: candidate._id.toString(),
    previousValue,
    proposedValue,
    candidateVersion: candidate.version,
  });

  const pendingAction = await PendingActionModel.create({
    actionId,
    requestingUserId: user.id,
    actionType: 'NOTES_UPDATE',
    targetCandidateId: candidate._id,
    candidateName: candidate.fullName,
    previousValue,
    proposedValue,
    candidateVersion: candidate.version,
    payloadHash,
    reason: reason?.trim() ?? '',
    status: 'PENDING',
    expiresAt: new Date(Date.now() + PENDING_ACTION_TTL_MS),
    executedAt: null,
  });

  await recordAuditLog({
    actor: user,
    action: 'AI_ACTION_PROPOSED',
    targetEntity: 'PendingAction',
    targetId: pendingAction.actionId,
    previousValue: { notesLength: candidate.notes.length },
    newValue: {
      notesLength: trimmedNotes.length,
      candidateId: candidate._id.toString(),
      candidateVersion: candidate.version,
    },
    outcome: 'SUCCESS',
    metadata: reason ? { reason } : null,
  });

  return pendingAction;
}

export async function getPendingActionForUser(
  actionId: string,
  user: AuthUser,
): Promise<PendingActionDocument> {
  const action = await PendingActionModel.findOne({ actionId }).exec();
  if (!action) {
    throw new AppError(404, 'ACTION_NOT_FOUND', 'Pending action not found.');
  }
  if (action.requestingUserId.toString() !== user.id && user.role !== 'ADMIN') {
    throw new AppError(403, 'FORBIDDEN', 'You do not have permission to view this pending action.');
  }
  if (action.status === 'PENDING' && action.expiresAt.getTime() <= Date.now()) {
    action.status = 'EXPIRED';
    await action.save();
  }
  return action;
}

export async function approvePendingAction(actionId: string, user: AuthUser) {
  const session = await mongoose.startSession();
  let updatedCandidate;
  let updatedAction: PendingActionDocument | null = null;

  try {
    await session.withTransaction(async () => {
      const action = await PendingActionModel.findOne({ actionId }).session(session).exec();
      if (!action) {
        throw new AppError(404, 'ACTION_NOT_FOUND', 'Pending action not found.');
      }

      if (action.requestingUserId.toString() !== user.id) {
        await recordAuditLog({
          actor: user,
          action: 'AI_ACTION_APPROVE_DENIED',
          targetEntity: 'PendingAction',
          targetId: actionId,
          outcome: 'DENIED',
          metadata: { reason: 'Action belongs to another user' },
        });
        throw new AppError(
          403,
          'FORBIDDEN',
          'Only the user who requested this action can approve it.',
        );
      }

      if (action.status !== 'PENDING' || action.executedAt !== null) {
        throw new AppError(
          409,
          'ACTION_ALREADY_PROCESSED',
          `This action cannot be approved because its status is ${action.status}.`,
        );
      }

      if (action.expiresAt.getTime() <= Date.now()) {
        action.status = 'EXPIRED';
        await action.save({ session });
        throw new AppError(410, 'ACTION_EXPIRED', 'This pending action has expired.');
      }

      const expectedHash = computeActionPayloadHash({
        actionId: action.actionId,
        requestingUserId: action.requestingUserId.toString(),
        actionType: action.actionType,
        targetCandidateId: action.targetCandidateId.toString(),
        previousValue: action.previousValue,
        proposedValue: action.proposedValue,
        candidateVersion: action.candidateVersion,
      });

      if (expectedHash !== action.payloadHash) {
        throw new AppError(
          409,
          'ACTION_INTEGRITY_ERROR',
          'Pending action integrity check failed; payload was altered.',
        );
      }

      // Atomically claim PENDING -> APPROVED inside the transaction
      const claimed = await PendingActionModel.findOneAndUpdate(
        { actionId: action.actionId, status: 'PENDING', executedAt: null },
        { $set: { status: 'APPROVED', executedAt: new Date() } },
        { new: true, session },
      ).exec();

      if (!claimed) {
        throw new AppError(
          409,
          'ACTION_ALREADY_PROCESSED',
          'Action was already approved or rejected concurrently.',
        );
      }

      if (action.actionType === 'STAGE_CHANGE') {
        const proposedStage = action.proposedValue.stage as HiringStage;
        updatedCandidate = await applyCandidateStageChange({
          candidateId: action.targetCandidateId.toString(),
          newStage: proposedStage,
          actor: user,
          expectedVersion: action.candidateVersion,
          reason: action.reason || `Approved AI action ${action.actionId}`,
          actionName: 'AI_ACTION_APPROVED',
          session,
        });
      } else if (action.actionType === 'NOTES_UPDATE') {
        const proposedNotes = String(action.proposedValue.notes ?? '');
        updatedCandidate = await applyCandidateNotesUpdate({
          candidateId: action.targetCandidateId.toString(),
          notes: proposedNotes,
          actor: user,
          expectedVersion: action.candidateVersion,
          reason: action.reason || `Approved AI action ${action.actionId}`,
          actionName: 'AI_ACTION_APPROVED',
          session,
        });
      } else {
        throw new AppError(400, 'UNSUPPORTED_ACTION_TYPE', 'Unsupported pending action type.');
      }

      updatedAction = claimed;
    });
  } finally {
    await session.endSession();
  }

  return {
    action: updatedAction!,
    candidate: updatedCandidate!,
  };
}

export async function rejectPendingAction(actionId: string, user: AuthUser) {
  const action = await PendingActionModel.findOne({ actionId }).exec();
  if (!action) {
    throw new AppError(404, 'ACTION_NOT_FOUND', 'Pending action not found.');
  }

  if (action.requestingUserId.toString() !== user.id) {
    throw new AppError(403, 'FORBIDDEN', 'Only the user who requested this action can reject it.');
  }

  if (action.status !== 'PENDING') {
    throw new AppError(
      409,
      'ACTION_ALREADY_PROCESSED',
      `This action cannot be rejected because its status is ${action.status}.`,
    );
  }

  action.status = 'REJECTED';
  await action.save();

  await recordAuditLog({
    actor: user,
    action: 'AI_ACTION_REJECTED',
    targetEntity: 'PendingAction',
    targetId: action.actionId,
    previousValue: action.previousValue,
    newValue: { status: 'REJECTED' },
    outcome: 'SUCCESS',
  });

  return action;
}
