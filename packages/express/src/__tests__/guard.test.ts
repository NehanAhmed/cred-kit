import { generateAccessToken } from '@cred-kit/core';
import cookieParser from 'cookie-parser';
import crypto from 'node:crypto';
import express, { type Express } from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createAuthGuard } from '../middleware/auth.middleware.js';
import { buildUser, makeDeps, TEST_JWT_SECRET, type FakeUserDatabase } from './fakes.js';

const USER = {
  id: 'user-1',
  email: 'johndoe@example.com',
  username: 'johndoe',
  tokenVersion: 0
};

/** Signs an HS256 token without pulling a JWT library into this package. */
const signTestToken = (payload: Record<string, unknown>): string => {
  const encode = (value: unknown): string =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  const header = encode({ alg: 'HS256', typ: 'JWT' });
  const body = encode(payload);
  const signature = crypto
    .createHmac('sha256', TEST_JWT_SECRET)
    .update(`${header}.${body}`)
    .digest('base64url');

  return `${header}.${body}.${signature}`;
};

type GuardOptions = {
  cookieParser?: boolean;
  cookieName?: string;
  auditDatabase?: ReturnType<typeof makeDeps>['audit'];
  logger?: { error: (...args: unknown[]) => void };
};

const buildGuardApp = (userDatabase: FakeUserDatabase, options: GuardOptions = {}): Express => {
  const app = express();

  if (options.cookieParser) app.use(cookieParser());

  app.get(
    '/protected',
    createAuthGuard({
      jwtSecret: TEST_JWT_SECRET,
      userDatabase,
      ...(options.cookieName === undefined ? {} : { cookieName: options.cookieName }),
      ...(options.auditDatabase === undefined ? {} : { auditDatabase: options.auditDatabase }),
      ...(options.logger === undefined ? {} : { logger: options.logger })
    }),
    (req, res) => {
      res.json({ user: req.user });
    }
  );

  return app;
};

const seededGuardApp = (
  options: GuardOptions = {}
): { app: Express; userDatabase: FakeUserDatabase } => {
  const deps = makeDeps();
  deps.users.users.push(buildUser({ isVerified: true, tokenVersion: 0 }, USER.id));

  return {
    app: buildGuardApp(deps.users, options),
    userDatabase: deps.users
  };
};

const accessToken = (overrides: Partial<typeof USER> = {}): string =>
  generateAccessToken({ ...USER, ...overrides }, TEST_JWT_SECRET);

describe('createAuthGuard', () => {
  it('attaches the verified payload to req.user without cookie-parser', async () => {
    const { app } = seededGuardApp();

    const response = await request(app).get('/protected').set('Cookie', `token=${accessToken()}`);

    expect(response.status).toBe(200);
    expect(response.body.user).toMatchObject({
      ...USER,
      tokenType: 'access'
    });
  });

  it('attaches the verified payload when cookie-parser is mounted', async () => {
    const { app } = seededGuardApp({ cookieParser: true });

    const response = await request(app).get('/protected').set('Cookie', `token=${accessToken()}`);

    expect(response.status).toBe(200);
    expect(response.body.user).toMatchObject({ ...USER, tokenType: 'access' });
  });

  it('returns the standard 401 envelope when the cookie is missing', async () => {
    const { app } = seededGuardApp();

    const response = await request(app).get('/protected');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      success: false,
      message: 'Unauthorized',
      error: 'Unauthorized'
    });
  });

  it('returns 401 Invalid token for a malformed token', async () => {
    const { app } = seededGuardApp();

    const response = await request(app).get('/protected').set('Cookie', 'token=not-a-jwt');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      success: false,
      message: 'Invalid token',
      error: 'Invalid token'
    });
  });

  it('returns 401 Invalid token for a refresh-type token', async () => {
    const { app } = seededGuardApp();
    const refreshToken = signTestToken({
      ...USER,
      tokenType: 'refresh',
      exp: Math.floor(Date.now() / 1000) + 60
    });

    const response = await request(app).get('/protected').set('Cookie', `token=${refreshToken}`);

    expect(response.status).toBe(401);
    expect(response.body.message).toBe('Invalid token');
  });

  it('returns 401 Invalid token for an expired token', async () => {
    const { app } = seededGuardApp();
    const expired = signTestToken({
      ...USER,
      tokenType: 'access',
      exp: Math.floor(Date.now() / 1000) - 60
    });

    const response = await request(app).get('/protected').set('Cookie', `token=${expired}`);

    expect(response.status).toBe(401);
    expect(response.body.message).toBe('Invalid token');
  });

  it('rejects a token whose user no longer exists', async () => {
    const deps = makeDeps();
    const app = buildGuardApp(deps.users);

    const response = await request(app).get('/protected').set('Cookie', `token=${accessToken()}`);

    expect(response.status).toBe(401);
    expect(response.body.message).toBe('Invalid token');
  });

  it('rejects an unverified user even with a valid token', async () => {
    const deps = makeDeps();
    deps.users.users.push(buildUser({ isVerified: false, tokenVersion: 0 }, USER.id));
    const app = buildGuardApp(deps.users);

    const response = await request(app).get('/protected').set('Cookie', `token=${accessToken()}`);

    expect(response.status).toBe(401);
    expect(response.body.message).toBe('Invalid token');
  });

  it('rejects a token whose tokenVersion no longer matches the user', async () => {
    const deps = makeDeps();
    deps.users.users.push(buildUser({ isVerified: true, tokenVersion: 1 }, USER.id));
    const app = buildGuardApp(deps.users);

    const stale = await request(app)
      .get('/protected')
      .set('Cookie', `token=${accessToken({ tokenVersion: 0 })}`);
    expect(stale.status).toBe(401);
    expect(stale.body.message).toBe('Invalid token');

    const current = await request(app)
      .get('/protected')
      .set('Cookie', `token=${accessToken({ tokenVersion: 1 })}`);
    expect(current.status).toBe(200);
  });

  it('fails closed when the user lookup throws', async () => {
    const { app, userDatabase } = seededGuardApp();
    vi.spyOn(userDatabase, 'findOne').mockRejectedValue(new Error('storage down'));

    const response = await request(app).get('/protected').set('Cookie', `token=${accessToken()}`);

    expect(response.status).toBe(401);
    expect(response.body.message).toBe('Invalid token');
  });

  it('honours a custom cookie name', async () => {
    const { app } = seededGuardApp({ cookieName: 'access' });

    await request(app).get('/protected').set('Cookie', `access=${accessToken()}`).expect(200);

    const wrongCookie = await request(app)
      .get('/protected')
      .set('Cookie', `token=${accessToken()}`);

    expect(wrongCookie.status).toBe(401);
    expect(wrongCookie.body.message).toBe('Unauthorized');
  });

  it('supports a custom verifySession checker without a userDatabase', async () => {
    const verifySession = vi.fn(async (payload: { id: string }) => payload.id === USER.id);
    const app = express();
    app.get(
      '/protected',
      createAuthGuard({ jwtSecret: TEST_JWT_SECRET, verifySession }),
      (req, res) => {
        res.json({ user: req.user });
      }
    );

    const allowed = await request(app).get('/protected').set('Cookie', `token=${accessToken()}`);
    expect(allowed.status).toBe(200);
    expect(verifySession).toHaveBeenCalledWith(
      expect.objectContaining({ id: USER.id, tokenVersion: 0 })
    );

    verifySession.mockResolvedValueOnce(false);
    const denied = await request(app).get('/protected').set('Cookie', `token=${accessToken()}`);
    expect(denied.status).toBe(401);

    verifySession.mockRejectedValueOnce(new Error('revocation store down'));
    const errored = await request(app).get('/protected').set('Cookie', `token=${accessToken()}`);
    expect(errored.status).toBe(401);
  });

  it('rejects a missing or short secret at creation time', () => {
    expect(() => createAuthGuard({ jwtSecret: 'short' })).toThrow(
      /jwtSecret must be at least 32 characters/
    );
  });

  it('rejects an empty cookie name', () => {
    expect(() => createAuthGuard({ jwtSecret: TEST_JWT_SECRET, cookieName: '  ' })).toThrow(
      /cookieName/
    );
  });

  it('requires either userDatabase or verifySession', () => {
    expect(() => createAuthGuard({ jwtSecret: TEST_JWT_SECRET })).toThrow(
      /userDatabase.*verifySession/
    );
  });

  it('rejects an adapter that does not satisfy the storage contract', () => {
    expect(() =>
      createAuthGuard({
        jwtSecret: TEST_JWT_SECRET,
        userDatabase: { findOne: async () => null } as never
      })
    ).toThrow(/capabilities/);
  });

  it('audits a missing access token as invalid_token', async () => {
    const deps = makeDeps();
    const app = buildGuardApp(deps.users, { auditDatabase: deps.audit });

    const response = await request(app).get('/protected');

    expect(response.status).toBe(401);
    await vi.waitFor(() => {
      expect(deps.audit.logs).toContainEqual(
        expect.objectContaining({
          action: 'invalid_token',
          status: 'failure',
          metadata: { reason: 'Missing access token', method: 'GET', path: '/protected' }
        })
      );
    });
  });

  it('audits a malformed or refresh-type token as invalid_token', async () => {
    const deps = makeDeps();
    const app = buildGuardApp(deps.users, { auditDatabase: deps.audit });

    const malformed = await request(app).get('/protected').set('Cookie', 'token=not-a-jwt');
    expect(malformed.status).toBe(401);
    const refresh = await request(app)
      .get('/protected')
      .set(
        'Cookie',
        `token=${signTestToken({
          ...USER,
          tokenType: 'refresh',
          exp: Math.floor(Date.now() / 1000) + 60
        })}`
      );
    expect(refresh.status).toBe(401);

    await vi.waitFor(() => {
      const failures = deps.audit.logs.filter((log) => log.action === 'invalid_token');
      expect(failures).toHaveLength(2);
      expect(failures[0].metadata).toMatchObject({
        reason: 'Invalid or expired access token',
        method: 'GET',
        path: '/protected'
      });
      expect(failures[1].metadata).toMatchObject({
        reason: 'Invalid or expired access token'
      });
    });
  });

  it('audits a revoked session as authorization_failure', async () => {
    const deps = makeDeps();
    deps.users.users.push(buildUser({ isVerified: true, tokenVersion: 1 }, USER.id));
    const app = buildGuardApp(deps.users, { auditDatabase: deps.audit });

    const response = await request(app)
      .get('/protected')
      .set('Cookie', `token=${accessToken({ tokenVersion: 0 })}`);

    expect(response.status).toBe(401);
    await vi.waitFor(() => {
      expect(deps.audit.logs).toContainEqual(
        expect.objectContaining({
          action: 'authorization_failure',
          status: 'failure',
          metadata: {
            reason: 'Session is no longer valid',
            method: 'GET',
            path: '/protected'
          }
        })
      );
    });
  });
});
