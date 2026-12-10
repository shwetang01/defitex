import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { UserModel } from '../models/user.model.js';
import { AuditLogModel } from '../models/auditLog.model.js';
import { hashPassword } from '../services/auth.service.js';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/testDb.js';

describe('Authentication, RBAC & Audit Logging', () => {
  const app = createApp();

  beforeAll(async () => {
    await startTestDatabase();
  });

  afterAll(async () => {
    await stopTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
  });

  it('logs in with valid credentials, sets HTTP-only cookie, and resolves /api/auth/me from DB', async () => {
    const passwordHash = await hashPassword('Password123!');
    await UserModel.create({
      name: 'Admin User',
      email: 'admin@recruitflow.demo',
      passwordHash,
      role: 'ADMIN',
    });

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({ email: 'ADMIN@recruitflow.demo', password: 'Password123!' });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.success).toBe(true);
    expect(loginRes.body.data.user.email).toBe('admin@recruitflow.demo');
    expect(loginRes.body.data.user.role).toBe('ADMIN');
    expect(loginRes.body.data.user.passwordHash).toBeUndefined();

    const setCookieHeader = loginRes.headers['set-cookie'] as string[] | undefined;
    expect(setCookieHeader).toBeDefined();
    expect(setCookieHeader?.[0]).toContain('rf_token=');
    expect(setCookieHeader?.[0]).toContain('HttpOnly');

    const meRes = await request(app).get('/api/auth/me').set('Cookie', setCookieHeader!);
    expect(meRes.status).toBe(200);
    expect(meRes.body.data.user.role).toBe('ADMIN');

    const auditCount = await AuditLogModel.countDocuments({
      action: 'USER_LOGIN',
      outcome: 'SUCCESS',
    });
    expect(auditCount).toBe(1);
  });

  it('rejects unauthenticated requests and invalid passwords', async () => {
    const passwordHash = await hashPassword('Password123!');
    await UserModel.create({
      name: 'Recruiter User',
      email: 'recruiter@recruitflow.demo',
      passwordHash,
      role: 'RECRUITER',
    });

    const unauthRes = await request(app).get('/api/auth/me');
    expect(unauthRes.status).toBe(401);

    const badLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'recruiter@recruitflow.demo', password: 'WrongPassword!' });
    expect(badLogin.status).toBe(401);

    const failedAudit = await AuditLogModel.countDocuments({
      action: 'USER_LOGIN',
      outcome: 'FAILURE',
    });
    expect(failedAudit).toBe(1);
  });

  it('enforces ADMIN-only user creation and reflects DB role changes immediately', async () => {
    const passwordHash = await hashPassword('Password123!');
    const admin = await UserModel.create({
      name: 'Admin',
      email: 'admin@recruitflow.demo',
      passwordHash,
      role: 'ADMIN',
    });
    const recruiter = await UserModel.create({
      name: 'Recruiter',
      email: 'recruiter@recruitflow.demo',
      passwordHash,
      role: 'RECRUITER',
    });

    const recruiterLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'recruiter@recruitflow.demo', password: 'Password123!' });
    const recruiterCookie = recruiterLogin.headers['set-cookie'] as string[];

    // Recruiter cannot create users
    const forbiddenCreate = await request(app)
      .post('/api/users')
      .set('Cookie', recruiterCookie)
      .send({
        name: 'New Viewer',
        email: 'viewer@recruitflow.demo',
        password: 'Password123!',
        role: 'VIEWER',
      });
    expect(forbiddenCreate.status).toBe(403);

    // Admin can create users
    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin@recruitflow.demo', password: 'Password123!' });
    const adminCookie = adminLogin.headers['set-cookie'] as string[];

    const createdRes = await request(app)
      .post('/api/users')
      .set('Cookie', adminCookie)
      .send({
        name: 'New Viewer',
        email: 'viewer@recruitflow.demo',
        password: 'Password123!',
        role: 'VIEWER',
      });
    expect(createdRes.status).toBe(201);
    expect(createdRes.body.data.role).toBe('VIEWER');

    // Demote admin in DB and verify /me reflects DB role, not stale JWT
    await UserModel.findByIdAndUpdate(admin._id, { role: 'VIEWER' });
    const meAfterDemotion = await request(app).get('/api/auth/me').set('Cookie', adminCookie);
    expect(meAfterDemotion.status).toBe(200);
    expect(meAfterDemotion.body.data.user.role).toBe('VIEWER');

    // Recruiter still exists
    expect(recruiter.email).toBe('recruiter@recruitflow.demo');
  });
});
