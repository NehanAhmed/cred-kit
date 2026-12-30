import { describe, it, expect, beforeEach, vi } from 'vitest';
import jwt from 'jsonwebtoken';
import { oauthCallback, findOrCreateOAuthUser, linkOAuthAccount } from './oauth.service.js';
import { makeDeps, TEST_JWT_SECRET, buildUser } from '../__tests__/fakes.js';
import { DuplicateKeyError } from '../errors/duplicate-key-error.js';

// ---------------------------------------------------------------------------
// oauthCallback
// ---------------------------------------------------------------------------
describe('oauthCallback', () => {
  const profileId = 'google-123';
  const oauthUser = {
    id: 'user-1',
    email: 'oauthuser@example.com',
    username: 'oauthuser',
    provider: 'google' as const
  };
  let deps = makeDeps();

  beforeEach(() => {
    deps = makeDeps();
  });

  const callbackDeps = () => ({
    userDatabase: deps.users,
    refreshTokenDatabase: deps.tokens,
    auditDatabase: deps.audit
  });

  const seedGoogleUser = (overrides: Record<string, unknown> = {}) =>
    deps.users.users.push(
      buildUser(
        {
          username: 'oauthuser',
          email: 'oauthuser@example.com',
          password: 'hashed-password',
          isVerified: true,
          provider: 'google',
          googleId: profileId,
          ...overrides
        },
        'user-1'
      )
    );

  it('returns tokens with tokenVersion, creates a refresh token, and updates login metadata', async () => {
    seedGoogleUser();

    const result = await oauthCallback(
      { user: oauthUser, provider: 'google', profileId },
      callbackDeps(),
      { jwtSecret: TEST_JWT_SECRET },
      { ip: '127.0.0.1', userAgent: 'test-agent' }
    );

    expect(result.user).toMatchObject(oauthUser);
    expect('password' in result.user).toBe(false);
    expect(result.refreshToken).toMatch(/^[a-f0-9]{32}\.[a-f0-9]{64}$/);

    const decoded = jwt.verify(result.accessToken, TEST_JWT_SECRET) as {
      id: string;
      email: string;
      username: string;
      tokenType: string;
      tokenVersion: number;
    };
    expect(decoded).toMatchObject({
      id: 'user-1',
      email: 'oauthuser@example.com',
      username: 'oauthuser',
      tokenType: 'access',
      tokenVersion: 0
    });

    expect(deps.tokens.tokens).toHaveLength(1);
    expect(deps.tokens.tokens[0].user).toBe('user-1');
    expect(deps.tokens.tokens[0].consumed).toBe(false);
    expect(deps.tokens.tokens[0].tokenVersion).toBe(0);
    expect(deps.tokens.tokens[0].expiresAt.getTime()).toBeGreaterThan(Date.now());

    const user = deps.users.users[0];
    expect(user.lastLogin).toBeInstanceOf(Date);
    expect(user.lastIp).toBe('127.0.0.1');
  });

  it('audits a successful oauth login with the provider', async () => {
    seedGoogleUser();

    await oauthCallback(
      { user: oauthUser, provider: 'google', profileId },
      callbackDeps(),
      { jwtSecret: TEST_JWT_SECRET },
      { ip: '127.0.0.1' }
    );

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        user: 'user-1',
        action: 'oauth_login',
        status: 'success',
        provider: 'google'
      })
    ]);
  });

  it('audits the current provider while preserving the stored account provider', async () => {
    seedGoogleUser({
      username: 'githubuser',
      email: 'github@example.com',
      provider: 'github',
      githubId: 'github-1',
      googleId: 'google-9'
    });

    const result = await oauthCallback(
      {
        user: {
          id: 'user-1',
          email: 'github@example.com',
          username: 'githubuser',
          provider: 'github'
        },
        provider: 'google',
        profileId: 'google-9'
      },
      callbackDeps(),
      { jwtSecret: TEST_JWT_SECRET },
      { ip: '127.0.0.1' }
    );

    expect(result.user.provider).toBe('github');
    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        user: 'user-1',
        action: 'oauth_login',
        status: 'success',
        provider: 'google'
      })
    ]);
  });

  it('throws OAUTH_FAILED and audits the failure when no user is returned', async () => {
    await expect(
      oauthCallback(
        { user: null, provider: 'google', profileId },
        callbackDeps(),
        { jwtSecret: TEST_JWT_SECRET },
        { ip: '127.0.0.1' }
      )
    ).rejects.toMatchObject({ code: 'OAUTH_FAILED', statusCode: 401 });

    expect(deps.tokens.tokens).toHaveLength(0);
    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        action: 'oauth_login',
        status: 'failure',
        metadata: { reason: 'No user returned from OAuth provider' }
      })
    ]);
  });

  it('rejects a provider identity that is not linked to the stored account', async () => {
    seedGoogleUser({ googleId: 'a-different-google-id' });

    await expect(
      oauthCallback(
        { user: oauthUser, provider: 'google', profileId },
        callbackDeps(),
        { jwtSecret: TEST_JWT_SECRET },
        {}
      )
    ).rejects.toMatchObject({ code: 'OAUTH_INVALID_USER', statusCode: 401 });

    expect(deps.tokens.tokens).toHaveLength(0);
    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        user: 'user-1',
        action: 'oauth_login',
        status: 'failure',
        provider: 'google',
        metadata: { reason: 'Provider identity is not linked to a verified account' }
      })
    ]);
  });

  it('rejects an unverified stored account', async () => {
    seedGoogleUser({ isVerified: false });

    await expect(
      oauthCallback(
        { user: oauthUser, provider: 'google', profileId },
        callbackDeps(),
        { jwtSecret: TEST_JWT_SECRET },
        {}
      )
    ).rejects.toMatchObject({ code: 'OAUTH_INVALID_USER', statusCode: 401 });

    expect(deps.tokens.tokens).toHaveLength(0);
  });

  it('rejects a stored account that still uses a synthetic provider address', async () => {
    seedGoogleUser({ email: `${profileId}@google.oauth` });

    await expect(
      oauthCallback(
        { user: oauthUser, provider: 'google', profileId },
        callbackDeps(),
        { jwtSecret: TEST_JWT_SECRET },
        {}
      )
    ).rejects.toMatchObject({ code: 'OAUTH_INVALID_USER', statusCode: 401 });

    expect(deps.tokens.tokens).toHaveLength(0);
  });

  it('throws REFRESH_TOKEN_CREATION_FAILED when the token cannot be created', async () => {
    seedGoogleUser();
    deps.tokens.createFails = true;

    await expect(
      oauthCallback(
        { user: oauthUser, provider: 'google', profileId },
        callbackDeps(),
        { jwtSecret: TEST_JWT_SECRET },
        {}
      )
    ).rejects.toMatchObject({ code: 'REFRESH_TOKEN_CREATION_FAILED', statusCode: 500 });
  });

  it('throws OAUTH_FAILED and audits the failure when the user no longer exists', async () => {
    await expect(
      oauthCallback(
        { user: oauthUser, provider: 'google', profileId },
        callbackDeps(),
        { jwtSecret: TEST_JWT_SECRET },
        {}
      )
    ).rejects.toMatchObject({ code: 'OAUTH_FAILED', statusCode: 401 });

    expect(deps.tokens.tokens).toHaveLength(0);
    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        action: 'oauth_login',
        status: 'failure',
        metadata: { reason: 'User account no longer exists' }
      })
    ]);
  });

  it('maps a user-database failure to OAUTH_FAILED and audits it', async () => {
    seedGoogleUser();
    const updateSpy = vi.spyOn(deps.users, 'update').mockRejectedValue(new Error('db down'));

    try {
      await expect(
        oauthCallback(
          { user: oauthUser, provider: 'google', profileId },
          callbackDeps(),
          { jwtSecret: TEST_JWT_SECRET },
          {}
        )
      ).rejects.toMatchObject({ code: 'OAUTH_FAILED', statusCode: 401 });
    } finally {
      updateSpy.mockRestore();
    }

    expect(deps.tokens.tokens).toHaveLength(0);
    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        action: 'oauth_login',
        status: 'failure',
        metadata: { reason: 'Failed to update login metadata' }
      })
    ]);
  });

  it('sends a new-login notification best-effort with the request idempotency key', async () => {
    seedGoogleUser();
    const sendSpy = vi.spyOn(deps.email, 'sendNewLogin');

    const result = await oauthCallback(
      { user: oauthUser, provider: 'google', profileId },
      { ...callbackDeps(), email: deps.email },
      { jwtSecret: TEST_JWT_SECRET },
      { ip: '127.0.0.1', userAgent: 'test-agent', requestId: 'req-oauth' }
    );

    expect('password' in result.user).toBe(false);
    expect(sendSpy).toHaveBeenCalledWith(
      'oauthuser@example.com',
      { ip: '127.0.0.1', userAgent: 'test-agent' },
      { idempotencyKey: 'req-oauth:new-login' }
    );
    await vi.waitFor(() => {
      expect(deps.email.newLogins).toEqual([
        { to: 'oauthuser@example.com', ip: '127.0.0.1', userAgent: 'test-agent' }
      ]);
    });
  });

  it('keeps oauth login success when the new-login notification fails', async () => {
    seedGoogleUser();
    vi.spyOn(deps.email, 'sendNewLogin').mockRejectedValueOnce(
      new Error('mail down for oauthuser@example.com')
    );
    const errors: unknown[][] = [];

    const result = await oauthCallback(
      { user: oauthUser, provider: 'google', profileId },
      {
        ...callbackDeps(),
        email: deps.email,
        logger: { error: (...args: unknown[]) => errors.push(args) }
      },
      { jwtSecret: TEST_JWT_SECRET },
      { ip: '127.0.0.1', requestId: 'req-oauth-fail' }
    );

    expect(result.refreshToken).toBeTruthy();
    await vi.waitFor(() => {
      expect(errors).toEqual([
        [
          'New login notification error:',
          expect.objectContaining({
            name: 'Error',
            message: 'mail down for [redacted-email]',
            requestId: 'req-oauth-fail'
          })
        ]
      ]);
    });
  });
});

// ---------------------------------------------------------------------------
// findOrCreateOAuthUser
// ---------------------------------------------------------------------------
describe('findOrCreateOAuthUser', () => {
  let deps = makeDeps();

  beforeEach(() => {
    deps = makeDeps();
  });

  const depsWithAudit = () => ({ userDatabase: deps.users, auditDatabase: deps.audit });

  it('returns the existing user matched by provider id without creating anything', async () => {
    await deps.users.create({
      username: 'linked',
      email: 'linked@example.com',
      password: 'hashed-password',
      isVerified: true,
      provider: 'google',
      googleId: 'google-123'
    });

    const result = await findOrCreateOAuthUser(
      {
        provider: 'google',
        profileId: 'google-123',
        email: 'new@example.com',
        displayName: 'New',
        isEmailVerified: true
      },
      depsWithAudit()
    );

    expect(result.id).toBe('1');
    expect(deps.users.users).toHaveLength(1);
    expect(deps.email.verifications).toHaveLength(0);
  });

  it('rejects a legacy synthetic-address account instead of logging into it', async () => {
    await deps.users.create({
      username: 'legacy',
      email: 'google-123@google.oauth',
      password: 'hashed-password',
      isVerified: true,
      provider: 'google',
      googleId: 'google-123'
    });

    await expect(
      findOrCreateOAuthUser(
        {
          provider: 'google',
          profileId: 'google-123',
          email: 'real@example.com',
          isEmailVerified: true
        },
        depsWithAudit()
      )
    ).rejects.toMatchObject({ code: 'OAUTH_FAILED', statusCode: 401 });

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        user: '1',
        action: 'oauth_login',
        status: 'failure',
        provider: 'google',
        metadata: { reason: 'Legacy placeholder OAuth account must be re-linked' }
      })
    ]);
  });

  it('refuses to auto-link an existing local account by email', async () => {
    await deps.users.create({
      username: 'localuser',
      email: 'local@example.com',
      password: 'hashed-password',
      isVerified: true
    });

    await expect(
      findOrCreateOAuthUser(
        {
          provider: 'google',
          profileId: 'google-123',
          email: '  LOCAL@Example.COM ',
          avatar: 'https://avatar',
          isEmailVerified: true
        },
        depsWithAudit()
      )
    ).rejects.toMatchObject({ code: 'OAUTH_ACCOUNT_EXISTS', statusCode: 409 });

    expect(deps.users.users).toHaveLength(1);
    expect(deps.users.users[0]).toMatchObject({
      provider: 'local',
      email: 'local@example.com'
    });
    expect(deps.users.users[0].googleId).toBeUndefined();
    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        user: '1',
        action: 'oauth_login',
        status: 'failure',
        provider: 'google',
        metadata: { reason: 'OAuth email matches an existing account; explicit linking required' }
      })
    ]);
  });

  it('refuses to auto-link an existing social account by email as well', async () => {
    await deps.users.create({
      username: 'githubuser',
      email: 'github@example.com',
      password: 'hashed-password',
      isVerified: true,
      provider: 'github',
      githubId: 'github-1'
    });

    await expect(
      findOrCreateOAuthUser(
        {
          provider: 'google',
          profileId: 'google-123',
          email: 'github@example.com',
          isEmailVerified: true
        },
        depsWithAudit()
      )
    ).rejects.toMatchObject({ code: 'OAUTH_ACCOUNT_EXISTS', statusCode: 409 });

    expect(deps.users.users).toHaveLength(1);
    expect(deps.users.users[0].provider).toBe('github');
    expect(deps.users.users[0].googleId).toBeUndefined();
  });

  it('rejects a provider email that the provider has not verified', async () => {
    await deps.users.create({
      username: 'localuser',
      email: 'local@example.com',
      password: 'hashed-password',
      isVerified: true
    });

    await expect(
      findOrCreateOAuthUser(
        {
          provider: 'google',
          profileId: 'google-123',
          email: 'local@example.com',
          isEmailVerified: false
        },
        depsWithAudit()
      )
    ).rejects.toMatchObject({ code: 'EMAIL_NOT_VERIFIED', statusCode: 400 });

    expect(deps.users.users).toHaveLength(1);
    expect(deps.users.users[0]).toMatchObject({ provider: 'local' });
    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        action: 'oauth_login',
        status: 'failure',
        provider: 'google',
        metadata: { reason: 'OAuth provider did not return a verified email' }
      })
    ]);
  });

  it('rejects a new account with a missing or synthetic provider address', async () => {
    for (const [email, isEmailVerified] of [
      [undefined, true],
      ['github-9@github.oauth', true],
      ['github-9@google.oauth', true],
      ['real@example.com', false]
    ] as const) {
      await expect(
        findOrCreateOAuthUser(
          {
            provider: 'github',
            profileId: 'github-9',
            email,
            displayName: 'Display Name!',
            isEmailVerified
          },
          depsWithAudit()
        )
      ).rejects.toMatchObject({ code: 'EMAIL_NOT_VERIFIED', statusCode: 400 });
    }

    expect(deps.users.users).toHaveLength(0);
  });

  it('creates a verified user when the provider has verified a real address', async () => {
    const result = await findOrCreateOAuthUser(
      {
        provider: 'github',
        profileId: 'github-9',
        email: '  Real@Example.COM ',
        displayName: 'Display Name!',
        avatar: 'https://avatar',
        isEmailVerified: true
      },
      depsWithAudit()
    );

    expect(result.username).toBe('displayname');
    expect(result.email).toBe('real@example.com');
    expect(result.provider).toBe('github');
    expect(result.githubId).toBe('github-9');
    expect(result.isVerified).toBe(true);
    expect(result.avatar).toBe('https://avatar');
    expect('password' in result).toBe(false);
    // The placeholder credential must be a bcrypt hash, never plaintext.
    const stored = deps.users.users[0];
    expect(stored.password).toMatch(/^\$2[aby]\$\d{2}\$/);
    expect(stored.password).not.toBe('');
    expect(deps.audit.logs).toHaveLength(0);
  });

  it('appends a random suffix when the sanitized username is taken', async () => {
    await deps.users.create({
      username: 'displayname',
      email: 'taken@example.com',
      password: 'hashed-password',
      isVerified: true
    });

    const result = await findOrCreateOAuthUser(
      {
        provider: 'github',
        profileId: 'github-9',
        email: 'new@example.com',
        displayName: 'Display Name!',
        isEmailVerified: true
      },
      depsWithAudit()
    );

    expect(result.username).toMatch(/^displayname_[a-f0-9]{6}$/);
    expect(deps.users.users).toHaveLength(2);
  });

  it('falls back to a random username when nothing sanitizable remains', async () => {
    const result = await findOrCreateOAuthUser(
      {
        provider: 'github',
        profileId: 'github-9',
        email: '###@example.com',
        displayName: '@@@###',
        isEmailVerified: true
      },
      depsWithAudit()
    );

    expect(result.username).toMatch(/^user_[a-f0-9]{8}$/);
  });

  it('strips leading and trailing punctuation from the sanitized username', async () => {
    const result = await findOrCreateOAuthUser(
      {
        provider: 'github',
        profileId: 'github-9',
        email: 'edge@example.com',
        displayName: '._-Display Name-_.',
        isEmailVerified: true
      },
      depsWithAudit()
    );

    expect(result.username).toBe('displayname');
  });

  it('maps a uniqueness race to OAUTH_ACCOUNT_EXISTS and audits it', async () => {
    const createSpy = vi
      .spyOn(deps.users, 'create')
      .mockRejectedValue(new DuplicateKeyError('email'));

    try {
      await expect(
        findOrCreateOAuthUser(
          {
            provider: 'google',
            profileId: 'google-123',
            email: 'race@example.com',
            displayName: 'Race',
            isEmailVerified: true
          },
          depsWithAudit()
        )
      ).rejects.toMatchObject({ code: 'OAUTH_ACCOUNT_EXISTS', statusCode: 409 });
    } finally {
      createSpy.mockRestore();
    }

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        action: 'oauth_login',
        status: 'failure',
        provider: 'google',
        metadata: { reason: 'OAuth account or identity already exists' }
      })
    ]);
  });
});

// ---------------------------------------------------------------------------
// linkOAuthAccount
// ---------------------------------------------------------------------------
describe('linkOAuthAccount', () => {
  let deps = makeDeps();
  let userId: string;

  beforeEach(async () => {
    deps = makeDeps();
    const user = await deps.users.create({
      username: 'localuser',
      email: 'local@example.com',
      password: 'hashed-password',
      isVerified: true
    });
    userId = user.id;
  });

  const linkDeps = () => ({
    userDatabase: deps.users,
    refreshTokenDatabase: deps.tokens,
    email: deps.email,
    auditDatabase: deps.audit
  });

  it('adds the provider identity without changing the primary provider and revokes sessions', async () => {
    await deps.tokens.create({
      lookupId: 'lookup-1',
      token: 'hashed-refresh-token',
      user: userId,
      family: 'family-1',
      expiresAt: new Date(Date.now() + 60_000),
      consumed: false,
      tokenVersion: 0
    });

    const linked = await linkOAuthAccount(
      { userId, provider: 'google', profileId: 'google-123' },
      linkDeps(),
      { ip: '127.0.0.1', userAgent: 'test-agent' }
    );

    expect(linked).toMatchObject({
      id: userId,
      provider: 'local',
      googleId: 'google-123'
    });
    expect(deps.users.users[0].provider).toBe('local');
    expect(deps.users.users[0].googleId).toBe('google-123');
    expect(deps.users.users[0].tokenVersion).toBe(1);
    expect(deps.tokens.tokens).toHaveLength(0);
    expect(deps.email.oauthLinked).toEqual([{ to: 'local@example.com', provider: 'google' }]);
    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        user: userId,
        action: 'oauth_login',
        status: 'success',
        provider: 'google',
        metadata: { reason: 'Provider explicitly linked to authenticated account' }
      })
    ]);
  });

  it('can link a second provider to a social account without flipping provider', async () => {
    const user = deps.users.users[0];
    user.provider = 'github';
    user.githubId = 'github-1';

    const linked = await linkOAuthAccount(
      { userId, provider: 'google', profileId: 'google-123' },
      linkDeps()
    );

    expect(linked.provider).toBe('github');
    expect(linked.githubId).toBe('github-1');
    expect(linked.googleId).toBe('google-123');
    expect(user.tokenVersion).toBe(1);
  });

  it('is idempotent when the same provider identity is already linked', async () => {
    const user = deps.users.users[0];
    user.googleId = 'google-123';

    const linked = await linkOAuthAccount(
      { userId, provider: 'google', profileId: 'google-123' },
      linkDeps()
    );

    expect(linked.googleId).toBe('google-123');
    expect(user.tokenVersion).toBe(0);
    expect(deps.tokens.tokens).toHaveLength(0);
    expect(deps.email.oauthLinked).toHaveLength(0);
    expect(deps.audit.logs).toHaveLength(0);
  });

  it('rejects replacing a different identity for the same provider', async () => {
    const user = deps.users.users[0];
    user.googleId = 'existing-google';

    await expect(
      linkOAuthAccount({ userId, provider: 'google', profileId: 'google-123' }, linkDeps())
    ).rejects.toMatchObject({ code: 'OAUTH_LINK_INVALID', statusCode: 409 });

    expect(user.googleId).toBe('existing-google');
    expect(user.tokenVersion).toBe(0);
  });

  it('rejects a provider identity already linked to another account', async () => {
    await deps.users.create({
      username: 'otheruser',
      email: 'other@example.com',
      password: 'hashed-password',
      isVerified: true,
      provider: 'google',
      googleId: 'google-123'
    });

    await expect(
      linkOAuthAccount({ userId, provider: 'google', profileId: 'google-123' }, linkDeps())
    ).rejects.toMatchObject({ code: 'OAUTH_LINK_INVALID', statusCode: 409 });

    expect(deps.users.users.find((u) => u.id === userId)!.googleId).toBeUndefined();
  });

  it('maps a uniqueness race to OAUTH_LINK_INVALID', async () => {
    const spy = vi
      .spyOn(deps.users, 'findOneAndUpdate')
      .mockRejectedValueOnce(new DuplicateKeyError('googleId'));

    try {
      await expect(
        linkOAuthAccount({ userId, provider: 'google', profileId: 'google-123' }, linkDeps())
      ).rejects.toMatchObject({ code: 'OAUTH_LINK_INVALID', statusCode: 409 });
    } finally {
      spy.mockRestore();
    }
  });

  it('throws SESSION_CHANGED when the user changes while linking', async () => {
    const spy = vi.spyOn(deps.users, 'findOneAndUpdate').mockResolvedValueOnce(null);

    try {
      await expect(
        linkOAuthAccount({ userId, provider: 'google', profileId: 'google-123' }, linkDeps())
      ).rejects.toMatchObject({ code: 'SESSION_CHANGED', statusCode: 401 });
    } finally {
      spy.mockRestore();
    }
  });

  it('throws USER_NOT_FOUND when the authenticated user no longer exists', async () => {
    await expect(
      linkOAuthAccount(
        { userId: 'missing-user', provider: 'google', profileId: 'google-123' },
        linkDeps()
      )
    ).rejects.toMatchObject({ code: 'USER_NOT_FOUND', statusCode: 404 });
  });

  it('does not fail the link when token cleanup or notification fails', async () => {
    const deleteSpy = vi
      .spyOn(deps.tokens, 'deleteMany')
      .mockRejectedValueOnce(new Error('token store down'));
    const emailSpy = vi
      .spyOn(deps.email, 'sendOAuthAccountLinked')
      .mockRejectedValueOnce(new Error('SMTP down for local@example.com'));
    const errors: unknown[][] = [];

    try {
      const linked = await linkOAuthAccount(
        { userId, provider: 'google', profileId: 'google-123' },
        {
          ...linkDeps(),
          logger: { error: (...args: unknown[]) => errors.push(args) }
        },
        { requestId: 'req-link' }
      );

      expect(linked.googleId).toBe('google-123');
      expect('password' in linked).toBe(false);
      expect(deps.users.users[0].tokenVersion).toBe(1);
      await vi.waitFor(() => {
        expect(errors).toEqual([
          [
            'OAuth link notification error:',
            expect.objectContaining({
              name: 'Error',
              message: 'SMTP down for [redacted-email]',
              requestId: 'req-link'
            })
          ]
        ]);
      });
    } finally {
      deleteSpy.mockRestore();
      emailSpy.mockRestore();
    }
  });
});
