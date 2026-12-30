import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { CSRF_BINDING_COOKIE_NAME, CSRF_COOKIE_NAME } from '../middleware/csrf.middleware.js';
import { createTestApp, registerVerifiedUser, TEST_USER } from './helpers.js';

const getSetCookies = (response: request.Response): string[] =>
  (response.headers['set-cookie'] as unknown as string[] | undefined) ?? [];

const findCookie = (cookies: string[], name: string): string => {
  const cookie = cookies.find((value) => value.startsWith(`${name}=`));
  if (!cookie) throw new Error(`missing ${name} cookie`);
  return cookie;
};

const cookieValue = (cookie: string): string =>
  decodeURIComponent(cookie.slice(cookie.indexOf('=') + 1).split(';')[0]);

const csrfPair = (response: request.Response): { token: string; binding: string } => {
  const cookies = getSetCookies(response);
  const token = cookieValue(findCookie(cookies, CSRF_COOKIE_NAME));
  const binding = cookieValue(findCookie(cookies, CSRF_BINDING_COOKIE_NAME));
  return { token, binding };
};

const expectSignedToken = (token: string, binding: string): void => {
  const parts = token.split('.');
  expect(parts).toHaveLength(3);
  expect(parts[0]).toBe(binding);
  expect(parts[1]).toMatch(/^\d+$/);
  expect(parts[2]).toMatch(/^[A-Za-z0-9_-]+$/);
};

describe('signed CSRF protection', () => {
  it('issues a signed token bound to an HttpOnly cookie', async () => {
    const { app } = createTestApp();

    const response = await request(app).get('/api/auth/csrf-token').expect(200);
    const cookies = getSetCookies(response);
    const tokenCookie = findCookie(cookies, CSRF_COOKIE_NAME);
    const bindingCookie = findCookie(cookies, CSRF_BINDING_COOKIE_NAME);
    const token = response.body.data.csrfToken as string;
    const binding = cookieValue(bindingCookie);

    expect(token).toBe(cookieValue(tokenCookie));
    expectSignedToken(token, binding);
    expect(tokenCookie).not.toContain('HttpOnly');
    expect(bindingCookie).toContain('HttpOnly');
    expect(tokenCookie).toContain('SameSite=Strict');
    expect(bindingCookie).toContain('SameSite=Strict');
    expect(tokenCookie).toContain('Path=/');
    expect(bindingCookie).toContain('Path=/');
    expect(tokenCookie).not.toContain('Secure');
    expect(bindingCookie).not.toContain('Secure');
  });

  it('uses __Host- prefixed Secure cookies with no Domain when secure', async () => {
    const { app } = createTestApp({ cookies: { secure: true } });

    const response = await request(app).get('/api/auth/csrf-token').expect(200);
    const cookies = getSetCookies(response);
    const csrfCookie = findCookie(cookies, `__Host-${CSRF_COOKIE_NAME}`);
    const bindingCookie = findCookie(cookies, `__Host-${CSRF_BINDING_COOKIE_NAME}`);

    expect(csrfCookie).toContain('Secure');
    expect(csrfCookie).not.toContain('HttpOnly');
    expect(csrfCookie).toContain('Path=/');
    expect(csrfCookie).not.toContain('Domain=');
    expect(bindingCookie).toContain('Secure');
    expect(bindingCookie).toContain('HttpOnly');
    expect(bindingCookie).toContain('Path=/');
    expect(bindingCookie).not.toContain('Domain=');
    expectSignedToken(response.body.data.csrfToken as string, cookieValue(bindingCookie));
  });

  it('requires a matching binding cookie, valid signature, and echoed header', async () => {
    const { app, fakes } = createTestApp();
    const agent = await registerVerifiedUser(app, fakes);
    const login = await agent
      .post('/api/auth/login')
      .send({ email: TEST_USER.email, password: TEST_USER.password })
      .expect(200);

    const loginCookies = getSetCookies(login);
    const accessToken = cookieValue(findCookie(loginCookies, 'token'));
    const { token, binding } = csrfPair(login);
    expectSignedToken(token, binding);

    const baseCookie = `token=${accessToken}; ${CSRF_COOKIE_NAME}=${token}; ${CSRF_BINDING_COOKIE_NAME}=${binding}`;

    const valid = await request(app)
      .put('/api/profile/me')
      .set('Cookie', baseCookie)
      .set('x-csrf-token', token)
      .send({ bio: 'valid update' });
    expect(valid.status).toBe(200);

    const missingBinding = await request(app)
      .put('/api/profile/me')
      .set('Cookie', `token=${accessToken}; ${CSRF_COOKIE_NAME}=${token}`)
      .set('x-csrf-token', token)
      .send({ bio: 'missing binding' });
    expect(missingBinding.status).toBe(403);

    const wrongBinding = await request(app)
      .put('/api/profile/me')
      .set(
        'Cookie',
        `token=${accessToken}; ${CSRF_COOKIE_NAME}=${token}; ${CSRF_BINDING_COOKIE_NAME}=other-binding`
      )
      .set('x-csrf-token', token)
      .send({ bio: 'wrong binding' });
    expect(wrongBinding.status).toBe(403);

    const parts = token.split('.');
    const tampered = `${parts[0]}.${parts[1]}.${parts[2].slice(0, -1)}${parts[2].endsWith('a') ? 'b' : 'a'}`;
    const tamperedSignature = await request(app)
      .put('/api/profile/me')
      .set(
        'Cookie',
        `token=${accessToken}; ${CSRF_COOKIE_NAME}=${tampered}; ${CSRF_BINDING_COOKIE_NAME}=${binding}`
      )
      .set('x-csrf-token', tampered)
      .send({ bio: 'tampered signature' });
    expect(tamperedSignature.status).toBe(403);

    const unsigned = await request(app)
      .put('/api/profile/me')
      .set(
        'Cookie',
        `token=${accessToken}; ${CSRF_COOKIE_NAME}=legacy-token; ${CSRF_BINDING_COOKIE_NAME}=legacy-token`
      )
      .set('x-csrf-token', 'legacy-token')
      .send({ bio: 'unsigned token' });
    expect(unsigned.status).toBe(403);

    const mismatch = await request(app)
      .put('/api/profile/me')
      .set('Cookie', baseCookie)
      .set('x-csrf-token', `${token}-other`)
      .send({ bio: 'header mismatch' });
    expect(mismatch.status).toBe(403);
  });

  it('rotates the CSRF token and binding on login, refresh, and logout', async () => {
    const { app, fakes } = createTestApp();
    const agent = await registerVerifiedUser(app, fakes);

    const initial = await agent.get('/api/auth/csrf-token').expect(200);
    const initialToken = initial.body.data.csrfToken as string;

    const login = await agent
      .post('/api/auth/login')
      .send({ email: TEST_USER.email, password: TEST_USER.password })
      .expect(200);
    const afterLogin = csrfPair(login);
    expect(afterLogin.token).not.toBe(initialToken);
    expectSignedToken(afterLogin.token, afterLogin.binding);

    const refresh = await agent
      .post('/api/auth/refresh')
      .set('x-csrf-token', afterLogin.token)
      .expect(200);
    const afterRefresh = csrfPair(refresh);
    expect(afterRefresh.token).not.toBe(afterLogin.token);
    expect(afterRefresh.binding).not.toBe(afterLogin.binding);
    expectSignedToken(afterRefresh.token, afterRefresh.binding);

    const logout = await agent
      .post('/api/auth/logout')
      .set('x-csrf-token', afterRefresh.token)
      .expect(200);
    const afterLogout = csrfPair(logout);
    expect(afterLogout.token).not.toBe(afterRefresh.token);
    expect(afterLogout.binding).not.toBe(afterRefresh.binding);
    expectSignedToken(afterLogout.token, afterLogout.binding);
  });

  it('rotates the CSRF token and binding after account deletion', async () => {
    const { app, fakes } = createTestApp();
    const agent = await registerVerifiedUser(app, fakes);
    const login = await agent
      .post('/api/auth/login')
      .send({ email: TEST_USER.email, password: TEST_USER.password })
      .expect(200);
    const beforeDelete = csrfPair(login);

    const deleted = await agent
      .delete('/api/profile/me')
      .set('x-csrf-token', beforeDelete.token)
      .send({ password: TEST_USER.password })
      .expect(200);
    const afterDelete = csrfPair(deleted);

    expect(afterDelete.token).not.toBe(beforeDelete.token);
    expect(afterDelete.binding).not.toBe(beforeDelete.binding);
    expectSignedToken(afterDelete.token, afterDelete.binding);
  });
});
