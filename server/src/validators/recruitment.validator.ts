import { z } from 'zod';
import { EMPLOYMENT_TYPES, HIRING_STAGES, JOB_STATUSES } from '@recruitflow/shared';

const objectIdRegex = /^[a-f\d]{24}$/i;

export const objectIdSchema = z.string().regex(objectIdRegex, 'Invalid identifier format');

export const createJobSchema = z.object({
  title: z.string().trim().min(2, 'Title must be at least 2 characters').max(140),
  department: z.string().trim().min(2, 'Department is required').max(100),
  location: z.string().trim().min(2, 'Location is required').max(120),
  employmentType: z.enum(EMPLOYMENT_TYPES).default('FULL_TIME'),
  description: z.string().trim().min(10, 'Description must be at least 10 characters').max(5000),
  status: z.enum(JOB_STATUSES).default('OPEN'),
  assignedRecruiterId: objectIdSchema.optional(),
});

export const updateJobSchema = createJobSchema.partial();

export const listJobsQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  status: z.enum(JOB_STATUSES).optional(),
  department: z.string().trim().max(100).optional(),
});

export const createCandidateSchema = z.object({
  fullName: z.string().trim().min(2, 'Full name must be at least 2 characters').max(140),
  email: z.string().trim().email('Valid email is required').transform((v) => v.toLowerCase()),
  phone: z
    .string()
    .trim()
    .max(30)
    .nullable()
    .optional()
    .transform((v) => (v && v.length > 0 ? v : null)),
  jobId: objectIdSchema,
  skills: z
    .array(z.string().trim().min(1).max(60))
    .max(30)
    .default([]),
  yearsOfExperience: z.coerce.number().min(0).max(60).default(0),
  noticePeriodDays: z
    .union([z.coerce.number().int().min(0).max(365), z.null()])
    .optional()
    .transform((v) => (v === undefined ? null : v)),
  stage: z.enum(HIRING_STAGES).default('APPLIED'),
  notes: z.string().trim().max(4000).default(''),
  assignedRecruiterId: objectIdSchema.optional(),
});

export const updateCandidateSchema = createCandidateSchema
  .omit({ stage: true })
  .partial()
  .extend({
    expectedVersion: z.coerce.number().int().min(1).optional(),
  });

export const updateCandidateStageSchema = z.object({
  stage: z.enum(HIRING_STAGES),
  expectedVersion: z.coerce.number().int().min(1).optional(),
  reason: z.string().trim().max(500).optional(),
});

export const listCandidatesQuerySchema = z.object({
  search: z.string().trim().max(120).optional(),
  jobId: objectIdSchema.optional(),
  stage: z.enum(HIRING_STAGES).optional(),
  noticePeriodMax: z.coerce.number().int().min(0).max(365).optional(),
  skill: z.string().trim().max(60).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(15),
});
