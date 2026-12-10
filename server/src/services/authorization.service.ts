import { Types } from 'mongoose';
import type { AuthUser } from '../types/auth.js';
import { AppError } from '../utils/appError.js';

/**
 * Centralized authorization rules shared identically by manual REST APIs
 * and AI agent tool handlers.
 */
export function buildJobScopeFilter(user: AuthUser): Record<string, unknown> {
  if (user.role === 'ADMIN' || user.role === 'VIEWER') {
    return {};
  }
  return { assignedRecruiterId: new Types.ObjectId(user.id) };
}

export function buildCandidateScopeFilter(user: AuthUser): Record<string, unknown> {
  if (user.role === 'ADMIN' || user.role === 'VIEWER') {
    return {};
  }
  return { assignedRecruiterId: new Types.ObjectId(user.id) };
}

export function canReadRecord(user: AuthUser, assignedRecruiterId: Types.ObjectId | string): boolean {
  if (user.role === 'ADMIN' || user.role === 'VIEWER') {
    return true;
  }
  return assignedRecruiterId.toString() === user.id;
}

export function canModifyRecord(user: AuthUser, assignedRecruiterId: Types.ObjectId | string): boolean {
  if (user.role === 'ADMIN') {
    return true;
  }
  if (user.role === 'RECRUITER') {
    return assignedRecruiterId.toString() === user.id;
  }
  return false;
}

export function assertCanReadRecord(
  user: AuthUser,
  assignedRecruiterId: Types.ObjectId | string,
  entityName = 'record',
): void {
  if (!canReadRecord(user, assignedRecruiterId)) {
    throw new AppError(403, 'FORBIDDEN', `You do not have permission to view this ${entityName}.`);
  }
}

export function assertCanModifyRecord(
  user: AuthUser,
  assignedRecruiterId: Types.ObjectId | string,
  entityName = 'record',
): void {
  if (!canModifyRecord(user, assignedRecruiterId)) {
    throw new AppError(
      403,
      'FORBIDDEN',
      `You do not have permission to modify this ${entityName}.`,
    );
  }
}

export function assertCanCreateRecruitmentRecord(user: AuthUser): void {
  if (user.role !== 'ADMIN' && user.role !== 'RECRUITER') {
    throw new AppError(403, 'FORBIDDEN', 'Viewers have read-only access and cannot modify records.');
  }
}
