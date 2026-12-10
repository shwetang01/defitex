import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { UserModel } from '../models/user.model.js';
import { hashPassword } from '../services/auth.service.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/testDb.js';

describe('Recruitment CRUD, Stage Transitions & RBAC Ownership', () => {
  const app = createApp();

  let adminCookie: string[];
  let recruiter1Cookie: string[];
  let recruiter2Cookie: string[];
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
    await UserModel.create([
      { name: 'Admin', email: 'admin@recruitflow.demo', passwordHash, role: 'ADMIN' },
      { name: 'Recruiter One', email: 'r1@recruitflow.demo', passwordHash, role: 'RECRUITER' },
      { name: 'Recruiter Two', email: 'r2@recruitflow.demo', passwordHash, role: 'RECRUITER' },
      { name: 'Viewer', email: 'viewer@recruitflow.demo', passwordHash, role: 'VIEWER' },
    ]);

    const login = async (email: string) => {
      const res = await request(app).post('/api/auth/login').send({ email, password: 'Password123!' });
      return res.headers['set-cookie'] as string[];
    };

    adminCookie = await login('admin@recruitflow.demo');
    recruiter1Cookie = await login('r1@recruitflow.demo');
    recruiter2Cookie = await login('r2@recruitflow.demo');
    viewerCookie = await login('viewer@recruitflow.demo');
  });

  it('creates jobs and candidates, enforces safe job deletion and stage transition rules', async () => {
    const jobRes = await request(app).post('/api/jobs').set('Cookie', recruiter1Cookie).send({
      title: 'Backend Developer',
      department: 'Engineering',
      location: 'Gurugram',
      employmentType: 'FULL_TIME',
      description: 'Build reliable Node.js and MongoDB services.',
      status: 'OPEN',
    });
    expect(jobRes.status).toBe(201);
    const jobId = jobRes.body.data.id as string;

    const candRes = await request(app)
      .post('/api/candidates')
      .set('Cookie', recruiter1Cookie)
      .send({
        fullName: 'Priya Verma',
        email: 'PRIYA.VERMA@example.com',
        phone: '+91-9810011223',
        jobId,
        skills: ['React', 'TypeScript'],
        yearsOfExperience: 3,
        noticePeriodDays: 10,
        stage: 'APPLIED',
      });
    expect(candRes.status).toBe(201);
    expect(candRes.body.data.email).toBe('priya.verma@example.com');
    const candidateId = candRes.body.data.id as string;

    // Unsafe job deletion blocked while candidate exists
    const deleteJobBlocked = await request(app)
      .delete(`/api/jobs/${jobId}`)
      .set('Cookie', recruiter1Cookie);
    expect(deleteJobBlocked.status).toBe(409);
    expect(deleteJobBlocked.body.error.code).toBe('JOB_HAS_CANDIDATES');

    // Invalid stage transition (APPLIED -> HIRED) rejected
    const invalidStage = await request(app)
      .patch(`/api/candidates/${candidateId}/stage`)
      .set('Cookie', recruiter1Cookie)
      .send({ stage: 'HIRED' });
    expect(invalidStage.status).toBe(400);
    expect(invalidStage.body.error.code).toBe('INVALID_STAGE_TRANSITION');

    // Valid stage transition (APPLIED -> SCREENING) increments version
    const validStage = await request(app)
      .patch(`/api/candidates/${candidateId}/stage`)
      .set('Cookie', recruiter1Cookie)
      .send({ stage: 'SCREENING', expectedVersion: 1 });
    expect(validStage.status).toBe(200);
    expect(validStage.body.data.stage).toBe('SCREENING');
    expect(validStage.body.data.version).toBe(2);

    // Dashboard reflects live counts
    const dashRes = await request(app).get('/api/dashboard').set('Cookie', recruiter1Cookie);
    expect(dashRes.status).toBe(200);
    expect(dashRes.body.data.totalCandidates).toBe(1);
    expect(dashRes.body.data.openJobs).toBe(1);

    // Delete candidate then delete job succeeds
    const delCand = await request(app)
      .delete(`/api/candidates/${candidateId}`)
      .set('Cookie', recruiter1Cookie);
    expect(delCand.status).toBe(200);

    const delJob = await request(app).delete(`/api/jobs/${jobId}`).set('Cookie', recruiter1Cookie);
    expect(delJob.status).toBe(200);
  });

  it('enforces recruiter ownership and viewer read-only permissions', async () => {
    const jobRes = await request(app).post('/api/jobs').set('Cookie', recruiter1Cookie).send({
      title: 'Platform Engineer',
      department: 'Platform',
      location: 'Remote',
      employmentType: 'FULL_TIME',
      description: 'Maintain CI/CD and cloud infrastructure.',
    });
    const jobId = jobRes.body.data.id as string;

    const candRes = await request(app)
      .post('/api/candidates')
      .set('Cookie', recruiter1Cookie)
      .send({
        fullName: 'Rohan Kulkarni',
        email: 'rohan@example.com',
        jobId,
        skills: ['Node.js'],
        yearsOfExperience: 4,
      });
    const candidateId = candRes.body.data.id as string;

    // Recruiter 2 cannot see or modify Recruiter 1's candidate or job
    const r2List = await request(app).get('/api/candidates').set('Cookie', recruiter2Cookie);
    expect(r2List.status).toBe(200);
    expect(r2List.body.data).toHaveLength(0);

    const r2Detail = await request(app)
      .get(`/api/candidates/${candidateId}`)
      .set('Cookie', recruiter2Cookie);
    expect(r2Detail.status).toBe(403);

    const r2Stage = await request(app)
      .patch(`/api/candidates/${candidateId}/stage`)
      .set('Cookie', recruiter2Cookie)
      .send({ stage: 'SCREENING' });
    expect(r2Stage.status).toBe(403);

    // Viewer can read but cannot create or mutate
    const viewerRead = await request(app).get('/api/candidates').set('Cookie', viewerCookie);
    expect(viewerRead.status).toBe(200);
    expect(viewerRead.body.data).toHaveLength(1);

    const viewerCreate = await request(app).post('/api/jobs').set('Cookie', viewerCookie).send({
      title: 'Blocked Job',
      department: 'Eng',
      location: 'Remote',
      description: 'Should fail for viewer role.',
    });
    expect(viewerCreate.status).toBe(403);

    const viewerMutate = await request(app)
      .patch(`/api/candidates/${candidateId}/stage`)
      .set('Cookie', viewerCookie)
      .send({ stage: 'SCREENING' });
    expect(viewerMutate.status).toBe(403);

    // Admin sees everything
    const adminRead = await request(app).get('/api/candidates').set('Cookie', adminCookie);
    expect(adminRead.status).toBe(200);
    expect(adminRead.body.data).toHaveLength(1);
  });
});
