import type { Express } from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CSRF_COOKIE_NAME } from '../middleware/csrf.middleware.js';
import { buildUser } from './fakes.js';
import { createTestApp, registerVerifiedUser, TEST_USER } from './helpers.js';

afterEach(() => {
  vi.unstubAllGlobals();
});

const jsonResponse = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json' }
  });

const mockGoogleFetch = (profile: Record<string, unknown>) => {
  const fetchMock = vi.fn(async (input: unknown) => {
    const url =
      typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : (input as { url: string }).url;

    if (url === 'https://oauth2.googleapis.com/token') {
      return jsonResponse({ access_token: 'google-access-token' });
    }

    if (url === 'https://www.googleapis.com/oauth2/v3/userinfo') {
      return jsonResponse(profile);
    }

    throw new Error(`unexpected fetch: ${url}`);
  });

  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
};

const startGoogle = async (
  app: Express
): Promise<{ state: string; stateCookie: string; response: request.Response }> => {
  const response = await request(app).get('/api/auth/google');
  expect(response.status).toBe(302);

  const state = new URL(response.headers.location).searchParams.get('state');
  if (!state) throw new Error('Google authorization URL did not include state');

  const stateCookie = cookieValue(findCookie(getSetCookies(response), 'oauth_state'));
  return { state, stateCookie, response };
};

const getSetCookies = (response: request.Response): string[] =>
  (response.headers['set-cookie'] as unknown as string[] | undefined) ?? [];

const findCookie = (cookies: string[], name: string): string => {
  const cookie = cookies.find((value) => value.startsWith(`${name}=`));
  if (!cookie) throw new Error(`missing ${name} cookie`);
  return cookie;
};

const cookieValue = (cookie: string): string =>
  decodeURIComponent(cookie.slice(cookie.indexOf('=') + 1).split(';')[0]);

const GOOGLE_OAUTH = {
  google: {
    clientId: 'google-client-id',
    clientSecret: 'google-client-secret'
  }
};

describe('router mounts', () => {
  it('returns the standard envelope and sets a CSRF cookie', async () => {
    const { app } = createTestApp();

    const response = await request(app).get('/api/auth/csrf-token');

    expect(response.status).toBe(200);
    expect(response.body.success).toBe(true);
    expect(typeof response.body.data.csrfToken).toBe('string');

    const csrfCookie = findCookie(getSetCookies(response), CSRF_COOKIE_NAME);
    expect(csrfCookie).not.toContain('HttpOnly');
    expect(csrfCookie).toContain('SameSite=Strict');
    expect(csrfCookie).toContain('Path=/');
    expect(csrfCookie).not.toContain('Secure');
  });

  it('returns 404 for an unmounted path', async () => {
    const { app } = createTestApp();

    const response = await request(app).get('/api/does-not-exist');

    expect(response.status).toBe(404);
  });

  it('returns the Zod issue shape for an invalid registration body', async () => {
    const { app } = createTestApp();

    const response = await request(app)
      .post('/api/auth')
      .send({ username: 'a', email: 'not-an-email' });

    expect(response.status).toBe(400);
    expect(Array.isArray(response.body.errors)).toBe(true);
    expect(response.body.errors.length).toBeGreaterThan(0);
    expect(response.body).not.toHaveProperty('success');
  });

  it('returns the auth limiter as plain text after its budget', async () => {
    const { app } = createTestApp({
      rateLimits: {
        auth: {
          windowMs: 60_000,
          max: 2,
          message: 'Too many authentication attempts, please try again later.'
        }
      }
    });

    await request(app).get('/api/auth/csrf-token').expect(200);
    await request(app).get('/api/auth/csrf-token').expect(200);

    const limited = await request(app).get('/api/auth/csrf-token');

    expect(limited.status).toBe(429);
    expect(limited.text).toBe('Too many authentication attempts, please try again later.');
    expect(limited.body).toEqual({});
  });
});

describe('OAuth routes', () => {
  it('redirects to Google and sets a matching oauth_state cookie', async () => {
    const { app } = createTestApp({ oauth: GOOGLE_OAUTH });

    const response = await request(app).get('/api/auth/google');

    expect(response.status).toBe(302);

    const location = new URL(response.headers.location);
    expect(location.origin).toBe('https://accounts.google.com');
    expect(location.searchParams.get('client_id')).toBe('google-client-id');
    expect(location.searchParams.get('redirect_uri')).toBe(
      'http://localhost:5000/api/auth/google/callback'
    );
    expect(location.searchParams.get('scope')).toBe('openid email profile');

    const stateCookie = findCookie(getSetCookies(response), 'oauth_state');
    expect(cookieValue(stateCookie)).toBe(location.searchParams.get('state'));
    expect(stateCookie).toContain('HttpOnly');
    expect(stateCookie).toContain('SameSite=Lax');
    expect(stateCookie).toContain('Path=/api/auth');
    expect(stateCookie).toContain('Max-Age=600');
    expect(stateCookie).not.toContain('Secure');
  });

  it('marks the oauth_state cookie Secure when cookies.secure is enabled', async () => {
    const { app } = createTestApp({
      oauth: GOOGLE_OAUTH,
      cookies: { secure: true }
    });

    const response = await request(app).get('/api/auth/google');

    expect(response.status).toBe(302);
    expect(findCookie(getSetCookies(response), 'oauth_state')).toContain('Secure');
  });

  it('clears the oauth_state cookie without Secure outside production', async () => {
    const { app } = createTestApp();

    const response = await request(app)
      .get('/api/auth/google/callback')
      .query({ state: 'matching-state' })
      .set('Cookie', 'oauth_state=matching-state');

    expect(response.status).toBe(302);
    expect(response.headers.location).toBe('http://localhost:3000/login?error=google_auth_failed');

    const cleared = findCookie(getSetCookies(response), 'oauth_state');
    expect(cookieValue(cleared)).toBe('');
    expect(cleared).toContain('Path=/api/auth');
    expect(cleared).not.toContain('Secure');
  });

  it('clears the oauth_state cookie with Secure when configured', async () => {
    const { app } = createTestApp({ cookies: { secure: true } });

    const response = await request(app)
      .get('/api/auth/google/callback')
      .query({ state: 'matching-state' })
      .set('Cookie', 'oauth_state=matching-state');

    expect(response.status).toBe(302);
    expect(findCookie(getSetCookies(response), 'oauth_state')).toContain('Secure');
  });

  it('redirects to the client when the provider is not configured', async () => {
    const { app } = createTestApp();

    const response = await request(app).get('/api/auth/google');

    expect(response.status).toBe(302);
    expect(response.headers.location).toBe('http://localhost:3000/login?error=google_auth_failed');
    const cookies = getSetCookies(response);
    expect(cookies.some((cookie) => cookie.startsWith('oauth_state='))).toBe(false);
  });

  it('rejects a callback whose state does not match the cookie', async () => {
    const { app } = createTestApp({ oauth: GOOGLE_OAUTH });

    const response = await request(app)
      .get('/api/auth/google/callback')
      .query({ code: 'authorization-code', state: 'attacker-state' })
      .set('Cookie', 'oauth_state=expected-state');

    expect(response.status).toBe(302);
    expect(response.headers.location).toBe(
      'http://localhost:3000/login?error=oauth_state_mismatch'
    );
  });

  it('rejects a callback without a state cookie', async () => {
    const { app } = createTestApp({ oauth: GOOGLE_OAUTH });

    const response = await request(app)
      .get('/api/auth/google/callback')
      .query({ code: 'authorization-code', state: 'any-state' });

    expect(response.status).toBe(302);
    expect(response.headers.location).toBe(
      'http://localhost:3000/login?error=oauth_state_mismatch'
    );
  });
});

describe('profile mount', () => {
  it('requires an access token before reaching a profile handler', async () => {
    const { app } = createTestApp();

    const response = await request(app).get('/api/profile/me/audit-logs');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      success: false,
      message: 'Unauthorized',
      error: 'Unauthorized'
    });
  });

  it('serves the authenticated profile for a registered user', async () => {
    const { app, fakes } = createTestApp();
    const agent = request.agent(app);

    await agent.post('/api/auth').send(TEST_USER).expect(201);
    const verification = fakes.email.verifications.at(-1);
    if (!verification) throw new Error('registration did not send an email');

    await agent.get(`/api/auth/verify-email/${verification.rawToken}`).expect(302);
    await agent
      .post('/api/auth/login')
      .send({ email: TEST_USER.email, password: TEST_USER.password })
      .expect(200);

    const profile = await agent.get('/api/profile/me');

    expect(profile.status).toBe(200);
    expect(profile.body.data).toMatchObject({
      username: TEST_USER.username,
      email: TEST_USER.email
    });
    expect(profile.body.data).not.toHaveProperty('password');
  });
});

describe('OAuth account linking and provider verification', () => {
  const GITHUB_OAUTH = {
    github: {
      clientId: 'github-client-id',
      clientSecret: 'github-client-secret'
    }
  };

  it('requires authentication before starting an explicit provider link', async () => {
    const { app } = createTestApp({
      oauth: GOOGLE_OAUTH,
      logger: { error: vi.fn() }
    });

    const response = await request(app).get('/api/auth/google/link');

    expect(response.status).toBe(401);
    expect(response.body).toEqual({
      success: false,
      message: 'Unauthorized',
      error: 'Unauthorized'
    });
  });

  it('links a provider explicitly to the authenticated account and invalidates old sessions', async () => {
    const logger = { error: vi.fn() };
    const { app, fakes } = createTestApp({ oauth: GOOGLE_OAUTH, logger });
    const agent = await registerVerifiedUser(app, fakes);

    const login = await agent
      .post('/api/auth/login')
      .send({ email: TEST_USER.email, password: TEST_USER.password })
      .expect(200);
    const oldAccessToken = cookieValue(findCookie(getSetCookies(login), 'token'));
    expect(fakes.tokens.tokens).toHaveLength(1);

    const start = await agent.get('/api/auth/google/link').expect(302);
    const location = new URL(start.headers.location);
    expect(location.origin).toBe('https://accounts.google.com');
    const state = location.searchParams.get('state');
    if (!state) throw new Error('Google authorization URL did not include state');
    expect(state).toMatch(/^link\./);
    expect(cookieValue(findCookie(getSetCookies(start), 'oauth_state'))).toBe(state);

    mockGoogleFetch({
      sub: 'google-999',
      email: TEST_USER.email,
      email_verified: true,
      name: 'John Doe',
      picture: 'https://avatar'
    });

    const callback = await agent
      .get('/api/auth/google/callback')
      .query({ code: 'authorization-code', state });

    expect(callback.status).toBe(302);
    expect(callback.headers.location).toBe('http://localhost:3000/login?linked=google');

    const callbackCookies = getSetCookies(callback);
    expect(cookieValue(findCookie(callbackCookies, 'token'))).toBe('');
    expect(cookieValue(findCookie(callbackCookies, 'refreshToken'))).toBe('');

    expect(fakes.users.users[0]).toMatchObject({
      provider: 'local',
      googleId: 'google-999',
      tokenVersion: 1,
      isVerified: true
    });
    expect(fakes.tokens.tokens).toHaveLength(0);
    expect(fakes.email.oauthLinked).toEqual([{ to: TEST_USER.email, provider: 'google' }]);

    const oldSession = await request(app)
      .get('/api/profile/me')
      .set('Cookie', `token=${oldAccessToken}`);
    expect(oldSession.status).toBe(401);
    expect(oldSession.body.message).toBe('Invalid token');
  });

  it('rejects a tampered link state and one issued for a different provider', async () => {
    const logger = { error: vi.fn() };
    const { app, fakes } = createTestApp({
      oauth: { ...GOOGLE_OAUTH, ...GITHUB_OAUTH },
      logger
    });
    const agent = await registerVerifiedUser(app, fakes);
    await agent
      .post('/api/auth/login')
      .send({ email: TEST_USER.email, password: TEST_USER.password })
      .expect(200);

    const start = await agent.get('/api/auth/google/link').expect(302);
    const state = new URL(start.headers.location).searchParams.get('state');
    if (!state) throw new Error('Google authorization URL did not include state');

    const tampered = state.slice(0, -1) + (state.endsWith('a') ? 'b' : 'a');
    const tamperedCallback = await request(app)
      .get('/api/auth/google/callback')
      .query({ code: 'authorization-code', state: tampered })
      .set('Cookie', `oauth_state=${tampered}`);

    expect(tamperedCallback.status).toBe(302);
    expect(tamperedCallback.headers.location).toBe(
      'http://localhost:3000/login?error=oauth_state_mismatch'
    );

    const wrongProvider = await request(app)
      .get('/api/auth/github/callback')
      .query({ code: 'authorization-code', state })
      .set('Cookie', `oauth_state=${state}`);

    expect(wrongProvider.status).toBe(302);
    expect(wrongProvider.headers.location).toBe(
      'http://localhost:3000/login?error=oauth_state_mismatch'
    );
  });

  it('redirects to the client with oauth_account_exists instead of auto-linking a local account', async () => {
    const logger = { error: vi.fn() };
    const { app, fakes } = createTestApp({ oauth: GOOGLE_OAUTH, logger });
    fakes.users.users.push(
      buildUser(
        {
          username: 'localuser',
          email: 'local@example.com',
          password: 'hashed-password',
          isVerified: true
        },
        'existing-user'
      )
    );

    const { state, stateCookie } = await startGoogle(app);
    mockGoogleFetch({
      sub: 'google-123',
      email: 'local@example.com',
      email_verified: true,
      name: 'Local User'
    });

    const callback = await request(app)
      .get('/api/auth/google/callback')
      .query({ code: 'authorization-code', state })
      .set('Cookie', `oauth_state=${stateCookie}`);

    expect(callback.status).toBe(302);
    expect(callback.headers.location).toBe(
      'http://localhost:3000/login?error=oauth_account_exists'
    );

    expect(fakes.users.users).toHaveLength(1);
    expect(fakes.users.users[0]).toMatchObject({
      provider: 'local',
      email: 'local@example.com',
      tokenVersion: 0
    });
    expect(fakes.users.users[0].googleId).toBeUndefined();
    expect(fakes.tokens.tokens).toHaveLength(0);
    expect(logger.error).toHaveBeenCalled();
  });

  it('refuses to create an OAuth account when the provider has not verified the email', async () => {
    const logger = { error: vi.fn() };
    const { app, fakes } = createTestApp({ oauth: GOOGLE_OAUTH, logger });

    const { state, stateCookie } = await startGoogle(app);
    mockGoogleFetch({
      sub: 'google-321',
      email: 'unverified@example.com',
      email_verified: false,
      name: 'Unverified User'
    });

    const callback = await request(app)
      .get('/api/auth/google/callback')
      .query({ code: 'authorization-code', state })
      .set('Cookie', `oauth_state=${stateCookie}`);

    expect(callback.status).toBe(302);
    expect(callback.headers.location).toBe('http://localhost:3000/login?error=oauth_failed');
    expect(fakes.users.users).toHaveLength(0);
    expect(fakes.tokens.tokens).toHaveLength(0);
    expect(logger.error).toHaveBeenCalled();
  });

  it('creates a verified OAuth account from a provider-verified real email', async () => {
    const logger = { error: vi.fn() };
    const { app, fakes } = createTestApp({ oauth: GOOGLE_OAUTH, logger });

    const { state, stateCookie } = await startGoogle(app);
    mockGoogleFetch({
      sub: 'google-777',
      email: 'new@example.com',
      email_verified: true,
      name: 'New User',
      picture: 'https://avatar'
    });

    const callback = await request(app)
      .get('/api/auth/google/callback')
      .query({ code: 'authorization-code', state })
      .set('Cookie', `oauth_state=${stateCookie}`);

    expect(callback.status).toBe(302);
    expect(callback.headers.location).toBe('http://localhost:3000/auth/callback');

    const cookies = getSetCookies(callback);
    const accessCookie = findCookie(cookies, 'token');
    const refreshCookie = findCookie(cookies, 'refreshToken');
    expect(accessCookie).toContain('SameSite=Lax');
    expect(refreshCookie).toContain('SameSite=Lax');

    expect(fakes.users.users).toHaveLength(1);
    expect(fakes.users.users[0]).toMatchObject({
      email: 'new@example.com',
      provider: 'google',
      googleId: 'google-777',
      isVerified: true,
      tokenVersion: 0
    });
    expect(fakes.tokens.tokens).toHaveLength(1);
  });
});
