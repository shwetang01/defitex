import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runAgentChat } from '../agent/agent.service.js';
import { validateAndBuildCitations } from '../agent/citations.js';
import { TOOL_REGISTRY } from '../agent/tools/toolRegistry.js';
import type { LlmCompletionResult, LlmMessage, LlmProvider } from '../agent/types.js';
import { CandidateModel } from '../models/candidate.model.js';
import { DocumentChunkModel } from '../models/documentChunk.model.js';
import { PolicyDocumentModel } from '../models/document.model.js';
import { JobModel } from '../models/job.model.js';
import { UserModel } from '../models/user.model.js';
import { hashPassword } from '../services/auth.service.js';
import { parseUploadedDocument } from '../services/documentParser.service.js';
import { chunkDocumentPages } from '../services/documentRetrieval.service.js';
import type { AuthUser } from '../types/auth.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/testDb.js';

class ScriptedLlmProvider implements LlmProvider {
  public readonly modelName = 'mock-groq-llama';
  private step = 0;

  constructor(
    private readonly script: Array<(messages: LlmMessage[]) => LlmCompletionResult>,
  ) {}

  async createChatCompletion(input: { messages: LlmMessage[] }): Promise<LlmCompletionResult> {
    const handler = this.script[this.step];
    this.step += 1;
    if (!handler) {
      return { content: 'Done.', toolCalls: [], model: this.modelName };
    }
    return handler(input.messages);
  }
}

describe('Agentic Tool Calling, Data Minimization & Citation Validation', () => {
  let recruiter1: AuthUser;
  let recruiter2: AuthUser;

  beforeAll(async () => {
    await startTestDatabase();
  });

  afterAll(async () => {
    await stopTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    const passwordHash = await hashPassword('Password123!');
    const [r1, r2] = await UserModel.create([
      { name: 'Ananya', email: 'r1@recruitflow.demo', passwordHash, role: 'RECRUITER' },
      { name: 'Vikram', email: 'r2@recruitflow.demo', passwordHash, role: 'RECRUITER' },
    ]);

    recruiter1 = { id: r1._id.toString(), name: r1.name, email: r1.email, role: 'RECRUITER' };
    recruiter2 = { id: r2._id.toString(), name: r2.name, email: r2.email, role: 'RECRUITER' };

    const [backendJob, frontendJob] = await JobModel.create([
      {
        title: 'Backend Developer',
        department: 'Engineering',
        location: 'Gurugram',
        employmentType: 'FULL_TIME',
        description: 'Node.js & MongoDB APIs',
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
    ]);

    await CandidateModel.create([
      {
        fullName: 'Priya Verma',
        email: 'priya.private@example.com',
        phone: '+91-9999988888',
        jobId: frontendJob._id,
        skills: ['React', 'TypeScript'],
        yearsOfExperience: 3,
        noticePeriodDays: 10,
        stage: 'SCREENING',
        notes: 'Strong React candidate',
        assignedRecruiterId: r1._id,
        version: 1,
      },
      {
        fullName: 'Rohan Kulkarni',
        email: 'rohan.private@example.com',
        phone: '+91-8888877777',
        jobId: backendJob._id,
        skills: ['Node.js', 'TypeScript', 'MongoDB'],
        yearsOfExperience: 4,
        noticePeriodDays: 15,
        stage: 'INTERVIEW',
        notes: 'Strong backend engineer',
        assignedRecruiterId: r1._id,
        version: 1,
      },
      {
        fullName: 'Kabir Malhotra',
        email: 'kabir.private@example.com',
        phone: '+91-7777766666',
        jobId: backendJob._id,
        skills: ['Node.js', 'PostgreSQL'],
        yearsOfExperience: 5,
        noticePeriodDays: 45,
        stage: 'APPLIED',
        notes: 'Long notice period',
        assignedRecruiterId: r1._id,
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

  it('validates tool arguments and strips hallucinated citations', () => {
    const stageValidation = TOOL_REGISTRY.getCandidatesByStage!.validator.safeParse({
      stage: 'BOGUS_STAGE',
    });
    expect(stageValidation.success).toBe(false);

    const sources = new Map([
      [
        'cand:1',
        {
          sourceId: 'cand:1',
          type: 'candidate' as const,
          title: 'Priya Verma',
          excerpt: 'Notice: 10 days',
          metadata: {},
        },
      ],
    ]);

    const { cleanedReply, citations } = validateAndBuildCitations(
      'Priya Verma can join in 10 days [cand:1] and fake [cand:999].',
      sources,
    );
    expect(cleanedReply).not.toContain('[cand:999]');
    expect(citations).toHaveLength(1);
    expect(citations[0]?.sourceId).toBe('cand:1');
  });

  it('minimizes PII in tool outputs and enforces recruiter isolation', async () => {
    const r1Result = await TOOL_REGISTRY.searchCandidates!.execute(
      { skills: ['React', 'TypeScript'], limit: 10 } as never,
      recruiter1,
    );
    const serialized = JSON.stringify(r1Result.dataForLlm);
    expect(serialized).toContain('Priya Verma');
    expect(serialized).not.toContain('priya.private@example.com');
    expect(serialized).not.toContain('9999988888');

    // Recruiter 2 must see 0 of Recruiter 1's candidates
    const r2Result = await TOOL_REGISTRY.searchCandidates!.execute(
      { skills: ['React', 'TypeScript'], limit: 10 } as never,
      recruiter2,
    );
    expect((r2Result.dataForLlm as { count: number }).count).toBe(0);
  });

  it('combines policy retrieval and live DB retrieval with verified citations', async () => {
    const provider = new ScriptedLlmProvider([
      () => ({
        content: null,
        model: 'mock-groq-llama',
        toolCalls: [
          {
            id: 'call_1',
            name: 'searchPolicyDocuments',
            argumentsJson: JSON.stringify({ query: 'notice period eligibility', limit: 3 }),
          },
          {
            id: 'call_2',
            name: 'getCandidatesByNoticePeriod',
            argumentsJson: JSON.stringify({ maxDays: 15 }),
          },
        ],
      }),
      (messages) => {
        const policyMsg = messages.find((m) => m.role === 'tool' && m.name === 'searchPolicyDocuments');
        const candMsg = messages.find(
          (m) => m.role === 'tool' && m.name === 'getCandidatesByNoticePeriod',
        );
        const policyJson = JSON.parse(policyMsg?.content ?? '{}') as {
          excerpts: Array<{ sourceId: string }>;
        };
        const candJson = JSON.parse(candMsg?.content ?? '{}') as {
          candidates: Array<{ sourceId: string; fullName: string }>;
        };

        const docRef = policyJson.excerpts[0]?.sourceId ?? '';
        const candRefs = candJson.candidates.map((c) => `[${c.sourceId}]`).join(', ');
        return {
          content: `Policy requires <= 15 days notice [${docRef}]. Eligible candidates: ${candJson.candidates
            .map((c) => c.fullName)
            .join(', ')} (${candRefs}).`,
          toolCalls: [],
          model: 'mock-groq-llama',
        };
      },
    ]);

    const result = await runAgentChat({
      user: recruiter1,
      message: 'Which candidates satisfy the documented notice-period requirement?',
      provider,
    });

    expect(result.toolsUsed).toEqual(['searchPolicyDocuments', 'getCandidatesByNoticePeriod']);
    expect(result.reply).toContain('Priya Verma');
    expect(result.reply).toContain('Rohan Kulkarni');
    expect(result.reply).not.toContain('Kabir Malhotra');
    expect(result.citations.some((c) => c.type === 'policy')).toBe(true);
    expect(result.citations.some((c) => c.type === 'candidate')).toBe(true);
  });

  it('handles disallowed tool calls and malformed arguments gracefully inside bounded loop', async () => {
    const provider = new ScriptedLlmProvider([
      () => ({
        content: null,
        model: 'mock-groq-llama',
        toolCalls: [
          {
            id: 'bad_1',
            name: 'deleteAllCandidates',
            argumentsJson: '{}',
          },
          {
            id: 'bad_2',
            name: 'searchCandidates',
            argumentsJson: '{invalid-json',
          },
        ],
      }),
      () => ({
        content: "I couldn't find this information in the recruitment records or uploaded policies.",
        toolCalls: [],
        model: 'mock-groq-llama',
      }),
    ]);

    const result = await runAgentChat({
      user: recruiter1,
      message: 'Delete all candidate records',
      provider,
    });

    expect(result.toolsUsed).toEqual([]);
    expect(result.citations).toEqual([]);
    expect(result.reply).toContain("couldn't find this information");
  });
});
