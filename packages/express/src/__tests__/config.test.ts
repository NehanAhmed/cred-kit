import { afterEach, describe, expect, it, vi } from 'vitest';
import { resolveCredConfig, type CredExpressConfig } from '../config.js';
import { makeDeps, TEST_JWT_SECRET } from './fakes.js';

const KEY_1 = 'cookie-encryption-key-one-0123456789abcdef';
const KEY_2 = 'cookie-encryption-key-two-0123456789abcdef';

const makeConfig = (overrides: Partial<CredExpressConfig> = {}): CredExpressConfig => {
  const fakes = makeDeps();

  return {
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
  };
};

describe('resolveCredConfig', () => {
  it('fills default cookie, origin, path and core settings', () => {
    const config = resolveCredConfig(makeConfig());

    expect(config.basePath).toBe('/api');
    expect(config.authPathPrefix).toBe('/api/auth');
    expect(config.cookies).toEqual({
      accessTokenName: 'token',
      refreshTokenName: 'refreshToken',
      csrfTokenName: 'csrfToken',
      secure: false,
      sameSite: 'strict',
      accessTokenPath: '/api',
      accessTokenMaxAgeMs: 15 * 60 * 1000,
      refreshTokenMaxAgeMs: 7 * 24 * 60 * 60 * 1000,
      csrfTokenMaxAgeMs: 2 * 60 * 60 * 1000,
      cookieEncryptionKey: undefined,
      cookieKeyVersion: 1,
      cookiePreviousEncryptionKeys: {}
    });
    expect(config.allowedOrigins).toEqual(['http://localhost:3000', 'http://localhost:5000']);
    expect(config.jsonBodyLimit).toBe('10kb');
    expect(config.logger).toBe(console);
    expect(config.core.passwordResetPageUrl).toBe('http://localhost:3000/reset-password');
  });

  it('derives cookie paths and bounds from basePath and core lifetimes', () => {
    const config = resolveCredConfig(
      makeConfig({
        basePath: '/v1/auth-api/',
        core: { accessTokenExpiry: '30m', refreshTokenTtlMs: 60 * 60 * 1000 },
        cookies: {
          accessTokenMaxAgeMs: 20 * 60 * 1000,
          refreshTokenMaxAgeMs: 30 * 60 * 1000
        }
      })
    );

    expect(config.basePath).toBe('/v1/auth-api');
    expect(config.cookies.accessTokenPath).toBe('/v1/auth-api');
    expect(config.cookies.accessTokenMaxAgeMs).toBe(20 * 60 * 1000);
    expect(config.cookies.refreshTokenMaxAgeMs).toBe(30 * 60 * 1000);
  });

  it('accepts explicit cookie encryption keys and previous rotation keys', () => {
    const config = resolveCredConfig(
      makeConfig({
        cookies: {
          secure: true,
          sameSite: 'none',
          cookieEncryptionKey: KEY_2,
          cookieKeyVersion: 2,
          cookiePreviousEncryptionKeys: { '1': KEY_1 }
        }
      })
    );

    expect(config.cookies.cookieEncryptionKey).toBe(KEY_2);
    expect(config.cookies.cookieKeyVersion).toBe(2);
    expect(config.cookies.cookiePreviousEncryptionKeys).toEqual({ 1: KEY_1 });
  });

  it('rejects cross-site URLs unless SameSite=None with Secure is configured', () => {
    expect(() =>
      resolveCredConfig(
        makeConfig({
          clientUrl: 'https://app.example.com',
          backendUrl: 'https://api.other.com'
        })
      )
    ).toThrow(/cross-site.*sameSite.*none/i);

    expect(() =>
      resolveCredConfig(
        makeConfig({
          clientUrl: 'https://app.example.com',
          backendUrl: 'https://api.other.com',
          cookies: { sameSite: 'none' }
        })
      )
    ).toThrow(/sameSite.*none.*secure.*false/i);

    const config = resolveCredConfig(
      makeConfig({
        clientUrl: 'https://app.example.com',
        backendUrl: 'https://api.other.com',
        cookies: { sameSite: 'none', secure: true }
      })
    );
    expect(config.allowedOrigins).toEqual(['https://app.example.com', 'https://api.other.com']);
  });

  it('rejects cookie settings that exceed core lifetimes or have invalid shapes', () => {
    expect(() =>
      resolveCredConfig(makeConfig({ cookies: { accessTokenMaxAgeMs: 16 * 60 * 1000 } }))
    ).toThrow(/accessTokenMaxAgeMs/);
    expect(() =>
      resolveCredConfig(
        makeConfig({
          core: { refreshTokenTtlMs: 60 * 60 * 1000 },
          cookies: { refreshTokenMaxAgeMs: 2 * 60 * 60 * 1000 }
        })
      )
    ).toThrow(/refreshTokenMaxAgeMs/);
    expect(() => resolveCredConfig(makeConfig({ cookies: { accessTokenPath: 'api' } }))).toThrow(
      /accessTokenPath/
    );
    expect(() =>
      resolveCredConfig(makeConfig({ cookies: { sameSite: 'invalid' as never } }))
    ).toThrow(/cookies\.sameSite/);
  });

  it('validates cookie encryption key rotation settings', () => {
    expect(() =>
      resolveCredConfig(makeConfig({ cookies: { cookieEncryptionKey: 'too-short' } }))
    ).toThrow(/cookieEncryptionKey/);
    expect(() => resolveCredConfig(makeConfig({ cookies: { cookieKeyVersion: 0 } }))).toThrow(
      /cookieKeyVersion/
    );
    expect(() => resolveCredConfig(makeConfig({ cookies: { cookieKeyVersion: 1.5 } }))).toThrow(
      /cookieKeyVersion/
    );
    expect(() =>
      resolveCredConfig(
        makeConfig({
          cookies: { cookiePreviousEncryptionKeys: 'nope' as never }
        })
      )
    ).toThrow(/cookiePreviousEncryptionKeys/);
    expect(() =>
      resolveCredConfig(
        makeConfig({
          cookies: { cookiePreviousEncryptionKeys: { '0': KEY_1 } }
        })
      )
    ).toThrow(/positive integers/);
    expect(() =>
      resolveCredConfig(
        makeConfig({
          cookies: {
            cookieEncryptionKey: KEY_2,
            cookieKeyVersion: 2,
            cookiePreviousEncryptionKeys: { '2': KEY_1 }
          }
        })
      )
    ).toThrow(/cannot reuse the current key version/);
    expect(() =>
      resolveCredConfig(makeConfig({ cookies: { cookiePreviousEncryptionKeys: { '2': 'short' } } }))
    ).toThrow(/cookiePreviousEncryptionKeys\.2/);
  });

  it('passes derived email defaults and rejects mismatched email settings', () => {
    const logger = { error: () => {} };
    const config = resolveCredConfig(
      makeConfig({
        logger,
        email: {
          EMAIL_FROM: 'no-reply@example.com',
          BACKEND_URL: 'https://api.example.com/'
        }
      })
    );

    expect(config.email.kind).toBe('email-service');
    if (config.email.kind === 'email-service') {
      expect(config.email.options).toMatchObject({
        EMAIL_FROM: 'no-reply@example.com',
        BACKEND_URL: 'https://api.example.com',
        authPathPrefix: '/api/auth',
        resetTokenTtlMs: 60 * 60 * 1000,
        logger
      });
    }

    expect(() =>
      resolveCredConfig(
        makeConfig({
          email: {
            EMAIL_FROM: 'no-reply@example.com',
            BACKEND_URL: 'https://api.example.com',
            authPathPrefix: '/other/auth'
          }
        })
      )
    ).toThrow(/authPathPrefix/);
    expect(() =>
      resolveCredConfig(
        makeConfig({
          email: {
            EMAIL_FROM: 'no-reply@example.com',
            BACKEND_URL: 'https://api.example.com',
            resetTokenTtlMs: 1000
          }
        })
      )
    ).toThrow(/resetTokenTtlMs/);
    expect(() =>
      resolveCredConfig(makeConfig({ email: { EMAIL_FROM: 'no-reply@example.com' } as never }))
    ).toThrow(/BACKEND_URL|email/i);
    expect(() =>
      resolveCredConfig(makeConfig({ email: { sendEmailVerification: async () => {} } as never }))
    ).toThrow(/sendPasswordReset/);
  });

  it('validates storage options and adapter contracts', () => {
    const uriConfig = resolveCredConfig(
      makeConfig({
        database: { uri: 'mongodb://localhost:27017/cred', auditRetentionMs: 60_000 },
        core: { auditRetentionMs: 120_000 }
      })
    );
    expect(uriConfig.database).toEqual({
      kind: 'mongoose',
      options: { uri: 'mongodb://localhost:27017/cred', auditRetentionMs: 60_000 }
    });

    const coreRetentionConfig = resolveCredConfig(
      makeConfig({
        database: { uri: 'mongodb://localhost:27017/cred' },
        core: { auditRetentionMs: 120_000 }
      })
    );
    expect(coreRetentionConfig.database.kind).toBe('mongoose');
    if (coreRetentionConfig.database.kind === 'mongoose') {
      expect(coreRetentionConfig.database.options.auditRetentionMs).toBe(120_000);
    }

    const connection = { asPromise: async () => undefined };
    const connectionConfig = resolveCredConfig(
      makeConfig({
        database: { connection: connection as never, mongooseOptions: { maxPoolSize: 5 } }
      })
    );
    expect(connectionConfig.database).toEqual({
      kind: 'mongoose',
      options: {
        connection,
        mongooseOptions: { maxPoolSize: 5 },
        auditRetentionMs: 90 * 24 * 60 * 60 * 1000
      }
    });

    expect(() =>
      resolveCredConfig(
        makeConfig({
          database: { uri: 'mongodb://localhost:27017/cred', connection: connection as never }
        })
      )
    ).toThrow(/either "uri" or "connection"/);
    expect(() =>
      resolveCredConfig(
        makeConfig({ database: { uri: 'mongodb://localhost:27017/cred', auditRetentionMs: 0 } })
      )
    ).toThrow(/auditRetentionMs/);
    expect(() =>
      resolveCredConfig(
        makeConfig({
          database: { uri: 'mongodb://localhost:27017/cred', mongooseOptions: 'bad' as never }
        })
      )
    ).toThrow(/mongooseOptions/);
    expect(() => resolveCredConfig(makeConfig({ database: { connection: {} as never } }))).toThrow(
      /Mongoose Connection/
    );

    const fakes = makeDeps();
    expect(() =>
      resolveCredConfig(
        makeConfig({
          database: {
            user: fakes.users,
            refreshToken: fakes.tokens,
            audit: { create: async () => ({}) } as never
          }
        })
      )
    ).toThrow(/database\.audit.*find, count, deleteMany/);
    expect(() =>
      resolveCredConfig(
        makeConfig({
          database: { user: fakes.users } as never
        })
      )
    ).toThrow(/database\.refreshToken/);
    expect(() =>
      resolveCredConfig(
        makeConfig({
          database: { user: { findOne: async () => null } as never, refreshToken: fakes.tokens }
        })
      )
    ).toThrow(/capabilities/);
  });

  it('validates logger, body limit and jwtSecret', () => {
    expect(() => resolveCredConfig(makeConfig({ logger: {} as never }))).toThrow(/logger/);
    expect(() => resolveCredConfig(makeConfig({ jsonBodyLimit: '10 bananas' }))).toThrow(
      /jsonBodyLimit/
    );
    expect(() => resolveCredConfig(makeConfig({ jwtSecret: 'short' }))).toThrow(/jwtSecret/);
    expect(() => resolveCredConfig(makeConfig({ clientUrl: 'not-a-url' }))).toThrow(/clientUrl/);
  });

  it('validates and exposes trustProxy settings', () => {
    expect(resolveCredConfig(makeConfig()).trustProxy).toBeUndefined();

    for (const value of [true, false, 0, 2, 'loopback']) {
      expect(resolveCredConfig(makeConfig({ trustProxy: value })).trustProxy).toBe(value);
    }

    expect(() => resolveCredConfig(makeConfig({ trustProxy: -1 }))).toThrow(
      /non-negative integer hop count/
    );
    expect(() => resolveCredConfig(makeConfig({ trustProxy: 1.5 }))).toThrow(
      /non-negative integer hop count/
    );
    expect(() => resolveCredConfig(makeConfig({ trustProxy: '  ' }))).toThrow(
      /must not be an empty string/
    );
    expect(() => resolveCredConfig(makeConfig({ trustProxy: {} as never }))).toThrow(
      /must be a boolean, number, or string/
    );
  });

  it('enforces __Host- cookie constraints', () => {
    expect(() =>
      resolveCredConfig(makeConfig({ cookies: { secure: false, accessTokenName: '__Host-token' } }))
    ).toThrow(/__Host-.*require "cookies\.secure": true/);
    expect(() =>
      resolveCredConfig(makeConfig({ cookies: { secure: true, domain: '.example.com' } }))
    ).toThrow(/__Host-.*cannot be combined with "cookies\.domain"/);
    expect(() =>
      resolveCredConfig(makeConfig({ cookies: { secure: true, accessTokenPath: '/api' } }))
    ).toThrow(/__Host-.*"cookies\.accessTokenPath" to be "\/"/);
  });

  it('allows email-less deployments only when verification is disabled', () => {
    expect(() => resolveCredConfig(makeConfig({ email: false }))).toThrow(
      /"email" is required when "core\.requireEmailVerification" is true/
    );
    expect(() => resolveCredConfig(makeConfig({ email: null }))).toThrow(
      /"email" is required when "core\.requireEmailVerification" is true/
    );
    expect(
      resolveCredConfig(makeConfig({ email: false, core: { requireEmailVerification: false } }))
        .email
    ).toEqual({ kind: 'none' });

    const { email: _email, ...withoutEmail } = makeConfig({
      core: { requireEmailVerification: false }
    });
    expect(resolveCredConfig(withoutEmail).email).toEqual({ kind: 'none' });
  });
});

describe('production configuration', () => {
  const makeProductionConfig = (
    overrides: Partial<CredExpressConfig> = {},
    logger = { error: () => {} }
  ): CredExpressConfig => {
    const fakes = makeDeps();
    return {
      database: {
        user: fakes.users,
        refreshToken: fakes.tokens,
        audit: fakes.audit
      },
      email: {
        EMAIL_FROM: 'no-reply@example.com',
        BACKEND_URL: 'https://api.example.com'
      },
      jwtSecret: TEST_JWT_SECRET,
      clientUrl: 'https://app.example.com',
      backendUrl: 'https://api.example.com',
      rateLimitStoreFactory: () => ({}) as never,
      logger,
      ...overrides
    };
  };

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('defaults to secure __Host- cookies and requires shared rate-limit storage', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const config = resolveCredConfig(makeProductionConfig());

    expect(config.cookies.secure).toBe(true);
    expect(config.cookies.accessTokenName).toBe('__Host-token');
    expect(config.cookies.refreshTokenName).toBe('__Host-refreshToken');
    expect(config.cookies.csrfTokenName).toBe('__Host-csrfToken');
    expect(config.cookies.accessTokenPath).toBe('/');

    expect(() =>
      resolveCredConfig(makeProductionConfig({ rateLimitStoreFactory: undefined }))
    ).toThrow(/"rateLimitStoreFactory" is required in production/);

    const memoryConfig = resolveCredConfig(
      makeProductionConfig({
        rateLimitStoreFactory: undefined,
        dangerouslyAllowMemoryRateLimit: true
      })
    );
    expect(memoryConfig.rateLimitStoreFactory).toBeUndefined();
  });

  it('requires HTTPS URLs in production', () => {
    vi.stubEnv('NODE_ENV', 'production');

    expect(() =>
      resolveCredConfig(makeProductionConfig({ clientUrl: 'http://app.example.com' }))
    ).toThrow(/"clientUrl" must use https in production/);
    expect(() =>
      resolveCredConfig(makeProductionConfig({ backendUrl: 'http://api.example.com' }))
    ).toThrow(/"backendUrl" must use https in production/);
    expect(() =>
      resolveCredConfig(
        makeProductionConfig({
          core: { passwordResetPageUrl: 'http://app.example.com/reset-password' }
        })
      )
    ).toThrow(/"core\.passwordResetPageUrl" must use https in production/);
    expect(() =>
      resolveCredConfig(
        makeProductionConfig({
          email: {
            EMAIL_FROM: 'no-reply@example.com',
            BACKEND_URL: 'http://api.example.com'
          }
        })
      )
    ).toThrow(/"email\.BACKEND_URL" must use https in production/);
  });

  it('requires secure cookies in production unless explicitly overridden', () => {
    vi.stubEnv('NODE_ENV', 'production');

    expect(() => resolveCredConfig(makeProductionConfig({ cookies: { secure: false } }))).toThrow(
      /"cookies\.secure" must be true in production/
    );

    const config = resolveCredConfig(
      makeProductionConfig({
        cookies: { secure: false },
        dangerouslyAllowInsecureCookies: true
      })
    );
    expect(config.cookies.secure).toBe(false);
    expect(config.cookies.accessTokenName).toBe('token');
  });

  it('rejects parent-domain cookies in production unless explicitly allowed', () => {
    vi.stubEnv('NODE_ENV', 'production');
    const legacyCookies = {
      accessTokenName: 'token',
      refreshTokenName: 'refreshToken',
      csrfTokenName: 'csrfToken',
      domain: '.example.com'
    };

    expect(() => resolveCredConfig(makeProductionConfig({ cookies: legacyCookies }))).toThrow(
      /"cookies\.domain" is not allowed in production/
    );

    const logger = { error: vi.fn() };
    const config = resolveCredConfig(
      makeProductionConfig(
        {
          cookies: legacyCookies,
          dangerouslyAllowParentDomainCookies: true
        },
        logger
      )
    );

    expect(config.cookies.domain).toBe('.example.com');
    expect(logger.error).toHaveBeenCalledWith(
      expect.stringContaining('parent-domain cookies are enabled in production')
    );
  });
});
