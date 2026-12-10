import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app.js';
import { redactSensitiveData } from '../utils/logger.js';

describe('Health & Core Express Setup', () => {
  const app = createApp();

  it('GET /api/health returns 200 with standard API envelope', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.service).toBe('recruitflow-ai-server');
    expect(['connected', 'connecting', 'disconnected', 'disconnecting']).toContain(
      res.body.data.database,
    );
  });

  it('GET /api/unknown returns 404 with standard error envelope', async () => {
    const res = await request(app).get('/api/unknown');
    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      success: false,
      error: {
        code: 'NOT_FOUND',
        message: 'The requested endpoint does not exist.',
      },
    });
  });

  it('redacts sensitive fields in logs', () => {
    const redacted = redactSensitiveData({
      email: 'alice@example.com',
      password: 'super-secret-password',
      nested: {
        authorization: 'Bearer abc',
        groq_api_key: 'gsk_12345',
      },
    }) as Record<string, unknown>;

    expect(redacted.email).toBe('alice@example.com');
    expect(redacted.password).toBe('[REDACTED]');
    expect((redacted.nested as Record<string, unknown>).authorization).toBe('[REDACTED]');
    expect((redacted.nested as Record<string, unknown>).groq_api_key).toBe('[REDACTED]');
  });
});
