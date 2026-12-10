import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { runAgentChat } from '../agent/agent.service.js';
import type { LlmCompletionResult, LlmProvider } from '../agent/types.js';
import { AuditLogModel } from '../models/auditLog.model.js';
import { CandidateModel } from '../models/candidate.model.js';
import { JobModel } from '../models/job.model.js';
import { PendingActionModel } from '../models/pendingAction.model.js';
import { UserModel } from '../models/user.model.js';
import { hashPassword } from '../services/auth.service.js';
import {
  approvePendingAction,
  createNotesUpdateProposal,
  createStageChangeProposal,
} from '../services/pendingAction.service.js';
import type { AuthUser } from '../types/auth.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/testDb.js';

class ProposalMockProvider implements LlmProvider {
  public readonly modelName = 'mock-groq';
  private step = 0;

  async createChatCompletion(): Promise<LlmCompletionResult> {
    this.step += 1;
    if (this.step === 1) {
      return {
        content: null,
        model: this.modelName,
        toolCalls: [
          {
            id: 'call_stage',
            name: 'proposeCandidateStageChange',
            argumentsJson: JSON.stringify({
              candidateName: 'Priya Verma',
              newStage: 'INTERVIEW',
              reason: 'Completed technical screening',
            }),
          },
        ],
      };
    }
    return {
      content:
        'I have proposed moving Priya Verma from SCREENING to INTERVIEW. Please confirm via the approval card before any database change occurs.',
      model: this.modelName,
      toolCalls: [],
    };
  }
}

describe('Safe Actions & Human-in-the-Loop Approval (Transactions, Concurrency & Security)', () => {
  const app = createApp();

  let recruiter1: AuthUser;
  let recruiter1Cookie: string[];
  let recruiter2Cookie: string[];
  let viewerCookie: string[];
  let candidateId: string;

  beforeAll(async () => {
    await startTestDatabase();
  });

  afterAll(async () => {
    await stopTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    const passwordHash = await hashPassword('Password123!');
    const [r1] = await UserModel.create([
      { name: 'Ananya', email: 'r1@recruitflow.demo', passwordHash, role: 'RECRUITER' },
      { name: 'Vikram', email: 'r2@recruitflow.demo', passwordHash, role: 'RECRUITER' },
      { name: 'Meera', email: 'viewer@recruitflow.demo', passwordHash, role: 'VIEWER' },
    ]);

    recruiter1 = { id: r1._id.toString(), name: r1.name, email: r1.email, role: 'RECRUITER' };

    const job = await JobModel.create({
      title: 'Frontend Engineer',
      department: 'Engineering',
      location: 'Remote',
      employmentType: 'FULL_TIME',
      description: 'React & TypeScript',
      status: 'OPEN',
      assignedRecruiterId: r1._id,
    });

    const candidate = await CandidateModel.create({
      fullName: 'Priya Verma',
      email: 'priya@example.com',
      phone: '+91-9810011223',
      jobId: job._id,
      skills: ['React', 'TypeScript'],
      yearsOfExperience: 3,
      noticePeriodDays: 10,
      stage: 'SCREENING',
      notes: 'Initial screening completed',
      assignedRecruiterId: r1._id,
      version: 1,
    });
    candidateId = candidate._id.toString();

    const login = async (email: string) => {
      const res = await request(app).post('/api/auth/login').send({ email, password: 'Password123!' });
      return res.headers['set-cookie'] as string[];
    };

    recruiter1Cookie = await login('r1@recruitflow.demo');
    recruiter2Cookie = await login('r2@recruitflow.demo');
    viewerCookie = await login('viewer@recruitflow.demo');
  });

  it('keeps candidate unchanged while pending, approves atomically, and ignores forged body payloads', async () => {
    const chatRes = await runAgentChat({
      user: recruiter1,
      message: 'Move Priya Verma to the interview stage.',
      provider: new ProposalMockProvider(),
    });

    expect(chatRes.pendingActions).toHaveLength(1);
    const actionId = chatRes.pendingActions[0]!.actionId;

    // Candidate must remain in SCREENING v1 while pending
    const beforeApproval = await CandidateModel.findById(candidateId).lean();
    expect(beforeApproval?.stage).toBe('SCREENING');
    expect(beforeApproval?.version).toBe(1);

    // Chatting "yes" must NOT execute the action
    const yesProvider: LlmProvider = {
      modelName: 'mock-groq',
      async createChatCompletion() {
        return {
          content: 'Please use the approval card.',
          toolCalls: [],
          model: 'mock-groq',
        };
      },
    };
    await runAgentChat({ user: recruiter1, message: 'yes', provider: yesProvider });
    expect((await CandidateModel.findById(candidateId).lean())?.stage).toBe('SCREENING');

    // Attempt to forge proposedStage in approval request body — server ignores body
    const approveRes = await request(app)
      .post(`/api/actions/${actionId}/approve`)
      .set('Cookie', recruiter1Cookie)
      .send({ proposedValue: { stage: 'HIRED' } });

    expect(approveRes.status).toBe(200);
    expect(approveRes.body.data.candidate.stage).toBe('INTERVIEW');
    expect(approveRes.body.data.candidate.version).toBe(2);
    expect(approveRes.body.data.action.status).toBe('APPROVED');

    // Audit log recorded
    const audit = await AuditLogModel.findOne({ action: 'AI_ACTION_APPROVED' }).lean();
    expect(audit).not.toBeNull();
    expect(audit?.newValue?.stage).toBe('INTERVIEW');
  });

  it('blocks duplicate, concurrent, expired, stale, tampered, and unauthorized approvals', async () => {
    const pending = await createStageChangeProposal({
      user: recruiter1,
      candidateId,
      newStage: 'INTERVIEW',
      reason: 'Ready for interview',
    });

    // Unauthorized user (Recruiter 2 and Viewer) cannot view or approve
    const r2Approve = await request(app)
      .post(`/api/actions/${pending.actionId}/approve`)
      .set('Cookie', recruiter2Cookie);
    expect(r2Approve.status).toBe(403);

    const viewerApprove = await request(app)
      .post(`/api/actions/${pending.actionId}/approve`)
      .set('Cookie', viewerCookie);
    expect(viewerApprove.status).toBe(403);

    // Concurrent approval requests: exactly 1 succeeds, 1 fails with 409
    const [resA, resB] = await Promise.all([
      request(app).post(`/api/actions/${pending.actionId}/approve`).set('Cookie', recruiter1Cookie),
      request(app).post(`/api/actions/${pending.actionId}/approve`).set('Cookie', recruiter1Cookie),
    ]);

    const statuses = [resA.status, resB.status].sort((a, b) => a - b);
    expect(statuses).toEqual([200, 409]);

    const afterConcurrent = await CandidateModel.findById(candidateId).lean();
    expect(afterConcurrent?.version).toBe(2);

    // Duplicate approval on already-approved action fails
    const dupRes = await request(app)
      .post(`/api/actions/${pending.actionId}/approve`)
      .set('Cookie', recruiter1Cookie);
    expect(dupRes.status).toBe(409);

    // Expired action cannot be approved
    const expiredProposal = await createStageChangeProposal({
      user: recruiter1,
      candidateId,
      newStage: 'OFFER',
    });
    await PendingActionModel.updateOne(
      { actionId: expiredProposal.actionId },
      { $set: { expiresAt: new Date(Date.now() - 60_000) } },
    );
    const expiredRes = await request(app)
      .post(`/api/actions/${expiredProposal.actionId}/approve`)
      .set('Cookie', recruiter1Cookie);
    expect(expiredRes.status).toBe(410);
    expect((await CandidateModel.findById(candidateId).lean())?.stage).toBe('INTERVIEW');

    // Stale candidate version cannot be approved
    const staleProposal = await createStageChangeProposal({
      user: recruiter1,
      candidateId,
      newStage: 'OFFER',
    });
    await CandidateModel.updateOne({ _id: candidateId }, { $inc: { version: 1 } });
    const staleRes = await request(app)
      .post(`/api/actions/${staleProposal.actionId}/approve`)
      .set('Cookie', recruiter1Cookie);
    expect(staleRes.status).toBe(409);
    expect(staleRes.body.error.code).toBe('STALE_CANDIDATE_VERSION');

    // Tampered payload fails integrity check
    const tamperedProposal = await createStageChangeProposal({
      user: recruiter1,
      candidateId,
      newStage: 'OFFER',
    });
    await PendingActionModel.updateOne(
      { actionId: tamperedProposal.actionId },
      { $set: { proposedValue: { stage: 'HIRED' } } },
    );
    const tamperedRes = await request(app)
      .post(`/api/actions/${tamperedProposal.actionId}/approve`)
      .set('Cookie', recruiter1Cookie);
    expect(tamperedRes.status).toBe(409);
    expect(tamperedRes.body.error.code).toBe('ACTION_INTEGRITY_ERROR');
  });

  it('supports rejection, rolls back on DB failure, and handles second safe action (notes update)', async () => {
    const rejectTarget = await createStageChangeProposal({
      user: recruiter1,
      candidateId,
      newStage: 'INTERVIEW',
    });

    const rejectRes = await request(app)
      .post(`/api/actions/${rejectTarget.actionId}/reject`)
      .set('Cookie', recruiter1Cookie);
    expect(rejectRes.status).toBe(200);
    expect(rejectRes.body.data.action.status).toBe('REJECTED');
    expect((await CandidateModel.findById(candidateId).lean())?.stage).toBe('SCREENING');

    // Simulate DB failure mid-transaction during approval -> PendingAction must stay PENDING
    const failTarget = await createStageChangeProposal({
      user: recruiter1,
      candidateId,
      newStage: 'INTERVIEW',
    });
    const saveSpy = vi
      .spyOn(CandidateModel.prototype, 'save')
      .mockRejectedValueOnce(new Error('Simulated DB write failure'));

    await expect(approvePendingAction(failTarget.actionId, recruiter1)).rejects.toThrow(
      'Simulated DB write failure',
    );
    saveSpy.mockRestore();

    const stillPending = await PendingActionModel.findOne({ actionId: failTarget.actionId }).lean();
    expect(stillPending?.status).toBe('PENDING');
    expect((await CandidateModel.findById(candidateId).lean())?.stage).toBe('SCREENING');

    // Second safe action: notes update
    const notesProposal = await createNotesUpdateProposal({
      user: recruiter1,
      candidateId,
      notes: 'Updated notes after panel review: strong React architecture.',
      reason: 'Panel feedback summary',
    });

    const notesApprove = await request(app)
      .post(`/api/actions/${notesProposal.actionId}/approve`)
      .set('Cookie', recruiter1Cookie);
    expect(notesApprove.status).toBe(200);
    expect(notesApprove.body.data.candidate.notes).toContain('strong React architecture');
  });
});
