import type {
  ActionStatus,
  ActionType,
  AuditOutcome,
  EmploymentType,
  HiringStage,
  JobStatus,
  UserRole,
} from '@recruitflow/shared';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
}

export interface JobRecord {
  id: string;
  title: string;
  department: string;
  location: string;
  employmentType: EmploymentType;
  description: string;
  status: JobStatus;
  assignedRecruiterId: string;
  assignedRecruiter?: { id: string; name: string; email: string };
  candidateCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface CandidateRecord {
  id: string;
  fullName: string;
  email: string;
  phone: string | null;
  jobId: string;
  job?: { id: string; title: string; department: string };
  skills: string[];
  yearsOfExperience: number;
  noticePeriodDays: number | null;
  stage: HiringStage;
  notes: string;
  assignedRecruiterId: string;
  assignedRecruiter?: { id: string; name: string; email: string };
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface DashboardStats {
  totalCandidates: number;
  openJobs: number;
  totalJobs: number;
  interviewsCount: number;
  offersCount: number;
  stageDistribution: Array<{ stage: HiringStage; count: number }>;
  recentCandidates: Array<{
    id: string;
    fullName: string;
    stage: HiringStage;
    noticePeriodDays: number | null;
    skills: string[];
    updatedAt: string;
  }>;
}

export interface AuditLogRecord {
  id: string;
  actorId: string | null;
  actorName: string | null;
  actorRole: UserRole | null;
  action: string;
  targetEntity: string;
  targetId: string | null;
  previousValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  outcome: AuditOutcome;
  metadata: Record<string, unknown> | null;
  timestamp: string;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface PendingActionRecord {
  actionId: string;
  actionType: ActionType;
  targetCandidateId: string;
  candidateName: string;
  previousValue: Record<string, unknown>;
  proposedValue: Record<string, unknown>;
  candidateVersion: number;
  reason: string;
  status: ActionStatus;
  expiresAt: string;
  executedAt: string | null;
  createdAt: string;
}
