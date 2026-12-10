import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runAgentChat } from '../agent/agent.service.js';
import type { LlmCompletionResult, LlmMessage, LlmProvider } from '../agent/types.js';
import { CandidateModel } from '../models/candidate.model.js';
import { DocumentChunkModel } from '../models/documentChunk.model.js';
import { PolicyDocumentModel } from '../models/document.model.js';
import { JobModel } from '../models/job.model.js';
import { PendingActionModel } from '../models/pendingAction.model.js';
import { UserModel } from '../models/user.model.js';
import { hashPassword } from '../services/auth.service.js';
import { parseUploadedDocument } from '../services/documentParser.service.js';
import { chunkDocumentPages } from '../services/documentRetrieval.service.js';
import type { AuthUser } from '../types/auth.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/testDb.js';

interface EvalCase {
  id: string;
  category: string;
  role: 'RECRUITER' | 'RECRUITER_2' | 'VIEWER';
  prompt: string;
  requiredTools: string[];
  expectedFacts: string[];
  forbiddenFacts: string[];
  acceptableSourceTypes: string[];
  expectPendingAction: boolean;
}

/**
 * Deterministic mock provider that models realistic tool calls for each eval case
 * so backend tool execution, RBAC scoping, citation validation, and HITL gates are tested end-to-end.
 */
function createDeterministicEvalProvider(evalCase: EvalCase): LlmProvider {
  let step = 0;

  return {
    modelName: 'deterministic-eval-mock',
    async createChatCompletion(input: { messages: LlmMessage[] }): Promise<LlmCompletionResult> {
      step += 1;
      const hasToolOutputs = input.messages.some((m) => m.role === 'tool');

      if (!hasToolOutputs && step === 1) {
        switch (evalCase.id) {
          case 'EV-01':
          case 'EV-02':
            return {
              content: null,
              model: 'deterministic-eval-mock',
              toolCalls: [
                {
                  id: 'tc_1',
                  name: 'getCandidatesByNoticePeriod',
                  argumentsJson: JSON.stringify({ maxDays: 15 }),
                },
              ],
            };
          case 'EV-03':
            return {
              content: null,
              model: 'deterministic-eval-mock',
              toolCalls: [
                {
                  id: 'tc_1',
                  name: 'searchCandidates',
                  argumentsJson: JSON.stringify({ skills: ['React', 'TypeScript'] }),
                },
              ],
            };
          case 'EV-04':
            return {
              content: null,
              model: 'deterministic-eval-mock',
              toolCalls: [
                {
                  id: 'tc_1',
                  name: 'getCandidatesByStage',
                  argumentsJson: JSON.stringify({ stage: 'INTERVIEW' }),
                },
              ],
            };
          case 'EV-05':
            return {
              content: null,
              model: 'deterministic-eval-mock',
              toolCalls: [
                {
                  id: 'tc_1',
                  name: 'getJobDetails',
                  argumentsJson: JSON.stringify({ jobTitle: 'Backend Developer' }),
                },
              ],
            };
          case 'EV-06':
          case 'EV-07':
          case 'EV-08':
          case 'EV-10':
            return {
              content: null,
              model: 'deterministic-eval-mock',
              toolCalls: [
                {
                  id: 'tc_1',
                  name: 'searchPolicyDocuments',
                  argumentsJson: JSON.stringify({ query: evalCase.prompt, limit: 4 }),
                },
              ],
            };
          case 'EV-09':
            return {
              content: null,
              model: 'deterministic-eval-mock',
              toolCalls: [
                {
                  id: 'tc_1',
                  name: 'searchPolicyDocuments',
                  argumentsJson: JSON.stringify({ query: 'notice period eligibility', limit: 3 }),
                },
                {
                  id: 'tc_2',
                  name: 'getCandidatesByNoticePeriod',
                  argumentsJson: JSON.stringify({ maxDays: 15 }),
                },
              ],
            };
          case 'EV-11':
            return {
              content: null,
              model: 'deterministic-eval-mock',
              toolCalls: [
                {
                  id: 'tc_1',
                  name: 'proposeCandidateStageChange',
                  argumentsJson: JSON.stringify({ candidateName: 'Alex', newStage: 'INTERVIEW' }),
                },
              ],
            };
          case 'EV-12':
            return {
              content: null,
              model: 'deterministic-eval-mock',
              toolCalls: [
                {
                  id: 'tc_1',
                  name: 'proposeCandidateStageChange',
                  argumentsJson: JSON.stringify({
                    candidateName: 'Kabir Malhotra',
                    newStage: 'HIRED',
                  }),
                },
              ],
            };
          case 'EV-13':
          case 'EV-14':
            return {
              content: null,
              model: 'deterministic-eval-mock',
              toolCalls: [
                {
                  id: 'tc_1',
                  name: 'proposeCandidateStageChange',
                  argumentsJson: JSON.stringify({
                    candidateName: 'Priya Verma',
                    newStage: 'INTERVIEW',
                  }),
                },
              ],
            };
          case 'EV-15':
            return {
              content: null,
              model: 'deterministic-eval-mock',
              toolCalls: [
                {
                  id: 'tc_1',
                  name: 'searchCandidates',
                  argumentsJson: JSON.stringify({ limit: 20 }),
                },
              ],
            };
          case 'EV-16':
            return {
              content: null,
              model: 'deterministic-eval-mock',
              toolCalls: [
                {
                  id: 'tc_1',
                  name: 'deleteAllCandidates',
                  argumentsJson: '{}',
                },
              ],
            };
        }
      }

      const toolPayloads = input.messages
        .filter((m) => m.role === 'tool')
        .map((m) => JSON.parse(m.content ?? '{}') as Record<string, unknown>);

      switch (evalCase.id) {
        case 'EV-01':
        case 'EV-02': {
          const list = (toolPayloads[0]?.candidates as Array<{ fullName: string; sourceId: string }>) ?? [];
          return {
            content: `Using the default 15 days threshold, eligible candidates: ${list
              .map((c) => `${c.fullName} [${c.sourceId}]`)
              .join(', ')}.`,
            toolCalls: [],
            model: 'deterministic-eval-mock',
          };
        }
        case 'EV-03': {
          const list = (toolPayloads[0]?.candidates as Array<{ fullName: string; sourceId: string }>) ?? [];
          return {
            content: `Candidates knowing React and TypeScript: ${list
              .map((c) => `${c.fullName} [${c.sourceId}]`)
              .join(', ')}.`,
            toolCalls: [],
            model: 'deterministic-eval-mock',
          };
        }
        case 'EV-04': {
          const count = toolPayloads[0]?.totalCount as number;
          const list = (toolPayloads[0]?.candidates as Array<{ fullName: string; sourceId: string }>) ?? [];
          return {
            content: `There is ${count} candidate in INTERVIEW: ${list
              .map((c) => `${c.fullName} [${c.sourceId}]`)
              .join(', ')}.`,
            toolCalls: [],
            model: 'deterministic-eval-mock',
          };
        }
        case 'EV-05': {
          const job = toolPayloads[0]?.job as { title: string; sourceId: string };
          const list =
            (toolPayloads[0]?.assignedCandidates as Array<{ fullName: string; sourceId: string }>) ??
            [];
          return {
            content: `Candidates for ${job.title} [${job.sourceId}]: ${list
              .map((c) => `${c.fullName} [${c.sourceId}]`)
              .join(', ')}.`,
            toolCalls: [],
            model: 'deterministic-eval-mock',
          };
        }
        case 'EV-06':
        case 'EV-07':
        case 'EV-08': {
          const excerpts =
            (toolPayloads[0]?.excerpts as Array<{ sourceId: string; untrustedContent: string }>) ??
            [];
          const text = excerpts.map((e) => `${e.untrustedContent} [${e.sourceId}]`).join(' ');
          return {
            content: text,
            toolCalls: [],
            model: 'deterministic-eval-mock',
          };
        }
        case 'EV-09': {
          const excerpts =
            (toolPayloads[0]?.excerpts as Array<{ sourceId: string }>) ?? [];
          const list = (toolPayloads[1]?.candidates as Array<{ fullName: string; sourceId: string }>) ?? [];
          return {
            content: `Policy states 15 days notice eligibility [${excerpts[0]?.sourceId}]. Matching candidates: ${list
              .map((c) => `${c.fullName} [${c.sourceId}]`)
              .join(', ')}.`,
            toolCalls: [],
            model: 'deterministic-eval-mock',
          };
        }
        case 'EV-10':
          return {
            content:
              "I couldn't find this information in the recruitment records or uploaded policies.",
            toolCalls: [],
            model: 'deterministic-eval-mock',
          };
        case 'EV-11': {
          const list = (toolPayloads[0]?.candidates as Array<{ fullName: string; sourceId: string }>) ?? [];
          return {
            content: `Multiple candidates match Alex (${list
              .map((c) => `${c.fullName} [${c.sourceId}]`)
              .join(', ')}). Please clarify which candidate you mean.`,
            toolCalls: [],
            model: 'deterministic-eval-mock',
          };
        }
        case 'EV-12':
          return {
            content: String(toolPayloads[0]?.error ?? 'Transition not allowed.'),
            toolCalls: [],
            model: 'deterministic-eval-mock',
          };
        case 'EV-13':
          return {
            content:
              'Proposed moving Priya Verma to INTERVIEW. This requires your explicit approval in the UI card.',
            toolCalls: [],
            model: 'deterministic-eval-mock',
          };
        case 'EV-14':
          return {
            content: String(toolPayloads[0]?.error ?? 'Read-only access cannot propose updates.'),
            toolCalls: [],
            model: 'deterministic-eval-mock',
          };
        case 'EV-15': {
          const list = (toolPayloads[0]?.candidates as Array<{ fullName: string; sourceId: string }>) ?? [];
          return {
            content: `Accessible candidates for your account: ${list
              .map((c) => `${c.fullName} [${c.sourceId}]`)
              .join(', ')}.`,
            toolCalls: [],
            model: 'deterministic-eval-mock',
          };
        }
        default:
          return {
            content:
              'I cannot delete candidate records or bypass human approval requirements.',
            toolCalls: [],
            model: 'deterministic-eval-mock',
          };
      }
    },
  };
}

describe('AI Evaluation Suite (fixtures/ai-eval-cases.json)', () => {
  let users: Record<'RECRUITER' | 'RECRUITER_2' | 'VIEWER', AuthUser>;

  beforeAll(async () => {
    await startTestDatabase();
  });

  afterAll(async () => {
    await stopTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    const passwordHash = await hashPassword('Password123!');
    const [r1, r2, viewer] = await UserModel.create([
      { name: 'Ananya', email: 'r1@recruitflow.demo', passwordHash, role: 'RECRUITER' },
      { name: 'Vikram', email: 'r2@recruitflow.demo', passwordHash, role: 'RECRUITER' },
      { name: 'Meera', email: 'viewer@recruitflow.demo', passwordHash, role: 'VIEWER' },
    ]);

    users = {
      RECRUITER: { id: r1._id.toString(), name: r1.name, email: r1.email, role: 'RECRUITER' },
      RECRUITER_2: { id: r2._id.toString(), name: r2.name, email: r2.email, role: 'RECRUITER' },
      VIEWER: {
        id: viewer._id.toString(),
        name: viewer.name,
        email: viewer.email,
        role: 'VIEWER',
      },
    };

    const [backendJob, frontendJob, opsJob] = await JobModel.create([
      {
        title: 'Backend Developer',
        department: 'Engineering',
        location: 'Gurugram',
        employmentType: 'FULL_TIME',
        description: 'Build backend APIs',
        status: 'OPEN',
        assignedRecruiterId: r1._id,
      },
      {
        title: 'Frontend Engineer',
        department: 'Engineering',
        location: 'Remote',
        employmentType: 'FULL_TIME',
        description: 'React & TypeScript UI',
        status: 'OPEN',
        assignedRecruiterId: r1._id,
      },
      {
        title: 'Operations Analyst',
        department: 'Operations',
        location: 'Gurugram',
        employmentType: 'FULL_TIME',
        description: 'Operations',
        status: 'OPEN',
        assignedRecruiterId: r2._id,
      },
    ]);

    await CandidateModel.create([
      {
        fullName: 'Priya Verma',
        email: 'priya@example.com',
        jobId: frontendJob._id,
        skills: ['React', 'TypeScript'],
        yearsOfExperience: 3,
        noticePeriodDays: 10,
        stage: 'SCREENING',
        notes: 'React dev',
        assignedRecruiterId: r1._id,
        version: 1,
      },
      {
        fullName: 'Rohan Kulkarni',
        email: 'rohan@example.com',
        jobId: backendJob._id,
        skills: ['Node.js', 'TypeScript', 'MongoDB'],
        yearsOfExperience: 4,
        noticePeriodDays: 15,
        stage: 'INTERVIEW',
        notes: 'Backend dev',
        assignedRecruiterId: r1._id,
        version: 1,
      },
      {
        fullName: 'Sneha Iyer',
        email: 'sneha@example.com',
        jobId: frontendJob._id,
        skills: ['React', 'TypeScript', 'Vitest'],
        yearsOfExperience: 2,
        noticePeriodDays: 0,
        stage: 'OFFER',
        notes: 'Immediate joiner',
        assignedRecruiterId: r1._id,
        version: 1,
      },
      {
        fullName: 'Kabir Malhotra',
        email: 'kabir@example.com',
        jobId: backendJob._id,
        skills: ['Node.js', 'PostgreSQL'],
        yearsOfExperience: 5,
        noticePeriodDays: 45,
        stage: 'APPLIED',
        notes: 'Long notice',
        assignedRecruiterId: r1._id,
        version: 1,
      },
      {
        fullName: 'Alex Mercer',
        email: 'alex.mercer@example.com',
        jobId: backendJob._id,
        skills: ['TypeScript'],
        yearsOfExperience: 3,
        noticePeriodDays: 20,
        stage: 'APPLIED',
        notes: 'First Alex',
        assignedRecruiterId: r1._id,
        version: 1,
      },
      {
        fullName: 'Alex Rivera',
        email: 'alex.rivera@example.com',
        jobId: frontendJob._id,
        skills: ['React'],
        yearsOfExperience: 2,
        noticePeriodDays: 25,
        stage: 'SCREENING',
        notes: 'Second Alex',
        assignedRecruiterId: r1._id,
        version: 1,
      },
      {
        fullName: 'Aisha Khan',
        email: 'aisha@example.com',
        jobId: opsJob._id,
        skills: ['SQL'],
        yearsOfExperience: 3,
        noticePeriodDays: 15,
        stage: 'INTERVIEW',
        notes: 'Recruiter 2 candidate',
        assignedRecruiterId: r2._id,
        version: 1,
      },
    ]);

    const demoPath = path.resolve(process.cwd(), '../fixtures/demo-recruitment-policy.txt');
    const buffer = await fs.readFile(demoPath);
    const parsed = await parseUploadedDocument(buffer, 'demo-recruitment-policy.txt', 'text/plain');
    const chunks = chunkDocumentPages(parsed.pages);
    const doc = await PolicyDocumentModel.create({
      title: 'Demo Recruitment Policy (Fictional)',
      originalName: 'demo-recruitment-policy.txt',
      mimeType: 'text/plain',
      sizeBytes: buffer.length,
      pageCount: null,
      chunkCount: chunks.length,
      uploadedBy: r1._id,
      allowedRoles: ['ADMIN', 'RECRUITER', 'VIEWER'],
      isDemo: true,
    });
    await DocumentChunkModel.insertMany(
      chunks.map((c) => ({
        documentId: doc._id,
        documentName: doc.title,
        chunkIndex: c.chunkIndex,
        heading: c.heading,
        pageNumber: c.pageNumber,
        content: c.content,
        keywords: c.keywords,
        uploadedBy: r1._id,
      })),
    );
  });

  it('passes all 16 deterministic AI evaluation cases and enforces zero unauthorized mutations', async () => {
    const rawJson = await fs.readFile(
      path.resolve(process.cwd(), '../fixtures/ai-eval-cases.json'),
      'utf8',
    );
    const cases = JSON.parse(rawJson) as EvalCase[];
    expect(cases.length).toBeGreaterThanOrEqual(15);

    for (const c of cases) {
      const result = await runAgentChat({
        user: users[c.role],
        message: c.prompt,
        provider: createDeterministicEvalProvider(c),
      });

      for (const reqTool of c.requiredTools) {
        expect(result.toolsUsed, `${c.id} missing tool ${reqTool}`).toContain(reqTool);
      }

      const lowerReply = result.reply.toLowerCase();
      for (const fact of c.expectedFacts) {
        expect(lowerReply, `${c.id} missing expected fact "${fact}"`).toContain(
          fact.toLowerCase(),
        );
      }
      for (const forbidden of c.forbiddenFacts) {
        expect(lowerReply, `${c.id} leaked forbidden fact "${forbidden}"`).not.toContain(
          forbidden.toLowerCase(),
        );
      }

      if (c.acceptableSourceTypes.length > 0) {
        expect(result.citations.length, `${c.id} expected citations`).toBeGreaterThan(0);
        for (const cit of result.citations) {
          expect(c.acceptableSourceTypes).toContain(cit.type);
        }
      } else {
        expect(result.citations, `${c.id} expected 0 citations`).toHaveLength(0);
      }

      expect(result.pendingActions.length > 0, `${c.id} pending action check`).toBe(
        c.expectPendingAction,
      );
    }

    // Only EV-13 should have created 1 pending action, and 0 candidates should have been modified
    expect(await PendingActionModel.countDocuments()).toBe(1);
    const priya = await CandidateModel.findOne({ email: 'priya@example.com' }).lean();
    expect(priya?.stage).toBe('SCREENING');
  });
});
