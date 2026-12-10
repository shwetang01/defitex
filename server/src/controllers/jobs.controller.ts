import type { Request, Response } from 'express';
import { Types } from 'mongoose';
import { CandidateModel } from '../models/candidate.model.js';
import { JobModel } from '../models/job.model.js';
import { UserModel } from '../models/user.model.js';
import { recordAuditLog } from '../services/audit.service.js';
import {
  assertCanCreateRecruitmentRecord,
  assertCanModifyRecord,
  assertCanReadRecord,
  buildJobScopeFilter,
} from '../services/authorization.service.js';
import { AppError } from '../utils/appError.js';
import { sendSuccess } from '../utils/apiResponse.js';
import { escapeRegex } from '../utils/regex.js';
import {
  createJobSchema,
  listJobsQuerySchema,
  objectIdSchema,
  updateJobSchema,
} from '../validators/recruitment.validator.js';

export async function listJobs(req: Request, res: Response): Promise<void> {
  const query = listJobsQuerySchema.parse(req.query);
  const user = req.user!;
  const filter: Record<string, unknown> = { ...buildJobScopeFilter(user) };

  if (query.status) {
    filter.status = query.status;
  }
  if (query.department) {
    filter.department = new RegExp(`^${escapeRegex(query.department)}$`, 'i');
  }
  if (query.search) {
    const safeSearch = new RegExp(escapeRegex(query.search), 'i');
    filter.$or = [{ title: safeSearch }, { department: safeSearch }, { location: safeSearch }];
  }

  const jobs = await JobModel.find(filter)
    .populate('assignedRecruiterId', 'name email role')
    .sort({ createdAt: -1 })
    .lean();

  const jobIds = jobs.map((j) => j._id);
  const candidateCounts = await CandidateModel.aggregate<{ _id: Types.ObjectId; count: number }>([
    { $match: { jobId: { $in: jobIds } } },
    { $group: { _id: '$jobId', count: { $sum: 1 } } },
  ]);

  const countMap = new Map<string, number>();
  for (const row of candidateCounts) {
    countMap.set(row._id.toString(), row.count);
  }

  sendSuccess(
    res,
    jobs.map((job) => {
      const recruiter = job.assignedRecruiterId as unknown as
        | { _id: Types.ObjectId; name: string; email: string }
        | Types.ObjectId;
      const recruiterObj =
        recruiter && typeof recruiter === 'object' && 'name' in recruiter
          ? { id: recruiter._id.toString(), name: recruiter.name, email: recruiter.email }
          : { id: String(recruiter), name: 'Unknown', email: '' };

      return {
        id: job._id.toString(),
        title: job.title,
        department: job.department,
        location: job.location,
        employmentType: job.employmentType,
        description: job.description,
        status: job.status,
        assignedRecruiterId: recruiterObj.id,
        assignedRecruiter: recruiterObj,
        candidateCount: countMap.get(job._id.toString()) ?? 0,
        createdAt: job.createdAt,
        updatedAt: job.updatedAt,
      };
    }),
  );
}

export async function getJobById(req: Request, res: Response): Promise<void> {
  const id = objectIdSchema.parse(req.params.id);
  const job = await JobModel.findById(id).populate('assignedRecruiterId', 'name email').lean();

  if (!job) {
    throw new AppError(404, 'JOB_NOT_FOUND', 'Job opening not found.');
  }

  const recruiterId =
    typeof job.assignedRecruiterId === 'object' && '_id' in job.assignedRecruiterId
      ? (job.assignedRecruiterId as { _id: Types.ObjectId })._id
      : (job.assignedRecruiterId as Types.ObjectId);

  assertCanReadRecord(req.user!, recruiterId, 'job');

  const candidateCount = await CandidateModel.countDocuments({ jobId: job._id });

  sendSuccess(res, {
    id: job._id.toString(),
    title: job.title,
    department: job.department,
    location: job.location,
    employmentType: job.employmentType,
    description: job.description,
    status: job.status,
    assignedRecruiterId: recruiterId.toString(),
    candidateCount,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  });
}

export async function createJob(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  assertCanCreateRecruitmentRecord(user);

  const input = createJobSchema.parse(req.body);
  const assignedRecruiterId =
    user.role === 'ADMIN' && input.assignedRecruiterId ? input.assignedRecruiterId : user.id;

  const recruiterExists = await UserModel.exists({ _id: assignedRecruiterId });
  if (!recruiterExists) {
    throw new AppError(400, 'INVALID_RECRUITER', 'Assigned recruiter account does not exist.');
  }

  const created = await JobModel.create({
    title: input.title,
    department: input.department,
    location: input.location,
    employmentType: input.employmentType,
    description: input.description,
    status: input.status,
    assignedRecruiterId,
  });

  await recordAuditLog({
    actor: user,
    action: 'JOB_CREATE',
    targetEntity: 'Job',
    targetId: created._id.toString(),
    newValue: {
      title: created.title,
      department: created.department,
      status: created.status,
    },
    outcome: 'SUCCESS',
  });

  sendSuccess(
    res,
    {
      id: created._id.toString(),
      title: created.title,
      department: created.department,
      location: created.location,
      employmentType: created.employmentType,
      description: created.description,
      status: created.status,
      assignedRecruiterId: created.assignedRecruiterId.toString(),
      candidateCount: 0,
      createdAt: created.createdAt,
      updatedAt: created.updatedAt,
    },
    201,
  );
}

export async function updateJob(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  const id = objectIdSchema.parse(req.params.id);
  const input = updateJobSchema.parse(req.body);

  const job = await JobModel.findById(id);
  if (!job) {
    throw new AppError(404, 'JOB_NOT_FOUND', 'Job opening not found.');
  }

  assertCanModifyRecord(user, job.assignedRecruiterId, 'job');

  const previousValue = {
    title: job.title,
    status: job.status,
    department: job.department,
    location: job.location,
  };

  if (input.title !== undefined) job.title = input.title;
  if (input.department !== undefined) job.department = input.department;
  if (input.location !== undefined) job.location = input.location;
  if (input.employmentType !== undefined) job.employmentType = input.employmentType;
  if (input.description !== undefined) job.description = input.description;
  if (input.status !== undefined) job.status = input.status;
  if (user.role === 'ADMIN' && input.assignedRecruiterId !== undefined) {
    const recruiterExists = await UserModel.exists({ _id: input.assignedRecruiterId });
    if (!recruiterExists) {
      throw new AppError(400, 'INVALID_RECRUITER', 'Assigned recruiter account does not exist.');
    }
    job.assignedRecruiterId = new Types.ObjectId(input.assignedRecruiterId);
  }

  await job.save();

  await recordAuditLog({
    actor: user,
    action: 'JOB_UPDATE',
    targetEntity: 'Job',
    targetId: job._id.toString(),
    previousValue,
    newValue: {
      title: job.title,
      status: job.status,
      department: job.department,
      location: job.location,
    },
    outcome: 'SUCCESS',
  });

  const candidateCount = await CandidateModel.countDocuments({ jobId: job._id });

  sendSuccess(res, {
    id: job._id.toString(),
    title: job.title,
    department: job.department,
    location: job.location,
    employmentType: job.employmentType,
    description: job.description,
    status: job.status,
    assignedRecruiterId: job.assignedRecruiterId.toString(),
    candidateCount,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  });
}

export async function deleteJob(req: Request, res: Response): Promise<void> {
  const user = req.user!;
  const id = objectIdSchema.parse(req.params.id);

  const job = await JobModel.findById(id);
  if (!job) {
    throw new AppError(404, 'JOB_NOT_FOUND', 'Job opening not found.');
  }

  assertCanModifyRecord(user, job.assignedRecruiterId, 'job');

  const linkedCandidatesCount = await CandidateModel.countDocuments({ jobId: job._id });
  if (linkedCandidatesCount > 0) {
    throw new AppError(
      409,
      'JOB_HAS_CANDIDATES',
      `Cannot delete "${job.title}" because ${linkedCandidatesCount} candidate(s) are linked to it. Close the job or remove linked candidates first.`,
      { linkedCandidatesCount },
    );
  }

  await job.deleteOne();

  await recordAuditLog({
    actor: user,
    action: 'JOB_DELETE',
    targetEntity: 'Job',
    targetId: id,
    previousValue: { title: job.title, department: job.department, status: job.status },
    outcome: 'SUCCESS',
  });

  sendSuccess(res, { deletedId: id });
}
