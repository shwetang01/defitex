import type { ClientSession } from 'mongoose';
import { isValidStageTransition, type HiringStage } from '@recruitflow/shared';
import { CandidateModel, type CandidateDocument } from '../models/candidate.model.js';
import type { AuthUser } from '../types/auth.js';
import { assertCanModifyRecord } from './authorization.service.js';
import { recordAuditLog } from './audit.service.js';
import { AppError } from '../utils/appError.js';

export interface StageChangeInput {
  candidateId: string;
  newStage: HiringStage;
  actor: AuthUser;
  expectedVersion?: number;
  reason?: string;
  actionName?: string;
  session?: ClientSession;
}

export async function applyCandidateStageChange(
  input: StageChangeInput,
): Promise<CandidateDocument> {
  const query = CandidateModel.findById(input.candidateId);
  if (input.session) {
    query.session(input.session);
  }
  const candidate = await query.exec();

  if (!candidate) {
    throw new AppError(404, 'CANDIDATE_NOT_FOUND', 'Candidate record not found.');
  }

  assertCanModifyRecord(input.actor, candidate.assignedRecruiterId, 'candidate');

  if (input.expectedVersion !== undefined && candidate.version !== input.expectedVersion) {
    throw new AppError(
      409,
      'STALE_CANDIDATE_VERSION',
      'Candidate record was modified by another operation. Please refresh and try again.',
      {
        expectedVersion: input.expectedVersion,
        currentVersion: candidate.version,
      },
    );
  }

  if (!isValidStageTransition(candidate.stage, input.newStage)) {
    throw new AppError(
      400,
      'INVALID_STAGE_TRANSITION',
      `Transition from ${candidate.stage} to ${input.newStage} is not allowed.`,
      {
        currentStage: candidate.stage,
        requestedStage: input.newStage,
      },
    );
  }

  const previousStage = candidate.stage;
  const previousVersion = candidate.version;

  candidate.stage = input.newStage;
  candidate.version = previousVersion + 1;

  await candidate.save({ session: input.session });

  await recordAuditLog({
    actor: input.actor,
    action: input.actionName ?? 'CANDIDATE_STAGE_CHANGE',
    targetEntity: 'Candidate',
    targetId: candidate._id.toString(),
    previousValue: { stage: previousStage, version: previousVersion },
    newValue: { stage: candidate.stage, version: candidate.version },
    outcome: 'SUCCESS',
    metadata: input.reason ? { reason: input.reason } : null,
    session: input.session,
  });

  return candidate;
}

export interface NotesUpdateInput {
  candidateId: string;
  notes: string;
  actor: AuthUser;
  expectedVersion?: number;
  reason?: string;
  actionName?: string;
  session?: ClientSession;
}

export async function applyCandidateNotesUpdate(
  input: NotesUpdateInput,
): Promise<CandidateDocument> {
  const query = CandidateModel.findById(input.candidateId);
  if (input.session) {
    query.session(input.session);
  }
  const candidate = await query.exec();

  if (!candidate) {
    throw new AppError(404, 'CANDIDATE_NOT_FOUND', 'Candidate record not found.');
  }

  assertCanModifyRecord(input.actor, candidate.assignedRecruiterId, 'candidate');

  if (input.expectedVersion !== undefined && candidate.version !== input.expectedVersion) {
    throw new AppError(
      409,
      'STALE_CANDIDATE_VERSION',
      'Candidate record was modified by another operation. Please refresh and try again.',
    );
  }

  const previousNotes = candidate.notes;
  const previousVersion = candidate.version;

  candidate.notes = input.notes;
  candidate.version = previousVersion + 1;

  await candidate.save({ session: input.session });

  await recordAuditLog({
    actor: input.actor,
    action: input.actionName ?? 'CANDIDATE_NOTES_UPDATE',
    targetEntity: 'Candidate',
    targetId: candidate._id.toString(),
    previousValue: { notes: previousNotes, version: previousVersion },
    newValue: { notes: candidate.notes, version: candidate.version },
    outcome: 'SUCCESS',
    metadata: input.reason ? { reason: input.reason } : null,
    session: input.session,
  });

  return candidate;
}
