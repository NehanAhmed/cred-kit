import express, { type Express } from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { resolveCredConfig, type CredExpressConfig } from '../config.js';
import { createRouter } from '../router.js';
import { makeDeps, TEST_JWT_SECRET } from './fakes.js';
import { TEST_USER } from './helpers.js';

const makeEmailLessApp = (): { app: Express } => {
  const fakes = makeDeps();
  const input: CredExpressConfig = {
    database: {
      user: fakes.users,
      refreshToken: fakes.tokens,
      audit: fakes.audit
    },
    email: false,
    jwtSecret: TEST_JWT_SECRET,
    clientUrl: 'http://localhost:3000',
    backendUrl: 'http://localhost:5000',
    core: { requireEmailVerification: false }
  };
  const config = resolveCredConfig(input);
  const app = express();
  app.use(
    '/api',
    createRouter(config, {
      userDatabase: fakes.users,
      refreshTokenDatabase: fakes.tokens,
      auditDatabase: fakes.audit
    })
  );

  return { app };
};

describe('email-less deployments', () => {
  it('omits email routes and allows immediate registration/login', async () => {
    const { app } = makeEmailLessApp();

    const registered = await request(app).post('/api/auth').send(TEST_USER);
    expect(registered.status).toBe(201);
    expect(registered.body.message).toBe('Registration successful.');

    const login = await request(app)
      .post('/api/auth/login')
      .send({ email: TEST_USER.email, password: TEST_USER.password });
    expect(login.status).toBe(200);
    expect(login.body.message).toBe('Logged in successfully');

    const verify = await request(app).get('/api/auth/verify-email/any-token');
    expect(verify.status).toBe(404);

    const resend = await request(app)
      .post('/api/auth/resend-verification')
      .send({ email: TEST_USER.email });
    expect(resend.status).toBe(404);

    const forgot = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: TEST_USER.email });
    expect(forgot.status).toBe(404);

    const reset = await request(app)
      .post('/api/auth/reset-password')
      .send({ token: 'token', password: 'NewSecurePass1' });
    expect(reset.status).toBe(404);

    const health = await request(app).get('/api/health');
    expect(health.status).toBe(200);
  });
});
