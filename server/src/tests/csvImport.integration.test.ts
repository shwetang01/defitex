import fs from 'node:fs/promises';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { CandidateModel } from '../models/candidate.model.js';
import { JobModel } from '../models/job.model.js';
import { UserModel } from '../models/user.model.js';
import { hashPassword } from '../services/auth.service.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/testDb.js';

describe('CSV Import Preview & Confirmation Integration', () => {
  const app = createApp();
  let recruiterCookie: string[];
  let viewerCookie: string[];

  beforeAll(async () => {
    await startTestDatabase();
  });

  afterAll(async () => {
    await stopTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    const passwordHash = await hashPassword('Password123!');
    const [recruiter] = await UserModel.create([
      { name: 'Ananya', email: 'recruiter@recruitflow.demo', passwordHash, role: 'RECRUITER' },
      { name: 'Viewer', email: 'viewer@recruitflow.demo', passwordHash, role: 'VIEWER' },
    ]);

    const [backendJob, frontendJob] = await JobModel.create([
      {
        title: 'Backend Developer',
        department: 'Engineering',
        location: 'Gurugram',
        employmentType: 'FULL_TIME',
        description: 'Build backend APIs',
        status: 'OPEN',
        assignedRecruiterId: recruiter._id,
      },
      {
        title: 'Frontend Engineer (React + TypeScript)',
        department: 'Engineering',
        location: 'Remote',
        employmentType: 'FULL_TIME',
        description: 'Build frontend UI',
        status: 'OPEN',
        assignedRecruiterId: recruiter._id,
      },
    ]);

    // Seed Priya Verma so messy CSV triggers DB duplicate detection without overwriting her
    await CandidateModel.create({
      fullName: 'Priya Verma',
      email: 'priya.verma@example.com',
      phone: '+91-9810011223',
      jobId: frontendJob._id,
      skills: ['React', 'TypeScript'],
      yearsOfExperience: 3,
      noticePeriodDays: 10,
      stage: 'SCREENING',
      notes: 'Original seeded record',
      assignedRecruiterId: recruiter._id,
      version: 1,
    });

    expect(backendJob.title).toBe('Backend Developer');

    const rLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'recruiter@recruitflow.demo', password: 'Password123!' });
    recruiterCookie = rLogin.headers['set-cookie'] as string[];

    const vLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'viewer@recruitflow.demo', password: 'Password123!' });
    viewerCookie = vLogin.headers['set-cookie'] as string[];
  });

  it('previews messy-candidates.csv without modifying DB, then confirms only valid non-duplicate rows', async () => {
    const csvPath = path.resolve(process.cwd(), '../fixtures/messy-candidates.csv');
    const csvBuffer = await fs.readFile(csvPath);

    // Viewer cannot preview or confirm
    const viewerAttempt = await request(app)
      .post('/api/import/csv/preview')
      .set('Cookie', viewerCookie)
      .attach('file', csvBuffer, 'messy-candidates.csv');
    expect(viewerAttempt.status).toBe(403);

    const previewRes = await request(app)
      .post('/api/import/csv/preview')
      .set('Cookie', recruiterCookie)
      .attach('file', csvBuffer, 'messy-candidates.csv');

    expect(previewRes.status).toBe(200);
    const { previewId, summary } = previewRes.body.data;
    expect(summary.totalRows).toBe(13);
    expect(summary.validRows).toBe(4);
    expect(summary.duplicateRows).toBe(2);
    expect(summary.blankRowsSkipped).toBe(1);
    expect(summary.invalidRows).toBe(6);

    // DB must still contain only the 1 seeded candidate before confirmation
    expect(await CandidateModel.countDocuments()).toBe(1);

    const confirmRes = await request(app)
      .post('/api/import/csv/confirm')
      .set('Cookie', recruiterCookie)
      .send({ previewId });

    expect(confirmRes.status).toBe(200);
    expect(confirmRes.body.data.importedCount).toBe(4);

    // Total candidates now = 1 seeded + 4 imported = 5
    expect(await CandidateModel.countDocuments()).toBe(5);

    // Existing Priya Verma record must NOT be overwritten
    const priya = await CandidateModel.findOne({ email: 'priya.verma@example.com' }).lean();
    expect(priya?.stage).toBe('SCREENING');
    expect(priya?.notes).toBe('Original seeded record');

    // Simran Kaur's "1 month" became 30 days and missing phone became null
    const simran = await CandidateModel.findOne({ email: 'simran.kaur@example.com' }).lean();
    expect(simran?.noticePeriodDays).toBe(30);
    expect(simran?.phone).toBeNull();
    expect(simran?.stage).toBe('OFFER');
  });
});
