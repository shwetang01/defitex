import { HIRING_STAGES, type HiringStage } from '@recruitflow/shared';
import { CandidateModel } from '../models/candidate.model.js';
import { JobModel } from '../models/job.model.js';
import type { AuthUser } from '../types/auth.js';
import { buildCandidateScopeFilter, buildJobScopeFilter } from './authorization.service.js';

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
    updatedAt: Date;
  }>;
}

export async function getDashboardStats(user: AuthUser): Promise<DashboardStats> {
  const jobScope = buildJobScopeFilter(user);
  const candidateScope = buildCandidateScopeFilter(user);

  const [totalJobs, openJobs, totalCandidates, stageAgg, recentCandidates] = await Promise.all([
    JobModel.countDocuments(jobScope),
    JobModel.countDocuments({ ...jobScope, status: 'OPEN' }),
    CandidateModel.countDocuments(candidateScope),
    CandidateModel.aggregate<{ _id: HiringStage; count: number }>([
      { $match: candidateScope },
      { $group: { _id: '$stage', count: { $sum: 1 } } },
    ]),
    CandidateModel.find(candidateScope)
      .sort({ updatedAt: -1 })
      .limit(5)
      .select('fullName stage noticePeriodDays skills updatedAt')
      .lean(),
  ]);

  const countByStage = new Map<HiringStage, number>();
  for (const row of stageAgg) {
    countByStage.set(row._id, row.count);
  }

  const stageDistribution = HIRING_STAGES.map((stage) => ({
    stage,
    count: countByStage.get(stage) ?? 0,
  }));

  return {
    totalCandidates,
    openJobs,
    totalJobs,
    interviewsCount: countByStage.get('INTERVIEW') ?? 0,
    offersCount: countByStage.get('OFFER') ?? 0,
    stageDistribution,
    recentCandidates: recentCandidates.map((c) => ({
      id: c._id.toString(),
      fullName: c.fullName,
      stage: c.stage,
      noticePeriodDays: c.noticePeriodDays,
      skills: c.skills,
      updatedAt: c.updatedAt,
    })),
  };
}
