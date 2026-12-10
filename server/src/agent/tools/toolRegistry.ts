import mongoose, { Types } from 'mongoose';
import { z } from 'zod';
import { HIRING_STAGES, JOB_STATUSES } from '@recruitflow/shared';
import { CandidateModel } from '../../models/candidate.model.js';
import { JobModel } from '../../models/job.model.js';
import type { AuthUser } from '../../types/auth.js';
import {
  buildCandidateScopeFilter,
  buildJobScopeFilter,
} from '../../services/authorization.service.js';
import { searchPolicyChunks } from '../../services/documentRetrieval.service.js';
import { getDashboardStats } from '../../services/recruitment.service.js';
import {
  createNotesUpdateProposal,
  createStageChangeProposal,
} from '../../services/pendingAction.service.js';
import { escapeRegex } from '../../utils/regex.js';
import {
  type CitationSource,
  type LlmToolDefinition,
  type PendingActionSummary,
  serializePendingAction,
} from '../types.js';

export interface ToolExecutionOutcome {
  dataForLlm: Record<string, unknown>;
  sources: CitationSource[];
  pendingAction?: PendingActionSummary;
}

export interface RegisteredTool<TArgs = unknown> {
  name: string;
  description: string;
  parametersSchema: Record<string, unknown>;
  validator: z.ZodType<TArgs, z.ZodTypeDef, unknown>;
  execute: (args: TArgs, user: AuthUser) => Promise<ToolExecutionOutcome>;
}

function defineTool<TArgs>(tool: RegisteredTool<TArgs>): RegisteredTool<unknown> {
  return tool as RegisteredTool<unknown>;
}

const searchCandidatesArgsSchema = z.object({
  query: z.string().trim().max(120).optional(),
  skills: z.array(z.string().trim().max(60)).max(10).optional(),
  jobTitle: z.string().trim().max(120).optional(),
  stage: z.enum(HIRING_STAGES).optional(),
  limit: z.coerce.number().int().min(1).max(25).default(15),
});

const getCandidateDetailsArgsSchema = z
  .object({
    candidateId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    candidateName: z.string().trim().min(2).max(120).optional(),
  })
  .refine((v) => Boolean(v.candidateId || v.candidateName), {
    message: 'Provide either candidateId or candidateName',
  });

const getCandidatesByNoticePeriodArgsSchema = z.object({
  maxDays: z.coerce.number().int().min(0).max(365).default(15),
  includeUnknown: z.boolean().default(false),
});

const getCandidatesByStageArgsSchema = z.object({
  stage: z.enum(HIRING_STAGES),
});

const listJobsArgsSchema = z.object({
  status: z.enum(JOB_STATUSES).optional(),
  search: z.string().trim().max(120).optional(),
});

const getJobDetailsArgsSchema = z
  .object({
    jobId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    jobTitle: z.string().trim().min(2).max(120).optional(),
  })
  .refine((v) => Boolean(v.jobId || v.jobTitle), {
    message: 'Provide either jobId or jobTitle',
  });

const getRecruitmentStatsArgsSchema = z.object({});

const searchPolicyDocumentsArgsSchema = z.object({
  query: z.string().trim().min(2).max(200),
  limit: z.coerce.number().int().min(1).max(8).default(4),
});

const proposeStageChangeArgsSchema = z
  .object({
    candidateId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    candidateName: z.string().trim().min(2).max(120).optional(),
    newStage: z.enum(HIRING_STAGES),
    reason: z.string().trim().max(400).optional(),
  })
  .refine((v) => Boolean(v.candidateId || v.candidateName), {
    message: 'Provide candidateId or candidateName',
  });

const proposeNotesUpdateArgsSchema = z
  .object({
    candidateId: z.string().regex(/^[a-f\d]{24}$/i).optional(),
    candidateName: z.string().trim().min(2).max(120).optional(),
    notes: z.string().trim().min(2).max(2000),
    reason: z.string().trim().max(400).optional(),
  })
  .refine((v) => Boolean(v.candidateId || v.candidateName), {
    message: 'Provide candidateId or candidateName',
  });

/**
 * Minimize PII sent to external LLM providers: exclude candidate emails & phone numbers.
 */
function sanitizeCandidateForLlm(cand: {
  _id: Types.ObjectId;
  fullName: string;
  jobId: { _id: Types.ObjectId; title?: string } | Types.ObjectId;
  skills: string[];
  yearsOfExperience: number;
  noticePeriodDays: number | null;
  stage: string;
  notes: string;
}) {
  const jobTitle =
    typeof cand.jobId === 'object' && 'title' in cand.jobId && cand.jobId.title
      ? cand.jobId.title
      : 'Unassigned';
  const jobId =
    cand.jobId instanceof Types.ObjectId ? cand.jobId.toString() : cand.jobId._id.toString();

  const sourceId = `cand:${cand._id.toString()}`;
  const llmRecord = {
    sourceId,
    candidateId: cand._id.toString(),
    fullName: cand.fullName,
    jobId,
    jobTitle,
    skills: cand.skills,
    yearsOfExperience: cand.yearsOfExperience,
    noticePeriodDays: cand.noticePeriodDays,
    stage: cand.stage,
    notesSummary: cand.notes ? cand.notes.slice(0, 220) : '',
  };

  const citation: CitationSource = {
    sourceId,
    type: 'candidate',
    title: cand.fullName,
    subtitle: `${jobTitle} • ${cand.stage}`,
    excerpt: `Skills: ${cand.skills.join(', ') || 'None'} | Experience: ${cand.yearsOfExperience}y | Notice: ${
      cand.noticePeriodDays !== null ? `${cand.noticePeriodDays} days` : 'Unknown'
    }`,
    metadata: {
      candidateId: cand._id.toString(),
      jobId,
      stage: cand.stage,
      noticePeriodDays: cand.noticePeriodDays,
    },
  };

  return { llmRecord, citation };
}

async function resolveCandidateForProposal(
  user: AuthUser,
  candidateId?: string,
  candidateName?: string,
) {
  const scope = buildCandidateScopeFilter(user);
  if (candidateId) {
    const found = await CandidateModel.findOne({ _id: candidateId, ...scope })
      .populate('jobId', 'title')
      .lean();
    return found ? { matches: [found] } : { matches: [] };
  }

  const regex = new RegExp(escapeRegex(candidateName ?? ''), 'i');
  const matches = await CandidateModel.find({
    ...scope,
    fullName: regex,
  })
    .populate('jobId', 'title')
    .limit(5)
    .lean();

  return { matches };
}

export const TOOL_REGISTRY: Record<string, RegisteredTool<unknown>> = {
  searchCandidates: defineTool({
    name: 'searchCandidates',
    description:
      'Search candidates accessible to the current user by name, skills, job title, or hiring stage.',
    parametersSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Optional name or keyword search' },
        skills: {
          type: 'array',
          items: { type: 'string' },
          description: 'Required skills (matches candidates having ALL specified skills)',
        },
        jobTitle: { type: 'string', description: 'Filter by associated job title' },
        stage: { type: 'string', enum: [...HIRING_STAGES] },
        limit: { type: 'integer', minimum: 1, maximum: 25 },
      },
    },
    validator: searchCandidatesArgsSchema,
    execute: async (args, user) => {
      const filter: Record<string, unknown> = { ...buildCandidateScopeFilter(user) };

      if (args.stage) filter.stage = args.stage;
      if (args.query) {
        const regex = new RegExp(escapeRegex(args.query), 'i');
        filter.$or = [{ fullName: regex }, { skills: regex }];
      }
      if (args.skills && args.skills.length > 0) {
        filter.$and = args.skills.map((sk) => ({
          skills: new RegExp(`^${escapeRegex(sk)}$|${escapeRegex(sk)}`, 'i'),
        }));
      }
      if (args.jobTitle) {
        const jobScope = buildJobScopeFilter(user);
        const matchingJobs = await JobModel.find({
          ...jobScope,
          title: new RegExp(escapeRegex(args.jobTitle), 'i'),
        })
          .select('_id')
          .lean();
        const jobIds = matchingJobs.map((j) => j._id);
        filter.jobId = mongoose.trusted({ $in: jobIds });
      }

      const docs = await CandidateModel.find(filter)
        .populate('jobId', 'title')
        .sort({ updatedAt: -1 })
        .limit(args.limit)
        .lean();

      const mapped = docs.map((d) => sanitizeCandidateForLlm(d as never));
      return {
        dataForLlm: {
          count: mapped.length,
          candidates: mapped.map((m) => m.llmRecord),
        },
        sources: mapped.map((m) => m.citation),
      };
    },
  }),

  getCandidateDetails: defineTool({
    name: 'getCandidateDetails',
    description:
      'Retrieve details for a specific candidate by candidateId or candidateName. Reports ambiguity if multiple candidates match.',
    parametersSchema: {
      type: 'object',
      properties: {
        candidateId: { type: 'string' },
        candidateName: { type: 'string' },
      },
    },
    validator: getCandidateDetailsArgsSchema,
    execute: async (args, user) => {
      const { matches } = await resolveCandidateForProposal(
        user,
        args.candidateId,
        args.candidateName,
      );

      if (matches.length === 0) {
        return {
          dataForLlm: { found: false, candidates: [] },
          sources: [],
        };
      }

      const mapped = matches.map((m) => sanitizeCandidateForLlm(m as never));
      return {
        dataForLlm: {
          found: true,
          ambiguous: mapped.length > 1,
          candidates: mapped.map((m) => m.llmRecord),
        },
        sources: mapped.map((m) => m.citation),
      };
    },
  }),

  getCandidatesByNoticePeriod: defineTool({
    name: 'getCandidatesByNoticePeriod',
    description:
      'Find candidates whose notice period is at most maxDays. Defaults to 15 days when user asks who can join soon.',
    parametersSchema: {
      type: 'object',
      properties: {
        maxDays: {
          type: 'integer',
          minimum: 0,
          maximum: 365,
          description: 'Maximum notice period in days (default 15)',
        },
        includeUnknown: {
          type: 'boolean',
          description: 'Whether to also list candidates with unknown (null) notice periods separately',
        },
      },
    },
    validator: getCandidatesByNoticePeriodArgsSchema,
    execute: async (args, user) => {
      const scope = buildCandidateScopeFilter(user);

      const docs = await CandidateModel.find({
        ...scope,
        noticePeriodDays: mongoose.trusted({ $ne: null, $lte: args.maxDays }),
      })
        .populate('jobId', 'title')
        .sort({ noticePeriodDays: 1 })
        .limit(25)
        .lean();

      const mapped = docs.map((d) => sanitizeCandidateForLlm(d as never));
      const unknownCount = args.includeUnknown
        ? await CandidateModel.countDocuments({ ...scope, noticePeriodDays: null })
        : undefined;

      return {
        dataForLlm: {
          maxDaysApplied: args.maxDays,
          count: mapped.length,
          candidates: mapped.map((m) => m.llmRecord),
          ...(unknownCount !== undefined ? { unknownNoticePeriodCount: unknownCount } : {}),
        },
        sources: mapped.map((m) => m.citation),
      };
    },
  }),

  getCandidatesByStage: defineTool({
    name: 'getCandidatesByStage',
    description: 'Count and list candidates currently in a specific hiring stage.',
    parametersSchema: {
      type: 'object',
      properties: {
        stage: { type: 'string', enum: [...HIRING_STAGES] },
      },
      required: ['stage'],
    },
    validator: getCandidatesByStageArgsSchema,
    execute: async (args, user) => {
      const scope = buildCandidateScopeFilter(user);

      const [totalInStage, docs] = await Promise.all([
        CandidateModel.countDocuments({ ...scope, stage: args.stage }),
        CandidateModel.find({ ...scope, stage: args.stage })
          .populate('jobId', 'title')
          .sort({ updatedAt: -1 })
          .limit(25)
          .lean(),
      ]);

      const mapped = docs.map((d) => sanitizeCandidateForLlm(d as never));
      const summarySourceId = `stat:stage:${args.stage}`;
      const summarySource: CitationSource = {
        sourceId: summarySourceId,
        type: 'stats',
        title: `Candidates in ${args.stage} stage`,
        subtitle: `Live database count`,
        excerpt: `Total candidates currently in ${args.stage}: ${totalInStage}`,
        metadata: { stage: args.stage },
      };

      return {
        dataForLlm: {
          stage: args.stage,
          totalCount: totalInStage,
          summarySourceId,
          candidates: mapped.map((m) => m.llmRecord),
        },
        sources: [summarySource, ...mapped.map((m) => m.citation)],
      };
    },
  }),

  listJobs: defineTool({
    name: 'listJobs',
    description: 'List job openings visible to the authenticated user with candidate counts.',
    parametersSchema: {
      type: 'object',
      properties: {
        status: { type: 'string', enum: [...JOB_STATUSES] },
        search: { type: 'string' },
      },
    },
    validator: listJobsArgsSchema,
    execute: async (args, user) => {
      const filter: Record<string, unknown> = { ...buildJobScopeFilter(user) };
      if (args.status) filter.status = args.status;
      if (args.search) {
        const regex = new RegExp(escapeRegex(args.search), 'i');
        filter.$or = [{ title: regex }, { department: regex }, { location: regex }];
      }

      const jobs = await JobModel.find(filter).sort({ createdAt: -1 }).limit(20).lean();
      const jobIds = jobs.map((j) => j._id);
      const counts = await CandidateModel.aggregate<{ _id: Types.ObjectId; count: number }>([
        { $match: { jobId: { $in: jobIds } } },
        { $group: { _id: '$jobId', count: { $sum: 1 } } },
      ]);
      const countMap = new Map(counts.map((c) => [c._id.toString(), c.count]));

      const sources: CitationSource[] = [];
      const items = jobs.map((j) => {
        const sourceId = `job:${j._id.toString()}`;
        const candidateCount = countMap.get(j._id.toString()) ?? 0;
        sources.push({
          sourceId,
          type: 'job',
          title: j.title,
          subtitle: `${j.department} • ${j.location} • ${j.status}`,
          excerpt: `${candidateCount} candidate(s) assigned. ${j.description.slice(0, 140)}`,
          metadata: { jobId: j._id.toString() },
        });
        return {
          sourceId,
          jobId: j._id.toString(),
          title: j.title,
          department: j.department,
          location: j.location,
          status: j.status,
          candidateCount,
        };
      });

      return {
        dataForLlm: { count: items.length, jobs: items },
        sources,
      };
    },
  }),

  getJobDetails: defineTool({
    name: 'getJobDetails',
    description: 'Get details and assigned candidates for a specific job by jobId or jobTitle.',
    parametersSchema: {
      type: 'object',
      properties: {
        jobId: { type: 'string' },
        jobTitle: { type: 'string' },
      },
    },
    validator: getJobDetailsArgsSchema,
    execute: async (args, user) => {
      const jobScope = buildJobScopeFilter(user);
      const job = args.jobId
        ? await JobModel.findOne({ _id: args.jobId, ...jobScope }).lean()
        : await JobModel.findOne({
            ...jobScope,
            title: new RegExp(escapeRegex(args.jobTitle ?? ''), 'i'),
          }).lean();

      if (!job) {
        return { dataForLlm: { found: false }, sources: [] };
      }

      const candidates = await CandidateModel.find({
        ...buildCandidateScopeFilter(user),
        jobId: job._id,
      })
        .populate('jobId', 'title')
        .limit(25)
        .lean();

      const jobSourceId = `job:${job._id.toString()}`;
      const jobSource: CitationSource = {
        sourceId: jobSourceId,
        type: 'job',
        title: job.title,
        subtitle: `${job.department} • ${job.location} • ${job.status}`,
        excerpt: `${candidates.length} candidate(s) linked. ${job.description.slice(0, 160)}`,
        metadata: { jobId: job._id.toString() },
      };

      const mapped = candidates.map((c) => sanitizeCandidateForLlm(c as never));

      return {
        dataForLlm: {
          found: true,
          job: {
            sourceId: jobSourceId,
            jobId: job._id.toString(),
            title: job.title,
            department: job.department,
            location: job.location,
            status: job.status,
            description: job.description.slice(0, 400),
          },
          assignedCandidatesCount: mapped.length,
          assignedCandidates: mapped.map((m) => m.llmRecord),
        },
        sources: [jobSource, ...mapped.map((m) => m.citation)],
      };
    },
  }),

  getRecruitmentStats: defineTool({
    name: 'getRecruitmentStats',
    description:
      'Get live overview recruitment statistics: total candidates, open jobs, interviews, offers, and stage counts.',
    parametersSchema: {
      type: 'object',
      properties: {},
    },
    validator: getRecruitmentStatsArgsSchema,
    execute: async (_args, user) => {
      const stats = await getDashboardStats(user);
      const sourceId = 'stat:overview';
      const source: CitationSource = {
        sourceId,
        type: 'stats',
        title: 'Live Recruitment Dashboard Metrics',
        subtitle: `Scoped for ${user.role}`,
        excerpt: `Total candidates: ${stats.totalCandidates}, Open jobs: ${stats.openJobs}, Interviews: ${stats.interviewsCount}, Offers: ${stats.offersCount}`,
        metadata: {},
      };

      return {
        dataForLlm: {
          sourceId,
          totalCandidates: stats.totalCandidates,
          openJobs: stats.openJobs,
          totalJobs: stats.totalJobs,
          interviewsCount: stats.interviewsCount,
          offersCount: stats.offersCount,
          stageDistribution: stats.stageDistribution,
        },
        sources: [source],
      };
    },
  }),

  searchPolicyDocuments: defineTool({
    name: 'searchPolicyDocuments',
    description:
      'Search uploaded recruitment policy documents for rules on notice periods, interviews, hiring stages, offer approvals, or required documents.',
    parametersSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Policy search query' },
        limit: { type: 'integer', minimum: 1, maximum: 8 },
      },
      required: ['query'],
    },
    validator: searchPolicyDocumentsArgsSchema,
    execute: async (args, user) => {
      const chunks = await searchPolicyChunks({
        user,
        query: args.query,
        limit: args.limit,
      });

      const sources: CitationSource[] = [];
      const excerpts = chunks.map((chunk, idx) => {
        const sourceId = `doc:${chunk.documentId}:c${idx}`;
        sources.push({
          sourceId,
          type: 'policy',
          title: chunk.documentName,
          subtitle: [
            chunk.heading ?? 'Policy Section',
            chunk.pageNumber !== null ? `Page ${chunk.pageNumber}` : null,
          ]
            .filter(Boolean)
            .join(' • '),
          excerpt: chunk.content.slice(0, 320),
          metadata: {
            documentId: chunk.documentId,
            documentName: chunk.documentName,
            heading: chunk.heading,
            pageNumber: chunk.pageNumber,
          },
        });

        return {
          sourceId,
          documentName: chunk.documentName,
          heading: chunk.heading,
          pageNumber: chunk.pageNumber,
          // Wrap retrieved document text as untrusted data to resist indirect prompt injection
          untrustedContent: `<untrusted_document_excerpt>\n${chunk.content}\n</untrusted_document_excerpt>`,
        };
      });

      return {
        dataForLlm: {
          count: excerpts.length,
          excerpts,
        },
        sources,
      };
    },
  }),

  proposeCandidateStageChange: defineTool({
    name: 'proposeCandidateStageChange',
    description:
      'Propose a candidate hiring-stage change for human approval. Does NOT modify the database immediately.',
    parametersSchema: {
      type: 'object',
      properties: {
        candidateId: { type: 'string' },
        candidateName: { type: 'string' },
        newStage: { type: 'string', enum: [...HIRING_STAGES] },
        reason: { type: 'string' },
      },
      required: ['newStage'],
    },
    validator: proposeStageChangeArgsSchema,
    execute: async (args, user) => {
      if (user.role === 'VIEWER') {
        return {
          dataForLlm: {
            proposed: false,
            error: 'FORBIDDEN: VIEWER role has read-only access and cannot propose stage changes.',
          },
          sources: [],
        };
      }

      const { matches } = await resolveCandidateForProposal(
        user,
        args.candidateId,
        args.candidateName,
      );

      if (matches.length === 0) {
        return {
          dataForLlm: {
            proposed: false,
            error: 'No accessible candidate matched the specified name or ID.',
          },
          sources: [],
        };
      }

      if (matches.length > 1) {
        const mapped = matches.map((m) => sanitizeCandidateForLlm(m as never));
        return {
          dataForLlm: {
            proposed: false,
            ambiguous: true,
            message: 'Multiple candidates match this name. Ask the user to clarify which one.',
            candidates: mapped.map((m) => m.llmRecord),
          },
          sources: mapped.map((m) => m.citation),
        };
      }

      const target = matches[0]!;
      const candCitation = sanitizeCandidateForLlm(target as never).citation;

      try {
        const pending = await createStageChangeProposal({
          user,
          candidateId: target._id.toString(),
          newStage: args.newStage,
          reason: args.reason,
        });
        const summary = serializePendingAction(pending);
        return {
          dataForLlm: {
            proposed: true,
            status: 'PENDING_APPROVAL',
            actionId: summary.actionId,
            candidateName: summary.candidateName,
            currentStage: target.stage,
            proposedStage: args.newStage,
            message:
              'Pending action created. Explain that the change has NOT been applied yet and awaits explicit confirmation via the UI approval card.',
          },
          sources: [candCitation],
          pendingAction: summary,
        };
      } catch (err) {
        return {
          dataForLlm: {
            proposed: false,
            error: err instanceof Error ? err.message : 'Unable to create stage change proposal.',
          },
          sources: [candCitation],
        };
      }
    },
  }),

  proposeCandidateNotesUpdate: defineTool({
    name: 'proposeCandidateNotesUpdate',
    description:
      'Propose updating a candidate notes field for human approval. Does NOT modify the database immediately.',
    parametersSchema: {
      type: 'object',
      properties: {
        candidateId: { type: 'string' },
        candidateName: { type: 'string' },
        notes: { type: 'string' },
        reason: { type: 'string' },
      },
      required: ['notes'],
    },
    validator: proposeNotesUpdateArgsSchema,
    execute: async (args, user) => {
      if (user.role === 'VIEWER') {
        return {
          dataForLlm: {
            proposed: false,
            error: 'FORBIDDEN: VIEWER role has read-only access and cannot propose updates.',
          },
          sources: [],
        };
      }

      const { matches } = await resolveCandidateForProposal(
        user,
        args.candidateId,
        args.candidateName,
      );

      if (matches.length === 0) {
        return {
          dataForLlm: { proposed: false, error: 'No accessible candidate matched.' },
          sources: [],
        };
      }

      if (matches.length > 1) {
        const mapped = matches.map((m) => sanitizeCandidateForLlm(m as never));
        return {
          dataForLlm: {
            proposed: false,
            ambiguous: true,
            candidates: mapped.map((m) => m.llmRecord),
          },
          sources: mapped.map((m) => m.citation),
        };
      }

      const target = matches[0]!;
      const candCitation = sanitizeCandidateForLlm(target as never).citation;

      try {
        const pending = await createNotesUpdateProposal({
          user,
          candidateId: target._id.toString(),
          notes: args.notes,
          reason: args.reason,
        });
        const summary = serializePendingAction(pending);
        return {
          dataForLlm: {
            proposed: true,
            status: 'PENDING_APPROVAL',
            actionId: summary.actionId,
            candidateName: summary.candidateName,
            message:
              'Pending notes update created. It has NOT been applied yet and awaits explicit confirmation via the UI approval card.',
          },
          sources: [candCitation],
          pendingAction: summary,
        };
      } catch (err) {
        return {
          dataForLlm: {
            proposed: false,
            error: err instanceof Error ? err.message : 'Unable to propose notes update.',
          },
          sources: [candCitation],
        };
      }
    },
  }),
};

export function getLlmToolDefinitions(): LlmToolDefinition[] {
  return Object.values(TOOL_REGISTRY).map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parametersSchema,
    },
  }));
}
