import { generateAccessToken } from '@cred-kit/core';
import crypto from 'node:crypto';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { buildUser, TEST_JWT_SECRET } from './fakes.js';
import { createTestApp, registerVerifiedUser, TEST_USER } from './helpers.js';
import type { Express } from 'express';
import type { TestDeps } from './fakes.js';

const FORGOT_PASSWORD_MESSAGE = 'If an account exists, a password reset link has been sent';
const RESEND_VERIFICATION_MESSAGE =
  'If an account exists and is unverified, a verification email has been sent';

const getSetCookies = (response: request.Response): string[] =>
  (response.headers['set-cookie'] as unknown as string[] | undefined) ?? [];

const findCookie = (cookies: string[], name: string): string => {
  const cookie = cookies.find((value) => value.startsWith(`${name}=`));
  if (!cookie) throw new Error(`missing ${name} cookie`);
  return cookie;
};

const cookieValue = (cookie: string): string =>
  decodeURIComponent(cookie.slice(cookie.indexOf('=') + 1).split(';')[0]);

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

const registerAndVerify = async (app: Express, fakes: TestDeps): Promise<void> => {
  await request(app).post('/api/auth').send(TEST_USER).expect(201);
  const verification = fakes.email.verifications.at(-1);
  if (!verification) throw new Error('registration did not send an email');

  await request(app).get(`/api/auth/verify-email/${verification.rawToken}`).expect(302);
};

const login = async (
  app: Express,
  email: string = TEST_USER.email,
  password: string = TEST_USER.password
): Promise<{ response: request.Response; accessToken: string; refreshToken: string }> => {
  const response = await request(app).post('/api/auth/login').send({ email, password }).expect(200);
  const cookies = getSetCookies(response);

  return {
    response,
    accessToken: cookieValue(findCookie(cookies, 'token')),
    refreshToken: cookieValue(findCookie(cookies, 'refreshToken'))
  };
};

const getCsrf = async (app: Express): Promise<{ token: string; cookie: string }> => {
  const response = await request(app).get('/api/auth/csrf-token').expect(200);
  const token = response.body.data.csrfToken as string;
  const cookie = getSetCookies(response)
    .map((value) => value.split(';')[0])
    .join('; ');

  return { token, cookie };
};

describe('auth routes', () => {
  it('registers a user, sends a verification email, and verifies the token', async () => {
    const { app, fakes } = createTestApp();

    const register = await request(app).post('/api/auth').send(TEST_USER);

    expect(register.status).toBe(201);
    expect(register.body).toEqual({
      success: true,
      message: 'If the details are valid, a verification email has been sent.',
      data: {},
      requestId: expect.any(String)
    });
    expect(fakes.users.users).toHaveLength(1);
    expect(fakes.users.users[0].isVerified).toBe(false);
    expect(fakes.users.users[0].verificationSentAt).toBeInstanceOf(Date);
    expect(fakes.users.users[0].unverifiedExpiresAt).toBeInstanceOf(Date);

    const verification = fakes.email.verifications[0];
    expect(verification.to).toBe(TEST_USER.email);

    const verify = await request(app).get(`/api/auth/verify-email/${verification.rawToken}`);

    expect(verify.status).toBe(302);
    expect(verify.headers.location).toBe('http://localhost:3000/login?verified=true');
    expect(fakes.users.users[0].isVerified).toBe(true);
  });

  it('sends password-reset links with a fragment token and resets via POST without CSRF', async () => {
    const { app, fakes } = createTestApp();
    await registerAndVerify(app, fakes);
    const oldSession = await login(app);

    const forgot = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: TEST_USER.email });

    expect(forgot.status).toBe(200);
    expect(forgot.body).toEqual({
      success: true,
      message: FORGOT_PASSWORD_MESSAGE,
      data: null,
      requestId: expect.any(String)
    });
    expect(fakes.email.passwordResets).toHaveLength(1);

    const resetEmail = fakes.email.passwordResets[0];
    expect(resetEmail.to).toBe(TEST_USER.email);
    expect(resetEmail.resetUrl.startsWith('http://localhost:3000/reset-password#token=')).toBe(
      true
    );

    const resetUrl = new URL(resetEmail.resetUrl);
    expect(resetUrl.search).toBe('');
    expect(resetUrl.searchParams.get('token')).toBeNull();
    expect(resetUrl.hash).toBe(`#token=${resetEmail.rawToken}`);

    // The legacy path route no longer exists, so tokens are never echoed in a
    // redirect Location header or request URL.
    const legacy = await request(app).get(
      `/api/auth/reset-password/${encodeURIComponent(resetEmail.rawToken)}`
    );
    expect(legacy.status).toBe(404);

    const reset = await request(app)
      .post('/api/auth/reset-password')
      .send({ token: resetEmail.rawToken, password: 'NewSecurePass1' });

    expect(reset.status).toBe(200);
    expect(reset.body.message).toBe('Password reset successfully');
    expect(reset.headers['cache-control']).toBe('no-store');

    const oldAccess = await request(app)
      .get('/api/profile/me')
      .set('Cookie', `token=${oldSession.accessToken}`);
    expect(oldAccess.status).toBe(401);
    expect(oldAccess.body.message).toBe('Invalid token');

    const oldLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: TEST_USER.email, password: TEST_USER.password });
    expect(oldLogin.status).toBe(401);

    await login(app, TEST_USER.email, 'NewSecurePass1');

    const replay = await request(app)
      .post('/api/auth/reset-password')
      .send({ token: resetEmail.rawToken, password: 'AnotherPass1' });
    expect(replay.status).toBe(400);
    expect(replay.headers['cache-control']).toBe('no-store');
  }, 20_000);

  it('returns the same generic forgot-password response for unknown accounts and email failures', async () => {
    const { app, fakes } = createTestApp();
    await registerAndVerify(app, fakes);

    fakes.email.passwordResetFails = true;

    const failed = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: TEST_USER.email });
    expect(failed.status).toBe(200);
    expect(failed.body.message).toBe(FORGOT_PASSWORD_MESSAGE);
    expect(fakes.users.users[0].resetPasswordToken).toBeNull();

    const unknown = await request(app)
      .post('/api/auth/forgot-password')
      .send({ email: 'missing@example.com' });
    expect(unknown.status).toBe(200);
    expect(unknown.body.message).toBe(failed.body.message);
    expect(fakes.email.passwordResets).toHaveLength(0);
  });

  it('resends verification emails with a generic response and verifies the new token', async () => {
    const { app, fakes } = createTestApp();
    await request(app).post('/api/auth').send(TEST_USER).expect(201);
    expect(fakes.email.verifications).toHaveLength(1);

    // Simulate the registration cooldown having elapsed.
    fakes.users.users[0].verificationSentAt = new Date(Date.now() - 120_000);

    const resend = await request(app)
      .post('/api/auth/resend-verification')
      .send({ email: TEST_USER.email });

    expect(resend.status).toBe(200);
    expect(resend.body).toEqual({
      success: true,
      message: RESEND_VERIFICATION_MESSAGE,
      data: null,
      requestId: expect.any(String)
    });
    expect(fakes.email.verifications).toHaveLength(2);

    const unknown = await request(app)
      .post('/api/auth/resend-verification')
      .send({ email: 'nobody@example.com' });
    expect(unknown.status).toBe(200);
    expect(unknown.body.message).toBe(RESEND_VERIFICATION_MESSAGE);
    expect(fakes.email.verifications).toHaveLength(2);

    const latest = fakes.email.verifications[1];
    const verify = await request(app).get(`/api/auth/verify-email/${latest.rawToken}`);
    expect(verify.status).toBe(302);
    expect(verify.headers.location).toBe('http://localhost:3000/login?verified=true');
    expect(fakes.users.users[0].isVerified).toBe(true);

    const afterVerified = await request(app)
      .post('/api/auth/resend-verification')
      .send({ email: TEST_USER.email });
    expect(afterVerified.status).toBe(200);
    expect(afterVerified.body.message).toBe(RESEND_VERIFICATION_MESSAGE);
    expect(fakes.email.verifications).toHaveLength(2);
  });

  it('redirects to verified=false for an invalid verification token', async () => {
    const { app } = createTestApp();

    const verify = await request(app).get('/api/auth/verify-email/not-a-real-token');

    expect(verify.status).toBe(302);
    expect(verify.headers.location).toBe('http://localhost:3000/login?verified=false');
    expect(verify.headers['cache-control']).toBe('no-store');
    expect(verify.headers['referrer-policy']).toBe('no-referrer');
  });

  it('sets no-store/no-referrer and treats verification replay as success', async () => {
    const { app, fakes } = createTestApp();
    await request(app).post('/api/auth').send(TEST_USER).expect(201);
    const verification = fakes.email.verifications.at(-1);
    if (!verification) throw new Error('registration did not send an email');

    const first = await request(app).get(`/api/auth/verify-email/${verification.rawToken}`);
    expect(first.status).toBe(302);
    expect(first.headers.location).toBe('http://localhost:3000/login?verified=true');
    expect(first.headers['cache-control']).toBe('no-store');
    expect(first.headers['referrer-policy']).toBe('no-referrer');

    const replay = await request(app).get(`/api/auth/verify-email/${verification.rawToken}`);
    expect(replay.status).toBe(302);
    expect(replay.headers.location).toBe('http://localhost:3000/login?verified=true');
    expect(replay.headers['cache-control']).toBe('no-store');
    expect(replay.headers['referrer-policy']).toBe('no-referrer');
  });

  it('logs in with email, sets auth cookies, and omits the password', async () => {
    const { app, fakes } = createTestApp();
    const agent = await registerVerifiedUser(app, fakes);

    const loginResponse = await agent
      .post('/api/auth/login')
      .send({ email: TEST_USER.email, password: TEST_USER.password });

    expect(loginResponse.status).toBe(200);
    expect(loginResponse.body.success).toBe(true);
    expect(loginResponse.body.message).toBe('Logged in successfully');
    expect(loginResponse.body.data.user).toMatchObject({
      email: TEST_USER.email,
      username: TEST_USER.username
    });
    expect(loginResponse.body.data.user).not.toHaveProperty('password');

    const cookies = getSetCookies(loginResponse);
    const accessCookie = findCookie(cookies, 'token');
    const refreshCookie = findCookie(cookies, 'refreshToken');

    expect(accessCookie).toContain('HttpOnly');
    expect(accessCookie).toContain('SameSite=Strict');
    expect(accessCookie).toContain('Path=/api');
    expect(accessCookie).not.toContain('Secure');

    expect(refreshCookie).toContain('HttpOnly');
    expect(refreshCookie).toContain('SameSite=Strict');
    expect(refreshCookie).toContain('Path=/api/auth');
    expect(refreshCookie).not.toContain('Secure');
  });

  it('returns a generic 401 for invalid credentials', async () => {
    const { app, fakes } = createTestApp();
    await registerVerifiedUser(app, fakes);

    const loginResponse = await request(app)
      .post('/api/auth/login')
      .send({ email: TEST_USER.email, password: 'WrongPass1' });

    expect(loginResponse.status).toBe(401);
    expect(loginResponse.body).toMatchObject({
      success: false,
      message: 'Invalid Credentials',
      error: 'Invalid Credentials'
    });
  });

  it('returns the Zod issue shape for an invalid login body', async () => {
    const { app } = createTestApp();

    const loginResponse = await request(app)
      .post('/api/auth/login')
      .send({ email: 'not-an-email' });

    expect(loginResponse.status).toBe(400);
    expect(loginResponse.body).not.toHaveProperty('success');
    expect(Array.isArray(loginResponse.body.errors)).toBe(true);
    expect(loginResponse.body.errors.length).toBeGreaterThan(0);
  });

  it('returns 401 for a protected route without an access cookie', async () => {
    const { app } = createTestApp();

    const profile = await request(app).get('/api/profile/me');

    expect(profile.status).toBe(401);
    expect(profile.body).toEqual({
      success: false,
      message: 'Unauthorized',
      error: 'Unauthorized',
      requestId: expect.any(String)
    });
  });

  it('protects state-changing routes with the CSRF header', async () => {
    const { app, fakes } = createTestApp();
    const agent = await registerVerifiedUser(app, fakes);

    await agent
      .post('/api/auth/login')
      .send({ email: TEST_USER.email, password: TEST_USER.password })
      .expect(200);

    const csrf = await agent.get('/api/auth/csrf-token').expect(200);
    expect(typeof csrf.body.data.csrfToken).toBe('string');

    const missingHeader = await agent.put('/api/profile/me').send({ bio: 'Updated bio' });

    expect(missingHeader.status).toBe(403);
    expect(missingHeader.body.message).toBe('Invalid CSRF token');

    const updated = await agent
      .put('/api/profile/me')
      .set('x-csrf-token', csrf.body.data.csrfToken)
      .send({ bio: 'Updated bio' });

    expect(updated.status).toBe(200);
    expect(updated.body.data.bio).toBe('Updated bio');
  });

  it('refreshes the session and rotates the refresh cookie', async () => {
    const { app, fakes } = createTestApp();
    const agent = await registerVerifiedUser(app, fakes);

    const loginResponse = await agent
      .post('/api/auth/login')
      .send({ email: TEST_USER.email, password: TEST_USER.password })
      .expect(200);

    const csrf = await agent.get('/api/auth/csrf-token').expect(200);
    const beforeRefresh = findCookie(getSetCookies(loginResponse), 'refreshToken');

    const refresh = await agent
      .post('/api/auth/refresh')
      .set('x-csrf-token', csrf.body.data.csrfToken);

    expect(refresh.status).toBe(200);
    expect(refresh.body.message).toBe('Token refreshed successfully');

    const afterRefresh = findCookie(getSetCookies(refresh), 'refreshToken');
    expect(afterRefresh).not.toBe(beforeRefresh);

    await agent.get('/api/profile/me').expect(200);
  });

  it('logs out with only a refresh cookie and revokes that token family', async () => {
    const { app, fakes } = createTestApp();
    await registerAndVerify(app, fakes);

    const deviceA = await login(app);
    const deviceB = await login(app);
    expect(deviceB.refreshToken).not.toBe(deviceA.refreshToken);
    const deviceBTokenId = fakes.tokens.tokens[1].id;
    expect(fakes.tokens.tokens).toHaveLength(2);

    const csrf = await getCsrf(app);
    const refreshed = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', `${csrf.cookie}; refreshToken=${deviceA.refreshToken}`)
      .set('x-csrf-token', csrf.token);

    expect(refreshed.status).toBe(200);
    expect(fakes.tokens.tokens).toHaveLength(3);
    const rotatedRefreshToken = cookieValue(findCookie(getSetCookies(refreshed), 'refreshToken'));

    // No access-token cookie is sent: logout still revokes the whole family
    // presented by the refresh cookie (including the consumed predecessor).
    const loggedOut = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', `${csrf.cookie}; refreshToken=${rotatedRefreshToken}`)
      .set('x-csrf-token', csrf.token);

    expect(loggedOut.status).toBe(200);
    expect(loggedOut.body.message).toBe('Logged out successfully');
    expect(fakes.tokens.tokens.map((token) => token.id)).toEqual([deviceBTokenId]);

    const cleared = getSetCookies(loggedOut);
    expect(cookieValue(findCookie(cleared, 'token'))).toBe('');
    expect(cookieValue(findCookie(cleared, 'refreshToken'))).toBe('');
  });

  it('allows logout when the access cookie is expired and requires CSRF', async () => {
    const { app, fakes } = createTestApp();
    await registerAndVerify(app, fakes);
    const session = await login(app);
    const user = fakes.users.users[0];
    const csrf = await getCsrf(app);
    const expiredAccess = signTestToken({
      id: user.id,
      email: user.email,
      username: user.username,
      tokenVersion: user.tokenVersion,
      tokenType: 'access',
      exp: Math.floor(Date.now() / 1000) - 60
    });
    const cookie = `${csrf.cookie}; token=${expiredAccess}; refreshToken=${session.refreshToken}`;

    const blocked = await request(app).post('/api/auth/logout').set('Cookie', cookie);
    expect(blocked.status).toBe(403);
    expect(fakes.tokens.tokens).toHaveLength(1);

    const loggedOut = await request(app)
      .post('/api/auth/logout')
      .set('Cookie', cookie)
      .set('x-csrf-token', csrf.token);

    expect(loggedOut.status).toBe(200);
    expect(fakes.tokens.tokens).toHaveLength(0);
  });

  it('invalidates existing access tokens and refresh tokens on password change', async () => {
    const { app, fakes } = createTestApp();
    await registerAndVerify(app, fakes);
    const session = await login(app);
    const csrf = await getCsrf(app);

    const changed = await request(app)
      .post('/api/profile/me/change-password')
      .set(
        'Cookie',
        `${csrf.cookie}; token=${session.accessToken}; refreshToken=${session.refreshToken}`
      )
      .set('x-csrf-token', csrf.token)
      .send({ currentPassword: TEST_USER.password, newPassword: 'ChangedPass1' });

    expect(changed.status).toBe(200);
    expect(changed.body.message).toBe('Password updated successfully');
    expect(fakes.users.users[0].tokenVersion).toBe(1);
    expect(fakes.tokens.tokens).toHaveLength(0);

    const oldAccess = await request(app)
      .get('/api/profile/me')
      .set('Cookie', `token=${session.accessToken}`);
    expect(oldAccess.status).toBe(401);
    expect(oldAccess.body.message).toBe('Invalid token');

    const oldRefresh = await request(app)
      .post('/api/auth/refresh')
      .set('Cookie', `${csrf.cookie}; refreshToken=${session.refreshToken}`)
      .set('x-csrf-token', csrf.token);
    expect(oldRefresh.status).toBe(401);

    const oldLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: TEST_USER.email, password: TEST_USER.password });
    expect(oldLogin.status).toBe(401);

    await login(app, TEST_USER.email, 'ChangedPass1');
  });

  it('requires the current password before deleting an account', async () => {
    const { app, fakes } = createTestApp();
    await registerAndVerify(app, fakes);
    const session = await login(app);
    const csrf = await getCsrf(app);

    const blocked = await request(app)
      .delete('/api/profile/me')
      .set(
        'Cookie',
        `${csrf.cookie}; token=${session.accessToken}; refreshToken=${session.refreshToken}`
      )
      .set('x-csrf-token', csrf.token);

    expect(blocked.status).toBe(400);
    expect(blocked.body.message).toBe('Current password is incorrect');
    expect(fakes.users.users).toHaveLength(1);
    expect(fakes.tokens.tokens).toHaveLength(1);
  });

  it('invalidates existing access tokens and clears cookies on account deletion', async () => {
    const { app, fakes } = createTestApp();
    await registerAndVerify(app, fakes);
    const session = await login(app);
    const csrf = await getCsrf(app);

    const deleted = await request(app)
      .delete('/api/profile/me')
      .set(
        'Cookie',
        `${csrf.cookie}; token=${session.accessToken}; refreshToken=${session.refreshToken}`
      )
      .set('x-csrf-token', csrf.token)
      .send({ password: TEST_USER.password });

    expect(deleted.status).toBe(200);
    expect(deleted.body.message).toBe('Account deleted successfully');
    expect(fakes.users.users).toHaveLength(0);
    expect(fakes.tokens.tokens).toHaveLength(0);

    const cleared = getSetCookies(deleted);
    expect(cookieValue(findCookie(cleared, 'token'))).toBe('');
    expect(cookieValue(findCookie(cleared, 'refreshToken'))).toBe('');

    const oldAccess = await request(app)
      .get('/api/profile/me')
      .set('Cookie', `token=${session.accessToken}`);
    expect(oldAccess.status).toBe(401);
    expect(oldAccess.body.message).toBe('Invalid token');

    const relogin = await request(app)
      .post('/api/auth/login')
      .send({ email: TEST_USER.email, password: TEST_USER.password });
    expect(relogin.status).toBe(401);
    expect(relogin.body.message).toBe('Invalid Credentials');
  });

  it('logs out, clears cookies, and rejects the old access cookie', async () => {
    const { app, fakes } = createTestApp();
    const agent = await registerVerifiedUser(app, fakes);

    await agent
      .post('/api/auth/login')
      .send({ email: TEST_USER.email, password: TEST_USER.password })
      .expect(200);

    const csrf = await agent.get('/api/auth/csrf-token').expect(200);

    const logout = await agent
      .post('/api/auth/logout')
      .set('x-csrf-token', csrf.body.data.csrfToken);

    expect(logout.status).toBe(200);
    expect(logout.body.message).toBe('Logged out successfully');

    await agent.get('/api/profile/me').expect(401);
  });

  it('returns 413 for a body over the configured JSON limit', async () => {
    const { app } = createTestApp({ jsonBodyLimit: '1kb' });

    const loginResponse = await request(app)
      .post('/api/auth/login')
      .send({ email: 'a'.repeat(2048), password: 'SecurePass1' });

    expect(loginResponse.status).toBe(413);
    expect(loginResponse.body.message).toBe('Request body too large');
  });

  it('returns 401 for a token whose user no longer exists', async () => {
    const { app } = createTestApp();
    const token = generateAccessToken(
      {
        id: 'missing-user',
        email: 'missing@example.com',
        username: 'missing',
        tokenVersion: 0
      },
      TEST_JWT_SECRET
    );

    const profile = await request(app).get('/api/profile/me').set('Cookie', `token=${token}`);

    expect(profile.status).toBe(401);
    expect(profile.body.message).toBe('Invalid token');
  });

  it('maps an AuthError to its status and message', async () => {
    const { app, fakes } = createTestApp();
    const user = buildUser(
      {
        email: 'known@example.com',
        username: 'known',
        isVerified: true
      },
      '1'
    );
    fakes.users.users.push(user);

    const token = generateAccessToken(
      {
        id: user.id,
        email: user.email,
        username: user.username,
        tokenVersion: user.tokenVersion
      },
      TEST_JWT_SECRET
    );
    // The guard lookup succeeds; the profile service then fails to find the
    // user and its AuthError is mapped to the response status.
    vi.spyOn(fakes.users, 'findOne').mockResolvedValueOnce(user).mockResolvedValueOnce(null);

    const profile = await request(app).get('/api/profile/me').set('Cookie', `token=${token}`);

    expect(profile.status).toBe(404);
    expect(profile.body).toMatchObject({
      success: false,
      error: 'User not found'
    });
  });

  it('reduces unknown errors to a generic 500 and logs them', async () => {
    const logger = { error: vi.fn() };
    const { app, fakes } = createTestApp({ logger });
    const user = buildUser(
      {
        email: 'known@example.com',
        username: 'known',
        isVerified: true
      },
      '1'
    );
    fakes.users.users.push(user);

    const token = generateAccessToken(
      {
        id: user.id,
        email: user.email,
        username: user.username,
        tokenVersion: user.tokenVersion
      },
      TEST_JWT_SECRET
    );
    vi.spyOn(fakes.users, 'findOne')
      .mockResolvedValueOnce(user)
      .mockRejectedValueOnce(new Error('storage down'));

    const profile = await request(app).get('/api/profile/me').set('Cookie', `token=${token}`);

    expect(profile.status).toBe(500);
    expect(profile.body).toEqual({
      success: false,
      message: 'Internal server error',
      error: 'Internal server error',
      requestId: expect.any(String)
    });
    expect(logger.error).toHaveBeenCalled();
  });
});
