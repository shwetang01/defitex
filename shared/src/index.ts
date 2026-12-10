export const USER_ROLES = ['ADMIN', 'RECRUITER', 'VIEWER'] as const;
export type UserRole = (typeof USER_ROLES)[number];

export const JOB_STATUSES = ['OPEN', 'CLOSED'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export const EMPLOYMENT_TYPES = ['FULL_TIME', 'PART_TIME', 'CONTRACT', 'INTERNSHIP'] as const;
export type EmploymentType = (typeof EMPLOYMENT_TYPES)[number];

export const HIRING_STAGES = [
  'APPLIED',
  'SCREENING',
  'INTERVIEW',
  'OFFER',
  'HIRED',
  'REJECTED',
] as const;
export type HiringStage = (typeof HIRING_STAGES)[number];

/**
 * Allowed stage transitions enforced identically across manual UI updates,
 * REST APIs, and AI-proposed safe actions.
 */
export const ALLOWED_STAGE_TRANSITIONS: Record<HiringStage, readonly HiringStage[]> = {
  APPLIED: ['SCREENING', 'REJECTED'],
  SCREENING: ['INTERVIEW', 'REJECTED'],
  INTERVIEW: ['OFFER', 'REJECTED'],
  OFFER: ['HIRED', 'REJECTED'],
  HIRED: [],
  REJECTED: ['APPLIED'],
};

export function isValidStageTransition(from: HiringStage, to: HiringStage): boolean {
  if (from === to) return false;
  return ALLOWED_STAGE_TRANSITIONS[from].includes(to);
}

export const ACTION_TYPES = ['STAGE_CHANGE', 'NOTES_UPDATE'] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

export const ACTION_STATUSES = ['PENDING', 'APPROVED', 'REJECTED', 'EXPIRED'] as const;
export type ActionStatus = (typeof ACTION_STATUSES)[number];

export const AUDIT_OUTCOMES = ['SUCCESS', 'FAILURE', 'DENIED'] as const;
export type AuditOutcome = (typeof AUDIT_OUTCOMES)[number];

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  meta?: Record<string, unknown>;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export type ApiResponse<T> = ApiSuccessResponse<T> | ApiErrorResponse;
