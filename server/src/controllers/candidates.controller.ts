import type { Request, Response } from 'express';
import mongoose, { Types } from 'mongoose';
import { CandidateModel } from '../models/candidate.model.js';
import { JobModel } from '../models/job.model.js';
import { recordAuditLog } from '../services/audit.service.js';
import {
  assertCanCreateRecruitmentRecord,
  assertCanModifyRecord,
  assertCanReadRecord,
  buildCandidateScopeFilter,
} from '../services/authorization.service.js';
import { applyCandidateStageChange } from '../services/candidate.service.js';
import { AppError } from '../utils/appError.js';
import { sendSuccess } from '../utils/apiResponse.js';
import { escapeRegex } from '../utils/regex.js';
import {
  createCandidateSchema,
  listCandidatesQuerySchema,
  objectIdSchema,
  updateCandidateSchema,
  updateCandidateStageSchema,
} from '../validators/recruitment.validator.js';

function formatCandidateResponse(doc: {
  _id: Types.ObjectId;
  fullName: string;
  email: string;
  phone: string | null;
  jobId: Types.ObjectId | { _id: Types.ObjectId; title: string; department?: string };
  skills: string[];
  yearsOfExperience: number;
  noticePeriodDays: number | null;
  stage: string;
  notes: string;
  assignedRecruiterId: Types.ObjectId | { _id: Types.ObjectId; name: string; email: string };
  version: number;
  createdAt: Date;
  updatedAt: Date;
}) {
  const jobObj =
    typeof doc.jobId === 'object' && 'title' in doc.jobId
      ? {
          id: doc.jobId._id.toString(),
          title: doc.jobId.title,
          department: doc.jobId.department ?? '',
        }
      : { id: doc.jobId.toString(), title: '', department: '' };

  const recruiterObj =
    typeof doc.assignedRecruiterId === 'object' && 'name' in doc.assignedRecruiterId
      ? {
          id: doc.assignedRecruiterId._id.toString(),
          name: doc.assignedRecruiterId.name,
          email: doc.assignedRecruiterId.email,
        }
      : { id: doc.assignedRecruiterId.toString(), name: '', email: '' };

  return {
    id: doc._id.toString(),
    fullName: doc.fullName,
    email: doc.email,
    phone: doc.phone,
    jobId: jobObj.id,
    job: jobObj,
    skills: doc.skills,
    yearsOfExperience: doc.yearsOfExperience,
    noticePeriodDays: doc.noticePeriodDays,
    stage: doc.stage,
    notes: doc.notes,
    assignedRecruiterId: recruiterObj.id,
    assignedRecruiter: recruiterObj,
    version: doc.version,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

export async function listCandidates(req: Request, res: Response): Promise<void> {
  const query = listCandidatesQuerySchema.parse(req.query);
  const user = req.user!;
  const filter: Record<string, unknown> = { ...buildCandidateScopeFilter(user) };

  if (query.jobId) {
    filter.jobId = new Types.ObjectId(query.jobId);
  }
  if (query.stage) {
    filter.stage = query.stage;
  }
  if (query.noticePeriodMax !== undefined) {
    filter.noticePeriodDays = mongoose.trusted({ $ne: null, $lte: query.noticePeriodMax });
  }
  if (query.skill) {
    filter.skills = new RegExp(escapeRegex(query.skill), 'i');
  }
  if (query.search) {
    const safeRegex = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [{ fullName: safeRegex }, { email: safeRegex }, { skills: safeRegex }];
  }

  const skip = (query.page - 1) * query.limit;

  const [candidates, total] = await Promise.all([
    CandidateModel.find(filter)
      .populate('jobId', 'title department')
      .populate('assignedRecruiterId', 'name email')
      .sort({ updatedAt: -1 })
      .skip(skip)
      .limit(query.limit)
      .lean(),
    CandidateModel.countDocuments(filter),
  ]);

  sendSuccess(
    res,
    candidates.map((c) => formatCandidateResponse(c as never)),
    200,
    {
      page: query.page,
      limit: query.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / query.limit)),
    },
  );
}

export async function getCandidateById(req: Request, res: Response): Promise<void> {
  const id = objectIdSchema.parse(req.params.id);
  const candidate = await CandidateModel.findById(id)
    .populate('jobId', 'title department')
    .populate('assignedRecruiterId', 'name email')
    .lean();

  if (!candidate) {
    throw new AppError(404, 'CANDIDATE_NOT_FOUND', 'Candidate record not found.');
  }

  const recruiterId =
    typeof candidate.assignedRecruiterId === 'object' && '_id' in candidate.assignedRecruiterId
      ? (candidate.assignedRecruiterId as { _id: Types.ObjectId })._id
      : (candidate.assignedRecruiterId as Types.ObjectId);

  assertCanReadRecord(req.user!, recruiterId, 'candidate');

  sendSuccess(res, formatCandidateResponse(candidate as never));
}

export async function createCandidate(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  assertCanCreateRecruitmentRecord(user);

  const input = createCandidateSchema.parse(req.body);
  const job = await JobModel.findById(input.jobId).lean();
  if (!job) {
    throw new AppError(404, 'JOB_NOT_FOUND', 'Associated job opening not found.');
  }

  assertCanModifyRecord(user, job.assignedRecruiterId, 'job');

  const assignedRecruiterId =
    user.role === 'ADMIN' && input.assignedRecruiterId
      ? input.assignedRecruiterId
      : job.assignedRecruiterId.toString();

  const duplicate = await CandidateModel.findOne({
    email: input.email,
    jobId: input.jobId,
  }).lean();
  if (duplicate) {
    throw new AppError(
      409,
      'DUPLICATE_CANDIDATE',
      'A candidate with this email is already applied to the selected job.',
    );
  }

  const created = await CandidateModel.create({
    fullName: input.fullName,
    email: input.email,
    phone: input.phone ?? null,
    jobId: input.jobId,
    skills: input.skills,
    yearsOfExperience: input.yearsOfExperience,
    noticePeriodDays: input.noticePeriodDays ?? null,
    stage: input.stage,
    notes: input.notes,
    assignedRecruiterId,
    version: 1,
  });

  await recordAuditLog({
    actor: user,
    action: 'CANDIDATE_CREATE',
    targetEntity: 'Candidate',
    targetId: created._id.toString(),
    newValue: {
      fullName: created.fullName,
      jobId: created.jobId.toString(),
      stage: created.stage,
    },
    outcome: 'SUCCESS',
  });

  const populated = await CandidateModel.findById(created._id)
    .populate('jobId', 'title department')
    .populate('assignedRecruiterId', 'name email')
    .lean();

  sendSuccess(res, formatCandidateResponse(populated as never), 201);
}

export async function updateCandidate(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  const id = objectIdSchema.parse(req.params.id);
  const input = updateCandidateSchema.parse(req.body);

  const candidate = await CandidateModel.findById(id);
  if (!candidate) {
    throw new AppError(404, 'CANDIDATE_NOT_FOUND', 'Candidate record not found.');
  }

  assertCanModifyRecord(user, candidate.assignedRecruiterId, 'candidate');

  if (input.expectedVersion !== undefined && candidate.version !== input.expectedVersion) {
    throw new AppError(
      409,
      'STALE_CANDIDATE_VERSION',
      'Candidate record has changed since it was loaded. Refresh and try again.',
    );
  }

  if (input.jobId && input.jobId !== candidate.jobId.toString()) {
    const newJob = await JobModel.findById(input.jobId).lean();
    if (!newJob) {
      throw new AppError(404, 'JOB_NOT_FOUND', 'Target job opening not found.');
    }
    assertCanModifyRecord(user, newJob.assignedRecruiterId, 'job');
    candidate.jobId = new Types.ObjectId(input.jobId);
  }

  const previousValue = {
    fullName: candidate.fullName,
    skills: candidate.skills,
    noticePeriodDays: candidate.noticePeriodDays,
    yearsOfExperience: candidate.yearsOfExperience,
  };

  if (input.fullName !== undefined) candidate.fullName = input.fullName;
  if (input.email !== undefined) candidate.email = input.email;
  if (input.phone !== undefined) candidate.phone = input.phone;
  if (input.skills !== undefined) candidate.skills = input.skills;
  if (input.yearsOfExperience !== undefined) candidate.yearsOfExperience = input.yearsOfExperience;
  if (input.noticePeriodDays !== undefined) candidate.noticePeriodDays = input.noticePeriodDays;
  if (input.notes !== undefined) candidate.notes = input.notes;
  if (user.role === 'ADMIN' && input.assignedRecruiterId !== undefined) {
    candidate.assignedRecruiterId = new Types.ObjectId(input.assignedRecruiterId);
  }

  candidate.version += 1;
  await candidate.save();

  await recordAuditLog({
    actor: user,
    action: 'CANDIDATE_UPDATE',
    targetEntity: 'Candidate',
    targetId: candidate._id.toString(),
    previousValue,
    newValue: {
      fullName: candidate.fullName,
      skills: candidate.skills,
      noticePeriodDays: candidate.noticePeriodDays,
      yearsOfExperience: candidate.yearsOfExperience,
      version: candidate.version,
    },
    outcome: 'SUCCESS',
  });

  const populated = await CandidateModel.findById(candidate._id)
    .populate('jobId', 'title department')
    .populate('assignedRecruiterId', 'name email')
    .lean();

  sendSuccess(res, formatCandidateResponse(populated as never));
}

export async function updateCandidateStage(req: Request, res: Response): Promise<void> {
  const id = objectIdSchema.parse(req.params.id);
  const input = updateCandidateStageSchema.parse(req.body);

  const updated = await applyCandidateStageChange({
    candidateId: id,
    newStage: input.stage,
    actor: req.user!,
    expectedVersion: input.expectedVersion,
    reason: input.reason,
  });

  const populated = await CandidateModel.findById(updated._id)
    .populate('jobId', 'title department')
    .populate('assignedRecruiterId', 'name email')
    .lean();

  sendSuccess(res, formatCandidateResponse(populated as never));
}

export async function deleteCandidate(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  const id = objectIdSchema.parse(req.params.id);

  const candidate = await CandidateModel.findById(id);
  if (!candidate) {
    throw new AppError(404, 'CANDIDATE_NOT_FOUND', 'Candidate record not found.');
  }

  assertCanModifyRecord(user, candidate.assignedRecruiterId, 'candidate');

  await candidate.deleteOne();

  await recordAuditLog({
    actor: user,
    action: 'CANDIDATE_DELETE',
    targetEntity: 'Candidate',
    targetId: id,
    previousValue: {
      fullName: candidate.fullName,
      stage: candidate.stage,
      jobId: candidate.jobId.toString(),
    },
    outcome: 'SUCCESS',
  });

  sendSuccess(res, { deletedId: id });
}
