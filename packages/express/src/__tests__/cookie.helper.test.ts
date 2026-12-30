import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { resolveCredConfig, type CredExpressConfig } from '../config.js';
import {
  OAUTH_CODE_VERIFIER_COOKIE,
  OAUTH_STATE_COOKIE,
  OAUTH_STATE_TTL_MS,
  clearAuthCookies,
  clearOAuthStateCookie,
  clearOAuthVerifierCookie,
  readRefreshTokenCookie,
  setAuthCookies,
  oauthStateCookieName,
  oauthVerifierCookieName,
  setOAuthStateCookie,
  setOAuthVerifierCookie
} from '../helpers/cookie.helper.js';
import { makeDeps, TEST_JWT_SECRET } from './fakes.js';

const KEY_1 = 'cookie-encryption-key-one-0123456789abcdef';
const KEY_2 = 'cookie-encryption-key-two-0123456789abcdef';

const makeConfig = (overrides: Partial<CredExpressConfig> = {}) => {
  const fakes = makeDeps();

  return resolveCredConfig({
    database: {
      user: fakes.users,
      refreshToken: fakes.tokens,
      audit: fakes.audit
    },
    email: fakes.email,
    jwtSecret: TEST_JWT_SECRET,
    clientUrl: 'http://localhost:3000',
    backendUrl: 'http://localhost:5000',
    ...overrides
  });
};

type CookieCall = { name: string; value: string; options: Record<string, unknown> };

const makeResponse = () => {
  const set: CookieCall[] = [];
  const cleared: CookieCall[] = [];
  const res = {
    cookie: (name: string, value: string, options: Record<string, unknown>) => {
      set.push({ name, value, options });
      return res;
    },
    clearCookie: (name: string, options: Record<string, unknown>) => {
      cleared.push({ name, value: '', options });
      return res;
    }
  } as never;

  return { res, set, cleared };
};

const readCookie = (name: string, value: unknown, config: ReturnType<typeof makeConfig>) =>
  readRefreshTokenCookie({ cookies: { [name]: value } } as never, config);

const encryptWithKey = (raw: string, secret: string, version: number): string => {
  const key = Buffer.from(
    crypto.hkdfSync(
      'sha256',
      Buffer.from(secret, 'utf8'),
      Buffer.from('cred-kit:refresh-cookie:salt:v1', 'utf8'),
      Buffer.from(`cred-kit:refresh-cookie:aes-256-gcm:v${version}`, 'utf8'),
      32
    )
  );
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(raw, 'utf8'), cipher.final()]);
  return `v${version}.${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${ciphertext.toString('base64url')}`;
};

const encryptLegacy = (raw: string, jwtSecret: string): string => {
  const key = crypto.createHash('sha256').update(jwtSecret, 'utf8').digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(raw, 'utf8'), cipher.final()]);
  return `${iv.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}.${ciphertext.toString('base64url')}`;
};

describe('auth cookies', () => {
  it('sets access and encrypted refresh cookies using the configured policy', () => {
    const config = makeConfig({
      cookies: {
        accessTokenName: 'token',
        refreshTokenName: 'refreshToken',
        csrfTokenName: 'csrfToken',
        secure: true,
        sameSite: 'lax',
        domain: '.example.com',
        accessTokenMaxAgeMs: 60_000,
        refreshTokenMaxAgeMs: 120_000
      }
    });
    const { res, set } = makeResponse();

    setAuthCookies(res, { accessToken: 'access-1', refreshToken: 'refresh-1' }, config);

    expect(set).toHaveLength(2);
    const [access, refresh] = set;
    expect(access).toMatchObject({
      name: 'token',
      value: 'access-1',
      options: {
        httpOnly: true,
        secure: true,
        sameSite: 'lax',
        domain: '.example.com',
        path: '/api',
        maxAge: 60_000
      }
    });
    expect(refresh.name).toBe('refreshToken');
    expect(refresh.value).toMatch(/^v1\./);
    expect(refresh.value.split('.')).toHaveLength(4);
    expect(refresh.value).not.toContain('refresh-1');
    expect(refresh.options).toMatchObject({
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      domain: '.example.com',
      path: '/api/auth',
      maxAge: 120_000
    });
    expect(readCookie('refreshToken', refresh.value, config)).toBe('refresh-1');
  });

  it('supports explicit cookie keys and previous keys for rotation', () => {
    const oldConfig = makeConfig({
      cookies: { cookieEncryptionKey: KEY_1, cookieKeyVersion: 1 }
    });
    const { res, set } = makeResponse();
    setAuthCookies(res, { accessToken: 'a', refreshToken: 'old-refresh' }, oldConfig);
    const oldCookie = set[1].value;
    expect(oldCookie.startsWith('v1.')).toBe(true);

    const newConfig = makeConfig({
      cookies: {
        cookieEncryptionKey: KEY_2,
        cookieKeyVersion: 2,
        cookiePreviousEncryptionKeys: { 1: KEY_1 }
      }
    });
    const newCookie = encryptWithKey('new-refresh', KEY_2, 2);
    expect(newCookie.startsWith('v2.')).toBe(true);
    expect(readCookie('refreshToken', newCookie, newConfig)).toBe('new-refresh');
    expect(readCookie('refreshToken', oldCookie, newConfig)).toBe('old-refresh');
  });

  it('decrypts legacy unversioned cookies with the JWT-derived key', () => {
    const config = makeConfig();
    const legacy = encryptLegacy('legacy-refresh', TEST_JWT_SECRET);

    expect(legacy.split('.')).toHaveLength(3);
    expect(readCookie('refreshToken', legacy, config)).toBe('legacy-refresh');
    expect(
      readCookie('refreshToken', encryptLegacy('legacy-refresh', 'another-secret'), config)
    ).toBeNull();
  });

  it('returns null for missing, non-string, malformed, tampered or unknown-key cookies', () => {
    const config = makeConfig({ cookies: { cookieEncryptionKey: KEY_1, cookieKeyVersion: 2 } });
    const { res, set } = makeResponse();
    setAuthCookies(res, { accessToken: 'a', refreshToken: 'secret-refresh' }, config);
    const valid = set[1].value;
    const [, iv, tag, ciphertext] = valid.split('.');
    const tampered = Buffer.from(ciphertext, 'base64url');
    tampered[0] ^= 0xff;

    expect(readCookie('refreshToken', undefined, config)).toBeNull();
    expect(readCookie('refreshToken', 123, config)).toBeNull();
    expect(readCookie('refreshToken', '', config)).toBeNull();
    expect(readCookie('refreshToken', 'not-a-cookie', config)).toBeNull();
    expect(readCookie('refreshToken', 'v2.bad', config)).toBeNull();
    expect(
      readCookie('refreshToken', `v2.${iv}.${tag}.${tampered.toString('base64url')}`, config)
    ).toBeNull();
    expect(readCookie('refreshToken', `v3.${iv}.${tag}.${ciphertext}`, config)).toBeNull();
    expect(
      readCookie('refreshToken', encryptWithKey('secret-refresh', KEY_1, 1), config)
    ).toBeNull();
  });

  it('clears both cookies with the same paths and options used to set them', () => {
    const config = makeConfig({
      cookies: {
        accessTokenName: 'token',
        refreshTokenName: 'refreshToken',
        csrfTokenName: 'csrfToken',
        secure: true,
        domain: '.example.com',
        accessTokenPath: '/custom'
      }
    });
    const { res, cleared } = makeResponse();

    clearAuthCookies(res, config);

    expect(cleared).toHaveLength(2);
    expect(cleared[0]).toMatchObject({
      name: 'token',
      options: {
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
        domain: '.example.com',
        path: '/custom'
      }
    });
    expect(cleared[1]).toMatchObject({
      name: 'refreshToken',
      options: {
        httpOnly: true,
        secure: true,
        sameSite: 'strict',
        domain: '.example.com',
        path: '/api/auth'
      }
    });
  });

  it('honors SameSite=None and Secure for cross-site deployments', () => {
    const config = makeConfig({
      clientUrl: 'https://app.example.com',
      backendUrl: 'https://api.other.com',
      cookies: { sameSite: 'none', secure: true }
    });
    const { res, set } = makeResponse();

    setAuthCookies(res, { accessToken: 'a', refreshToken: 'r' }, config);

    expect(set[0].options).toMatchObject({ sameSite: 'none', secure: true });
    expect(set[1].options).toMatchObject({ sameSite: 'none', secure: true });
  });
});

describe('OAuth cookies', () => {
  it('sets and clears the state and PKCE verifier cookies as Lax httpOnly cookies', () => {
    const config = makeConfig({ cookies: { secure: true } });
    const { res, set, cleared } = makeResponse();

    setOAuthStateCookie(res, 'state-value', config);
    setOAuthVerifierCookie(res, 'verifier-value', config);
    clearOAuthStateCookie(res, config);
    clearOAuthVerifierCookie(res, config);

    expect(oauthStateCookieName(config)).toBe(`__Host-${OAUTH_STATE_COOKIE}`);
    expect(oauthVerifierCookieName(config)).toBe(`__Host-${OAUTH_CODE_VERIFIER_COOKIE}`);
    expect(set).toEqual([
      {
        name: `__Host-${OAUTH_STATE_COOKIE}`,
        value: 'state-value',
        options: {
          httpOnly: true,
          secure: true,
          sameSite: 'lax',
          path: '/',
          maxAge: OAUTH_STATE_TTL_MS
        }
      },
      {
        name: `__Host-${OAUTH_CODE_VERIFIER_COOKIE}`,
        value: 'verifier-value',
        options: {
          httpOnly: true,
          secure: true,
          sameSite: 'lax',
          path: '/',
          maxAge: OAUTH_STATE_TTL_MS
        }
      }
    ]);
    expect(cleared).toEqual([
      {
        name: `__Host-${OAUTH_STATE_COOKIE}`,
        value: '',
        options: { httpOnly: true, secure: true, sameSite: 'lax', path: '/' }
      },
      {
        name: `__Host-${OAUTH_CODE_VERIFIER_COOKIE}`,
        value: '',
        options: { httpOnly: true, secure: true, sameSite: 'lax', path: '/' }
      }
    ]);
  });

  it('uses __Host- names and root paths for secure auth cookies by default', () => {
    const config = makeConfig({ cookies: { secure: true } });
    const { res, set } = makeResponse();

    setAuthCookies(res, { accessToken: 'a', refreshToken: 'r' }, config);

    expect(set.map((cookie) => cookie.name)).toEqual(['__Host-token', '__Host-refreshToken']);
    expect(set[0].options).toMatchObject({ path: '/', secure: true });
    expect(set[1].options).toMatchObject({ path: '/', secure: true });
  });
});
