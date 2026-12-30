import { describe, it, expect, beforeEach, vi } from 'vitest';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import {
  register,
  login,
  logout,
  refresh,
  verifyEmail,
  resendVerification,
  forgotPassword,
  resetPassword
} from './auth.service.js';
import { AuthError } from '../errors/auth-error.js';
import { DuplicateKeyError } from '../errors/duplicate-key-error.js';
import {
  hashToken,
  parseToken,
  parseTokenLookupId,
  verifyRawToken
} from '../helpers/auth.helper.js';
import { makeDeps, TEST_JWT_SECRET } from '../__tests__/fakes.js';
import { hashAuditIdentifier } from '../helpers/audit.helper.js';
import type { RegisterRequest } from '../types/auth.types.js';

const validInput: RegisterRequest = {
  username: 'johndoe',
  email: 'john@example.com',
  password: 'SecurePass1'
};

// ---------------------------------------------------------------------------
// register
// ---------------------------------------------------------------------------
describe('register', () => {
  let deps = makeDeps();

  beforeEach(() => {
    deps = makeDeps();
  });

  it('creates a user and sends a verification email', async () => {
    await register(validInput, { userDatabase: deps.users, email: deps.email });

    expect(deps.users.users).toHaveLength(1);
    expect(deps.users.users[0].username).toBe('johndoe');
    expect(deps.email.verifications).toHaveLength(1);
    expect(deps.email.verifications[0].to).toBe('john@example.com');
  });

  it('lowercases and trims the email before lookup and storage', async () => {
    await register(
      { ...validInput, email: '  John@Example.COM ' },
      { userDatabase: deps.users, email: deps.email }
    );

    const emailLookup = deps.users.findOneCalls.find((filter) => filter.email !== undefined);
    expect(emailLookup?.email).toBe('john@example.com');
    expect(deps.users.users[0].email).toBe('john@example.com');
  });

  it('stores a bcrypt hash, never the plain password', async () => {
    await register(validInput, { userDatabase: deps.users, email: deps.email });

    const stored = deps.users.users[0].password;
    expect(stored).not.toBe(validInput.password);
    expect(await bcrypt.compare(validInput.password, stored)).toBe(true);
  });

  it('emails the raw token and stores only a bcrypt hash with its lookup id', async () => {
    await register(validInput, { userDatabase: deps.users, email: deps.email });

    const { rawToken } = deps.email.verifications[0];
    const stored = deps.users.users[0];

    expect(rawToken).toMatch(/^[a-f0-9]{32}\.[a-f0-9]{64}$/);
    expect(stored.verificationToken).not.toBe(rawToken);
    expect(stored.verificationToken).toMatch(/^\$2[aby]\$/);
    expect(await verifyRawToken(rawToken, stored.verificationToken!)).toBe(true);
    expect(stored.verificationTokenLookup).toBe(parseTokenLookupId(rawToken));
  });

  it('sets the verification token to expire in about 24 hours', async () => {
    const before = Date.now();
    await register(validInput, { userDatabase: deps.users, email: deps.email });
    const after = Date.now();

    const expires = deps.users.users[0].verificationTokenExpires!.getTime();
    const day = 24 * 60 * 60 * 1000;
    expect(expires).toBeGreaterThanOrEqual(before + day);
    expect(expires).toBeLessThanOrEqual(after + day);
  });

  it('passes optional profile fields through', async () => {
    await register(
      { ...validInput, bio: 'Full-stack dev', phoneNumber: '1234567890', gender: 'male' },
      { userDatabase: deps.users, email: deps.email }
    );

    expect(deps.users.users[0]).toMatchObject({
      bio: 'Full-stack dev',
      phoneNumber: '1234567890',
      gender: 'male'
    });
  });

  it('returns a neutral success and does not create a duplicate when the user already exists', async () => {
    await register(validInput, { userDatabase: deps.users, email: deps.email });
    deps.email.verifications.length = 0;

    await expect(
      register(validInput, {
        userDatabase: deps.users,
        email: deps.email,
        auditDatabase: deps.audit
      })
    ).resolves.toBeUndefined();

    expect(deps.users.users).toHaveLength(1);
    expect(deps.email.verifications).toHaveLength(0);
    expect(deps.email.accountExists).toEqual([expect.objectContaining({ to: 'john@example.com' })]);
    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        action: 'register',
        status: 'failure',
        metadata: {
          reason: 'User already exists',
          emailHash: hashAuditIdentifier('john@example.com'),
          usernameHash: hashAuditIdentifier('johndoe')
        }
      })
    ]);
  });

  it('treats a duplicate username with a different email as existing', async () => {
    await register(validInput, { userDatabase: deps.users, email: deps.email });

    await expect(
      register(
        { ...validInput, email: 'other@example.com' },
        { userDatabase: deps.users, email: deps.email }
      )
    ).resolves.toBeUndefined();
    expect(deps.users.users).toHaveLength(1);
    expect(deps.email.accountExists).toEqual([
      expect.objectContaining({ to: 'other@example.com' })
    ]);
  });

  it('throws an AuthError instance for invalid registration input', async () => {
    await expect(
      register(
        { ...validInput, email: { $ne: null } as unknown as string },
        { userDatabase: deps.users, email: deps.email }
      )
    ).rejects.toBeInstanceOf(AuthError);
    expect(deps.users.users).toHaveLength(0);
  });

  it('throws USER_CREATION_FAILED when the adapter returns nothing', async () => {
    deps.users.createFails = true;

    await expect(
      register(validInput, { userDatabase: deps.users, email: deps.email })
    ).rejects.toMatchObject({
      code: 'USER_CREATION_FAILED',
      statusCode: 500
    });
    expect(deps.email.verifications).toHaveLength(0);
  });

  it('handles a unique-index race lost after the pre-check neutrally', async () => {
    const createSpy = vi
      .spyOn(deps.users, 'create')
      .mockRejectedValue(new DuplicateKeyError('email'));

    try {
      await expect(
        register(validInput, {
          userDatabase: deps.users,
          email: deps.email,
          auditDatabase: deps.audit
        })
      ).resolves.toBeUndefined();
    } finally {
      createSpy.mockRestore();
    }

    expect(deps.users.users).toHaveLength(0);
    expect(deps.email.verifications).toHaveLength(0);
    expect(deps.email.accountExists).toEqual([expect.objectContaining({ to: 'john@example.com' })]);
    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        action: 'register',
        status: 'failure',
        metadata: {
          reason: 'User already exists',
          emailHash: hashAuditIdentifier('john@example.com'),
          usernameHash: hashAuditIdentifier('johndoe')
        }
      })
    ]);
  });

  it('stores verification send time and unverified-account expiry on registration', async () => {
    const before = Date.now();
    await register(validInput, { userDatabase: deps.users, email: deps.email });
    const after = Date.now();
    const stored = deps.users.users[0];
    const sevenDays = 7 * 24 * 60 * 60 * 1000;

    expect(stored.verificationSentAt).toBeInstanceOf(Date);
    expect(stored.verificationSentAt!.getTime()).toBeGreaterThanOrEqual(before);
    expect(stored.verificationSentAt!.getTime()).toBeLessThanOrEqual(after);
    expect(stored.unverifiedExpiresAt).toBeInstanceOf(Date);
    expect(stored.unverifiedExpiresAt!.getTime()).toBeGreaterThanOrEqual(before + sevenDays);
    expect(stored.unverifiedExpiresAt!.getTime()).toBeLessThanOrEqual(after + sevenDays);
    expect(stored.tokenVersion).toBe(0);
  });

  it('keeps the pending account and clears the send cooldown when the email fails', async () => {
    deps.email.verificationFails = true;

    await expect(
      register(validInput, {
        userDatabase: deps.users,
        email: deps.email,
        auditDatabase: deps.audit
      })
    ).resolves.toBeUndefined();

    await vi.waitFor(() => {
      expect(deps.users.users).toHaveLength(1);
      expect(deps.users.users[0]).toMatchObject({
        email: 'john@example.com',
        isVerified: false,
        verificationSentAt: null
      });
      expect(deps.audit.logs).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            user: deps.users.users[0].id,
            action: 'register',
            status: 'success'
          }),
          expect.objectContaining({
            user: deps.users.users[0].id,
            action: 'register',
            status: 'failure',
            metadata: {
              reason: 'Failed to send verification email',
              emailHash: hashAuditIdentifier('john@example.com')
            }
          })
        ])
      );
    });
    expect(deps.users.deletedCalls).toEqual([]);

    // The pending registration remains recoverable via resend-verification.
    deps.email.verificationFails = false;
    await resendVerification(
      { email: 'john@example.com' },
      { userDatabase: deps.users, email: deps.email },
      {},
      { verificationResendCooldownMs: 60_000 }
    );
    await vi.waitFor(() => {
      expect(deps.email.verifications).toHaveLength(1);
    });
  });

  it('reclaims an expired unverified account instead of blocking the address forever', async () => {
    await register(validInput, { userDatabase: deps.users, email: deps.email });
    const original = deps.users.users[0];
    original.unverifiedExpiresAt = new Date(Date.now() - 1000);

    await register(
      { ...validInput, username: 'reclaimed', password: 'AnotherPass1' },
      { userDatabase: deps.users, email: deps.email }
    );

    expect(deps.users.users).toHaveLength(1);
    const reclaimed = deps.users.users[0];
    expect(reclaimed.id).toBe(original.id);
    expect(reclaimed).toMatchObject({
      username: 'reclaimed',
      email: 'john@example.com',
      isVerified: false,
      tokenVersion: 0
    });
    expect(await bcrypt.compare('AnotherPass1', reclaimed.password)).toBe(true);
    expect(deps.email.verifications).toHaveLength(2);
    expect(reclaimed.unverifiedExpiresAt!.getTime()).toBeGreaterThan(Date.now());
  });

  it('does not reclaim an unverified account before its expiry, or a verified account', async () => {
    await register(validInput, { userDatabase: deps.users, email: deps.email });
    const user = deps.users.users[0];
    user.unverifiedExpiresAt = new Date(Date.now() + 60_000);

    await expect(
      register(validInput, { userDatabase: deps.users, email: deps.email })
    ).resolves.toBeUndefined();
    expect(deps.users.users).toHaveLength(1);

    user.isVerified = true;
    user.unverifiedExpiresAt = new Date(Date.now() - 60_000);
    await expect(
      register(validInput, { userDatabase: deps.users, email: deps.email })
    ).resolves.toBeUndefined();
    expect(deps.users.users).toHaveLength(1);
    expect(deps.email.accountExists).toHaveLength(2);
  });

  it('reclaims an expired username reservation when the email is new', async () => {
    await register(validInput, { userDatabase: deps.users, email: deps.email });
    deps.users.users[0].unverifiedExpiresAt = new Date(Date.now() - 1000);

    await register(
      { ...validInput, email: 'new@example.com' },
      { userDatabase: deps.users, email: deps.email }
    );

    expect(deps.users.users).toHaveLength(1);
    expect(deps.users.users[0]).toMatchObject({
      username: 'johndoe',
      email: 'new@example.com',
      isVerified: false
    });
  });

  it('logs a successful registration audit event', async () => {
    await register(validInput, {
      userDatabase: deps.users,
      email: deps.email,
      auditDatabase: deps.audit
    });

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        user: '1',
        action: 'register',
        status: 'success'
      })
    ]);
  });
});

// ---------------------------------------------------------------------------
// login
// ---------------------------------------------------------------------------
describe('login', () => {
  let deps = makeDeps();
  let userId: string;
  const password = 'SecurePass1';

  beforeEach(async () => {
    deps = makeDeps();
    const user = await deps.users.create({
      username: 'testuser',
      email: 'test@example.com',
      password: await bcrypt.hash(password, 10),
      bio: 'A short bio',
      phoneNumber: '1234567890',
      gender: 'male',
      isVerified: true
    });
    userId = user.id;
  });

  const loginDeps = () => ({
    userDatabase: deps.users,
    refreshTokenDatabase: deps.tokens,
    auditDatabase: deps.audit
  });

  it('logs in with email and returns tokens plus the user without a password', async () => {
    const result = await login({ email: 'test@example.com', password }, loginDeps(), {
      jwtSecret: TEST_JWT_SECRET
    });

    expect(result.user).toMatchObject({
      id: userId,
      username: 'testuser',
      email: 'test@example.com'
    });
    expect('password' in result.user).toBe(false);
    expect(result.refreshToken).toMatch(/^[a-f0-9]{32}\.[a-f0-9]{64}$/);

    const decoded = JSON.parse(Buffer.from(result.accessToken.split('.')[1], 'base64').toString());
    expect(decoded).toMatchObject({
      id: userId,
      email: 'test@example.com',
      username: 'testuser',
      tokenType: 'access',
      tokenVersion: 0
    });
  });

  it('stores the refresh token as a bcrypt hash with its lookup id and marks it unconsumed', async () => {
    const result = await login({ email: 'test@example.com', password }, loginDeps(), {
      jwtSecret: TEST_JWT_SECRET
    });

    expect(deps.tokens.tokens).toHaveLength(1);
    expect(deps.tokens.tokens[0].token).toMatch(/^\$2[aby]\$/);
    expect(deps.tokens.tokens[0].token).not.toBe(result.refreshToken);
    expect(await verifyRawToken(result.refreshToken, deps.tokens.tokens[0].token)).toBe(true);
    expect(deps.tokens.tokens[0].lookupId).toBe(parseTokenLookupId(result.refreshToken));
    expect(deps.tokens.tokens[0].consumed).toBe(false);
    expect(deps.tokens.tokens[0].user).toBe(userId);
    expect(deps.tokens.tokens[0].expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(deps.tokens.tokens[0].tokenVersion).toBe(0);
  });

  it('logs in with username', async () => {
    const result = await login({ username: 'testuser', password }, loginDeps(), {
      jwtSecret: TEST_JWT_SECRET
    });
    expect(result.user.username).toBe('testuser');
  });

  it('matches the email case-insensitively and trimmed', async () => {
    const result = await login({ email: '  TEST@Example.COM ', password }, loginDeps(), {
      jwtSecret: TEST_JWT_SECRET
    });
    expect(result.user.email).toBe('test@example.com');
  });

  it('throws INVALID_CREDENTIALS for an unknown user and audits the failure', async () => {
    await expect(
      login({ email: 'ghost@example.com', password }, loginDeps(), { jwtSecret: TEST_JWT_SECRET })
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', statusCode: 401 });

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        action: 'login',
        status: 'failure',
        user: null,
        metadata: {
          reason: 'Invalid credentials',
          identifierHash: hashAuditIdentifier('ghost@example.com')
        }
      })
    ]);
  });

  it('throws EMAIL_NOT_VERIFIED for an unverified account and audits the failure', async () => {
    await deps.users.create({
      username: 'unverified',
      email: 'unverified@example.com',
      password: await bcrypt.hash(password, 10),
      isVerified: false
    });

    await expect(
      login({ email: 'unverified@example.com', password }, loginDeps(), {
        jwtSecret: TEST_JWT_SECRET
      })
    ).rejects.toMatchObject({ code: 'EMAIL_NOT_VERIFIED', statusCode: 401 });

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        action: 'login',
        status: 'failure',
        metadata: { reason: 'Email not verified' }
      })
    ]);
  });

  it('throws INVALID_LOGIN_METHOD for a non-local account and audits the failure', async () => {
    await deps.users.create({
      username: 'googleuser',
      email: 'google@example.com',
      password: await bcrypt.hash(password, 10),
      isVerified: true,
      provider: 'google',
      googleId: 'google123'
    });

    await expect(
      login({ email: 'google@example.com', password }, loginDeps(), { jwtSecret: TEST_JWT_SECRET })
    ).rejects.toMatchObject({ code: 'INVALID_LOGIN_METHOD', statusCode: 400 });

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        action: 'login',
        status: 'failure',
        metadata: { reason: 'Account uses google login', provider: 'google' }
      })
    ]);
  });

  it('increments loginAttempts on a wrong password and audits the failure', async () => {
    await expect(
      login({ email: 'test@example.com', password: 'WrongPass1' }, loginDeps(), {
        jwtSecret: TEST_JWT_SECRET
      })
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', statusCode: 401 });

    expect(deps.users.users.find((u) => u.id === userId)!.loginAttempts).toBe(1);
    expect(deps.tokens.tokens).toHaveLength(0);
    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        user: userId,
        action: 'login',
        status: 'failure',
        metadata: {
          reason: 'Invalid credentials',
          loginAttempts: 1,
          identifierHash: hashAuditIdentifier('test@example.com')
        }
      })
    ]);
  });

  it('locks the account after 5 failed attempts', async () => {
    for (let i = 0; i < 5; i++) {
      await expect(
        login({ email: 'test@example.com', password: 'WrongPass1' }, loginDeps(), {
          jwtSecret: TEST_JWT_SECRET
        })
      ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS' });
    }

    const user = deps.users.users.find((u) => u.id === userId)!;
    expect(user.loginAttempts).toBe(5);
    expect(user.lockoutUntil).not.toBeNull();
    expect(user.lockoutUntil!.getTime()).toBeGreaterThan(Date.now());
  });

  it('keeps a wrong password generic while locked and lets the correct password clear the lock', async () => {
    for (let i = 0; i < 5; i++) {
      await login({ email: 'test@example.com', password: 'WrongPass1' }, loginDeps(), {
        jwtSecret: TEST_JWT_SECRET
      }).catch(() => {});
    }
    const lockedUntil = deps.users.users.find((u) => u.id === userId)!.lockoutUntil!.getTime();

    await expect(
      login({ email: 'test@example.com', password: 'WrongPass1' }, loginDeps(), {
        jwtSecret: TEST_JWT_SECRET
      })
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', statusCode: 401 });
    expect(deps.users.users.find((u) => u.id === userId)!.lockoutUntil!.getTime()).toBe(
      lockedUntil
    );

    const result = await login({ email: 'test@example.com', password }, loginDeps(), {
      jwtSecret: TEST_JWT_SECRET
    });
    expect(result.user.id).toBe(userId);
    const unlocked = deps.users.users.find((u) => u.id === userId)!;
    expect(unlocked.lockoutUntil).toBeNull();
    expect(unlocked.loginAttempts).toBe(0);
  });

  it('does not disclose provider or verification state when the password is wrong', async () => {
    await deps.users.create({
      username: 'googleuser',
      email: 'google@example.com',
      password: await bcrypt.hash(password, 10),
      isVerified: true,
      provider: 'google',
      googleId: 'google123'
    });
    await deps.users.create({
      username: 'unverified',
      email: 'unverified@example.com',
      password: await bcrypt.hash(password, 10),
      isVerified: false
    });

    for (const email of ['test@example.com', 'google@example.com', 'unverified@example.com']) {
      await expect(
        login({ email, password: 'WrongPass1' }, loginDeps(), { jwtSecret: TEST_JWT_SECRET })
      ).rejects.toMatchObject({
        code: 'INVALID_CREDENTIALS',
        statusCode: 401,
        message: 'Invalid Credentials'
      });
    }
  });

  it('treats an expired unverified account like an unknown account', async () => {
    await deps.users.create({
      username: 'stale',
      email: 'stale@example.com',
      password: await bcrypt.hash(password, 10),
      isVerified: false,
      unverifiedExpiresAt: new Date(Date.now() - 60_000)
    });

    await expect(
      login({ email: 'stale@example.com', password }, loginDeps(), {
        jwtSecret: TEST_JWT_SECRET
      })
    ).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      statusCode: 401,
      message: 'Invalid Credentials'
    });

    expect(deps.tokens.tokens).toHaveLength(0);
  });

  it('allows login after the lock duration expires', async () => {
    for (let i = 0; i < 5; i++) {
      await login({ email: 'test@example.com', password: 'WrongPass1' }, loginDeps(), {
        jwtSecret: TEST_JWT_SECRET
      }).catch(() => {});
    }
    const user = deps.users.users.find((u) => u.id === userId)!;
    user.lockoutUntil = new Date(Date.now() - 1000);

    const result = await login({ email: 'test@example.com', password }, loginDeps(), {
      jwtSecret: TEST_JWT_SECRET
    });
    expect(result.user.id).toBe(userId);
  });

  it('resets loginAttempts and lockout on a successful login', async () => {
    await login({ email: 'test@example.com', password: 'WrongPass1' }, loginDeps(), {
      jwtSecret: TEST_JWT_SECRET
    }).catch(() => {});
    await login({ email: 'test@example.com', password: 'WrongPass1' }, loginDeps(), {
      jwtSecret: TEST_JWT_SECRET
    }).catch(() => {});

    await login(
      { email: 'test@example.com', password },
      loginDeps(),
      { jwtSecret: TEST_JWT_SECRET },
      { ip: '127.0.0.1' }
    );

    const user = deps.users.users.find((u) => u.id === userId)!;
    expect(user.loginAttempts).toBe(0);
    expect(user.lockoutUntil).toBeNull();
    expect(user.lastLogin).toBeInstanceOf(Date);
    expect(user.lastIp).toBe('127.0.0.1');
  });

  it('audits a successful login', async () => {
    await login(
      { email: 'test@example.com', password },
      { ...loginDeps(), auditDatabase: deps.audit },
      { jwtSecret: TEST_JWT_SECRET }
    );

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({ user: userId, action: 'login', status: 'success' })
    ]);
  });

  it('maps a duplicate-key error to DUPLICATE_KEY and audits it under the login action', async () => {
    const updateSpy = vi
      .spyOn(deps.users, 'update')
      .mockRejectedValueOnce(new DuplicateKeyError('email'));

    try {
      await expect(
        login({ email: 'test@example.com', password }, loginDeps(), {
          jwtSecret: TEST_JWT_SECRET
        })
      ).rejects.toMatchObject({
        code: 'DUPLICATE_KEY',
        statusCode: 400,
        message: 'email is already taken'
      });
    } finally {
      updateSpy.mockRestore();
    }

    await vi.waitFor(() => {
      expect(deps.audit.logs).toEqual([
        expect.objectContaining({
          user: userId,
          action: 'login',
          status: 'failure',
          metadata: { reason: 'email is already taken' }
        })
      ]);
    });
  });

  it('throws REFRESH_TOKEN_CREATION_FAILED when the token cannot be created', async () => {
    deps.tokens.createFails = true;

    await expect(
      login({ email: 'test@example.com', password }, loginDeps(), { jwtSecret: TEST_JWT_SECRET })
    ).rejects.toMatchObject({ code: 'REFRESH_TOKEN_CREATION_FAILED', statusCode: 500 });
  });
});

// ---------------------------------------------------------------------------
// logout
// ---------------------------------------------------------------------------
describe('logout', () => {
  it('deletes the whole token family presented by the refresh cookie and audits the success', async () => {
    const deps = makeDeps();
    const family = crypto.randomUUID();
    const lookupId = crypto.randomBytes(16).toString('hex');
    const rawToken = `${lookupId}.${crypto.randomBytes(40).toString('hex')}`;
    const siblingLookupId = crypto.randomBytes(16).toString('hex');
    await deps.tokens.create({
      lookupId,
      token: await hashToken(parseToken(rawToken)!.secret),
      user: 'user-1',
      family,
      expiresAt: new Date(Date.now() + 60_000),
      consumed: false,
      tokenVersion: 0
    });
    await deps.tokens.create({
      lookupId: siblingLookupId,
      token: await hashToken('sibling-secret'),
      user: 'user-1',
      family,
      expiresAt: new Date(Date.now() + 60_000),
      consumed: false,
      tokenVersion: 0
    });
    await deps.tokens.create({
      lookupId: crypto.randomBytes(16).toString('hex'),
      token: await hashToken('other-family-secret'),
      user: 'user-2',
      family: crypto.randomUUID(),
      expiresAt: new Date(Date.now() + 60_000),
      consumed: false,
      tokenVersion: 0
    });

    await logout(
      { rawToken, ip: '127.0.0.1', userAgent: 'test-agent' },
      { refreshTokenDatabase: deps.tokens, auditDatabase: deps.audit }
    );

    expect(deps.tokens.tokens).toHaveLength(1);
    expect(deps.tokens.tokens[0].user).toBe('user-2');
    expect(deps.audit.logs).toEqual([
      expect.objectContaining({ user: 'user-1', action: 'logout', status: 'success' })
    ]);
  });

  it('succeeds idempotently when no token is present', async () => {
    const deps = makeDeps();

    // Logout is idempotent: no cookie simply means nothing to delete, so the
    // call resolves instead of throwing (matching the legacy silent 200).
    await logout(
      { rawToken: '' },
      { refreshTokenDatabase: deps.tokens, auditDatabase: deps.audit }
    );

    expect(deps.tokens.tokens).toHaveLength(0);
    expect(deps.audit.logs).toEqual([
      expect.objectContaining({ user: null, action: 'logout', status: 'success' })
    ]);
  });

  it('does not revoke a token when the presented secret does not match', async () => {
    const deps = makeDeps();
    const lookupId = crypto.randomBytes(16).toString('hex');
    await deps.tokens.create({
      lookupId,
      token: await hashToken('the-real-secret'),
      user: 'user-1',
      family: crypto.randomUUID(),
      expiresAt: new Date(Date.now() + 60_000),
      consumed: false,
      tokenVersion: 0
    });

    await logout(
      { rawToken: `${lookupId}.wrong-secret` },
      { refreshTokenDatabase: deps.tokens, auditDatabase: deps.audit }
    );

    expect(deps.tokens.tokens).toHaveLength(1);
    expect(deps.audit.logs).toEqual([
      expect.objectContaining({ user: null, action: 'logout', status: 'success' })
    ]);
  });
});

// ---------------------------------------------------------------------------
// refresh
// ---------------------------------------------------------------------------
describe('refresh', () => {
  const lookupId = crypto.randomBytes(16).toString('hex');
  const rawToken = `${lookupId}.${crypto.randomBytes(40).toString('hex')}`;
  const family = crypto.randomUUID();
  let deps = makeDeps();
  let userId: string;

  beforeEach(async () => {
    deps = makeDeps();
    const user = await deps.users.create({
      username: 'refreshuser',
      email: 'refresh@example.com',
      password: 'hashed-password',
      isVerified: true
    });
    userId = user.id;
  });

  const refreshDeps = () => ({
    refreshTokenDatabase: deps.tokens,
    userDatabase: deps.users,
    auditDatabase: deps.audit
  });

  const seedToken = async (
    overrides: Partial<{ expiresAt: Date; consumed: boolean; tokenVersion: number }> = {}
  ) => {
    await deps.tokens.create({
      lookupId,
      token: await hashToken(parseToken(rawToken)!.secret),
      user: userId,
      family,
      expiresAt: overrides.expiresAt ?? new Date(Date.now() + 60_000),
      consumed: overrides.consumed ?? false,
      tokenVersion: overrides.tokenVersion ?? 0
    });
  };

  it('throws MISSING_TOKEN with 401 and audits the failure when no token is given', async () => {
    await expect(
      refresh({ rawToken: '' }, refreshDeps(), { jwtSecret: TEST_JWT_SECRET })
    ).rejects.toMatchObject({ code: 'MISSING_TOKEN', statusCode: 401 });

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        action: 'token_refresh',
        status: 'failure',
        metadata: { reason: 'Refresh token not found' }
      })
    ]);
  });

  it('throws REFRESH_TOKEN_NOT_FOUND for an unknown token and audits the failure', async () => {
    await expect(
      refresh({ rawToken }, refreshDeps(), { jwtSecret: TEST_JWT_SECRET })
    ).rejects.toMatchObject({ code: 'REFRESH_TOKEN_NOT_FOUND', statusCode: 401 });

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        action: 'token_refresh',
        status: 'failure',
        metadata: { reason: 'Invalid or already consumed refresh token' }
      })
    ]);
  });

  it('rotates the refresh token: consumes the old one and issues a successor in the same family', async () => {
    await seedToken();

    const result = await refresh({ rawToken }, refreshDeps(), { jwtSecret: TEST_JWT_SECRET });

    expect(result.refreshToken).not.toBe(rawToken);
    const active = deps.tokens.tokens.filter((t) => !t.consumed);
    expect(active).toHaveLength(1);
    expect(await verifyRawToken(result.refreshToken, active[0].token)).toBe(true);
    expect(active[0].lookupId).toBe(parseTokenLookupId(result.refreshToken));
    expect(active[0].family).toBe(family);
    expect(active[0].expiresAt.getTime()).toBeGreaterThan(Date.now());
    expect(deps.tokens.tokens.find((t) => t.lookupId === lookupId)!.consumed).toBe(true);

    const decoded = JSON.parse(Buffer.from(result.accessToken.split('.')[1], 'base64').toString());
    expect(decoded).toMatchObject({ id: userId, tokenType: 'access' });
  });

  it('audits a successful refresh', async () => {
    await seedToken();

    await refresh({ rawToken }, refreshDeps(), { jwtSecret: TEST_JWT_SECRET });

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({ user: userId, action: 'token_refresh', status: 'success' })
    ]);
  });

  it('returns the same successor idempotently when a token is replayed inside the grace window', async () => {
    await seedToken();
    const first = await refresh({ rawToken }, refreshDeps(), { jwtSecret: TEST_JWT_SECRET });

    const replay = await refresh({ rawToken }, refreshDeps(), { jwtSecret: TEST_JWT_SECRET });

    expect(replay.refreshToken).toBe(first.refreshToken);
    expect(deps.tokens.tokens.filter((t) => !t.consumed)).toHaveLength(1);
    expect(deps.tokens.tokens).toHaveLength(2);
  });

  it('detects reuse of a consumed token outside the grace window and revokes the whole family', async () => {
    await seedToken();
    await refresh({ rawToken }, refreshDeps(), {
      jwtSecret: TEST_JWT_SECRET,
      refreshRotationGraceMs: 0
    });
    expect(deps.tokens.tokens).toHaveLength(2); // consumed predecessor + successor

    await expect(
      refresh({ rawToken }, refreshDeps(), {
        jwtSecret: TEST_JWT_SECRET,
        refreshRotationGraceMs: 0
      })
    ).rejects.toMatchObject({ code: 'REFRESH_TOKEN_REUSE_DETECTED', statusCode: 401 });

    expect(deps.tokens.tokens).toHaveLength(0);
    expect(deps.audit.logs.at(-1)).toEqual(
      expect.objectContaining({
        user: userId,
        action: 'token_refresh',
        status: 'failure',
        metadata: { reason: 'Refresh token reuse detected' }
      })
    );
  });

  it('throws REFRESH_TOKEN_EXPIRED and audits the failure', async () => {
    await seedToken({ expiresAt: new Date(Date.now() - 1000) });

    await expect(
      refresh({ rawToken }, refreshDeps(), { jwtSecret: TEST_JWT_SECRET })
    ).rejects.toMatchObject({ code: 'REFRESH_TOKEN_EXPIRED', statusCode: 401 });

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        user: userId,
        action: 'token_refresh',
        status: 'failure',
        metadata: { reason: 'Refresh token expired' }
      })
    ]);
  });

  it('throws UNEXPECTED_ERROR_OCCURRED and audits the failure when the user is gone', async () => {
    await seedToken();
    await deps.users.delete(userId);

    await expect(
      refresh({ rawToken }, refreshDeps(), { jwtSecret: TEST_JWT_SECRET })
    ).rejects.toMatchObject({ code: 'UNEXPECTED_ERROR_OCCURRED' });

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        action: 'token_refresh',
        status: 'failure',
        user: null,
        metadata: { reason: 'User not found' }
      })
    ]);
  });

  it('revokes a refresh token whose tokenVersion no longer matches the user', async () => {
    await seedToken({ tokenVersion: 0 });
    const user = deps.users.users.find((u) => u.id === userId)!;
    user.tokenVersion = 1;

    await expect(
      refresh({ rawToken }, refreshDeps(), { jwtSecret: TEST_JWT_SECRET })
    ).rejects.toMatchObject({ code: 'REFRESH_TOKEN_NOT_FOUND', statusCode: 401 });

    expect(deps.tokens.tokens).toHaveLength(0);
    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        user: userId,
        action: 'token_refresh',
        status: 'failure',
        metadata: { reason: 'Refresh token session version is no longer valid' }
      })
    ]);
  });

  it('detects a concurrent replay that removed the family after the successor was issued', async () => {
    await seedToken();

    const originalFindOne = deps.tokens.findOne.bind(deps.tokens);
    let findOneCalls = 0;
    const findOneSpy = vi.spyOn(deps.tokens, 'findOne').mockImplementation(async (filter) => {
      const found = await originalFindOne(filter);
      findOneCalls += 1;
      // Simulate a concurrent replay deleting the family between the
      // successor being issued and the predecessor re-check (second lookup).
      if (found && findOneCalls === 2) {
        const index = deps.tokens.tokens.findIndex((t) => t.token === found.token);
        if (index !== -1) deps.tokens.tokens.splice(index, 1);
        return null;
      }
      return found;
    });

    try {
      await expect(
        refresh({ rawToken }, refreshDeps(), { jwtSecret: TEST_JWT_SECRET })
      ).rejects.toMatchObject({ code: 'REFRESH_TOKEN_REUSE_DETECTED' });

      // The successor issued into the revoked family must be gone as well.
      expect(deps.tokens.tokens).toHaveLength(0);
    } finally {
      findOneSpy.mockRestore();
    }
  });
});

// ---------------------------------------------------------------------------
// verifyEmail
// ---------------------------------------------------------------------------
describe('verifyEmail', () => {
  const lookupId = crypto.randomBytes(16).toString('hex');
  const rawToken = `${lookupId}.${crypto.randomBytes(32).toString('hex')}`;
  let deps = makeDeps();

  beforeEach(() => {
    deps = makeDeps();
  });

  const seed = async (expiresAt: Date) => {
    await deps.users.create({
      username: 'verifyuser',
      email: 'verify@example.com',
      password: 'hashed-password',
      verificationToken: await hashToken(parseToken(rawToken)!.secret),
      verificationTokenExpires: expiresAt,
      verificationTokenLookup: lookupId,
      verificationSentAt: new Date(),
      unverifiedExpiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    });
  };

  it('verifies the email with a valid non-expired token and audits the success', async () => {
    await seed(new Date(Date.now() + 24 * 60 * 60 * 1000));

    const result = await verifyEmail(
      rawToken,
      { userDatabase: deps.users, auditDatabase: deps.audit },
      { ip: '127.0.0.1' }
    );

    expect(result.isVerified).toBe(true);
    const user = deps.users.users[0];
    expect(user.isVerified).toBe(true);
    // Retained so replays by the real user after a link scanner remain idempotent.
    expect(user.verificationToken).not.toBeNull();
    expect(user.verificationTokenExpires).toBeNull();
    expect(user.verificationTokenLookup).toBe(lookupId);
    expect(user.verificationSentAt).toBeNull();
    expect(user.unverifiedExpiresAt).toBeNull();

    const replay = await verifyEmail(
      rawToken,
      { userDatabase: deps.users, auditDatabase: deps.audit },
      { ip: '127.0.0.1' }
    );
    expect(replay.isVerified).toBe(true);

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({ user: user.id, action: 'email_verification', status: 'success' })
    ]);
  });

  it('throws INVALID_TOKEN and audits the failure for an unknown token', async () => {
    await expect(
      verifyEmail('nonexistent-token', { userDatabase: deps.users, auditDatabase: deps.audit })
    ).rejects.toMatchObject({ code: 'INVALID_TOKEN', statusCode: 400 });

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        action: 'email_verification',
        status: 'failure',
        metadata: { reason: 'Invalid or expired token' }
      })
    ]);
  });

  it('throws INVALID_TOKEN and audits the failure for an expired token', async () => {
    await seed(new Date(Date.now() - 60 * 1000));

    await expect(
      verifyEmail(rawToken, { userDatabase: deps.users, auditDatabase: deps.audit })
    ).rejects.toMatchObject({ code: 'INVALID_TOKEN' });

    expect(deps.users.users[0].isVerified).toBe(false);
    expect(deps.audit.logs).toEqual([
      expect.objectContaining({ action: 'email_verification', status: 'failure' })
    ]);
  });
});

// ---------------------------------------------------------------------------
// resendVerification
// ---------------------------------------------------------------------------
describe('resendVerification', () => {
  const oldLookupId = crypto.randomBytes(16).toString('hex');
  const oldRawToken = `${oldLookupId}.${crypto.randomBytes(32).toString('hex')}`;
  let deps = makeDeps();

  beforeEach(async () => {
    deps = makeDeps();
    await deps.users.create({
      username: 'pendinguser',
      email: 'pending@example.com',
      password: 'hashed-password',
      isVerified: false,
      verificationToken: await hashToken(parseToken(oldRawToken)!.secret),
      verificationTokenExpires: new Date(Date.now() + 60 * 60 * 1000),
      verificationTokenLookup: oldLookupId,
      verificationSentAt: new Date(Date.now() - 5 * 60 * 1000),
      unverifiedExpiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
    });
  });

  const resendDeps = () => ({
    userDatabase: deps.users,
    email: deps.email,
    auditDatabase: deps.audit
  });

  it('rotates the verification token and sends a new email after the cooldown', async () => {
    await resendVerification({ email: '  PENDING@Example.com ' }, resendDeps(), {
      ip: '127.0.0.1'
    });

    expect(deps.email.verifications).toHaveLength(1);
    expect(deps.email.verifications[0].to).toBe('pending@example.com');
    const { rawToken } = deps.email.verifications[0];
    const user = deps.users.users[0];

    expect(rawToken).not.toBe(oldRawToken);
    expect(user.verificationTokenLookup).toBe(parseTokenLookupId(rawToken));
    expect(await verifyRawToken(rawToken, user.verificationToken!)).toBe(true);
    expect(await verifyRawToken(oldRawToken, user.verificationToken!)).toBe(false);
    expect(user.verificationTokenExpires!.getTime()).toBeGreaterThan(Date.now());
    expect(user.verificationSentAt!.getTime()).toBeGreaterThan(Date.now() - 1000);
    expect(user.unverifiedExpiresAt!.getTime()).toBeGreaterThan(Date.now());

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        user: user.id,
        action: 'email_verification',
        status: 'success',
        metadata: { reason: 'Verification email resent' }
      })
    ]);
  });

  it('enforces the per-account resend cooldown without sending or rotating', async () => {
    const user = deps.users.users[0];
    user.verificationSentAt = new Date();
    const originalHash = user.verificationToken;

    await resendVerification(
      { email: 'pending@example.com' },
      resendDeps(),
      {},
      {
        verificationResendCooldownMs: 60_000
      }
    );

    expect(deps.email.verifications).toHaveLength(0);
    expect(user.verificationToken).toBe(originalHash);
    expect(user.verificationTokenLookup).toBe(oldLookupId);
    expect(deps.audit.logs).toHaveLength(0);
  });

  it('silently ignores unknown, verified, social, and expired pending accounts', async () => {
    const user = deps.users.users[0];
    await resendVerification({ email: 'ghost@example.com' }, resendDeps());

    user.isVerified = true;
    await resendVerification({ email: 'pending@example.com' }, resendDeps());
    user.isVerified = false;
    user.provider = 'google';
    user.googleId = 'google-1';
    await resendVerification({ email: 'pending@example.com' }, resendDeps());
    user.provider = 'local';
    user.unverifiedExpiresAt = new Date(Date.now() - 1000);
    await resendVerification({ email: 'pending@example.com' }, resendDeps());

    expect(deps.email.verifications).toHaveLength(0);
    expect(deps.audit.logs).toHaveLength(0);
  });

  it('enforces the hourly verification send cap', async () => {
    const user = deps.users.users[0];
    user.verificationSentAt = new Date(Date.now() - 5 * 60 * 1000);
    user.verificationSendCount = 5;
    user.verificationSendWindowAt = new Date(Date.now() - 5 * 60 * 1000);

    await resendVerification(
      { email: 'pending@example.com' },
      resendDeps(),
      {},
      {
        verificationResendCooldownMs: 60_000,
        verificationMaxSendsPerHour: 5
      }
    );

    expect(deps.email.verifications).toHaveLength(0);
    expect(user.verificationSendCount).toBe(5);
    expect(deps.audit.logs).toHaveLength(0);
  });

  it('resets the hourly verification send count after the window expires', async () => {
    const user = deps.users.users[0];
    user.verificationSentAt = new Date(Date.now() - 10 * 60 * 1000);
    user.verificationSendCount = 5;
    user.verificationSendWindowAt = new Date(Date.now() - 2 * 60 * 60 * 1000);

    await resendVerification(
      { email: 'pending@example.com' },
      resendDeps(),
      {},
      {
        verificationResendCooldownMs: 60_000,
        verificationMaxSendsPerHour: 5
      }
    );

    expect(deps.email.verifications).toHaveLength(1);
    expect(user.verificationSendCount).toBe(1);
    expect(user.verificationSendWindowAt!.getTime()).toBeGreaterThan(Date.now() - 1000);
  });

  it('keeps the rotated token and audits when delivery fails', async () => {
    deps.email.verificationFails = true;

    await expect(
      resendVerification({ email: 'pending@example.com' }, resendDeps())
    ).resolves.toBeUndefined();

    expect(deps.email.verifications).toHaveLength(0);
    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        user: deps.users.users[0].id,
        action: 'email_verification',
        status: 'failure',
        metadata: { reason: 'Failed to resend verification email' }
      })
    ]);
  });

  it('does not send when the conditional token update loses a race', async () => {
    const spy = vi.spyOn(deps.users, 'findOneAndUpdate').mockResolvedValueOnce(null);

    try {
      await resendVerification({ email: 'pending@example.com' }, resendDeps());
    } finally {
      spy.mockRestore();
    }

    expect(deps.email.verifications).toHaveLength(0);
    expect(deps.audit.logs).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
// forgotPassword
// ---------------------------------------------------------------------------
describe('forgotPassword', () => {
  let deps = makeDeps();
  let userId: string;
  const resetConfig = { passwordResetPageUrl: 'https://app.example.com/reset-password' };

  beforeEach(async () => {
    deps = makeDeps();
    const user = await deps.users.create({
      username: 'existinguser',
      email: 'existing@example.com',
      password: await bcrypt.hash('OldPass123', 10),
      isVerified: true
    });
    userId = user.id;
  });

  const forgotDeps = () => ({
    userDatabase: deps.users,
    email: deps.email,
    auditDatabase: deps.audit
  });

  it('stores a reset token, emails a fragment-only reset URL, and audits the success', async () => {
    const result = await forgotPassword(
      { email: 'existing@example.com' },
      forgotDeps(),
      { ip: '127.0.0.1' },
      resetConfig
    );

    expect(result.message).toBe('If an account exists, a password reset link has been sent');

    const user = deps.users.users.find((u) => u.id === userId)!;
    expect(user.resetPasswordToken).toMatch(/^\$2[aby]\$/);
    expect(user.resetPasswordExpires).not.toBeNull();

    expect(deps.email.passwordResets).toHaveLength(1);
    const sent = deps.email.passwordResets[0];
    expect(sent.to).toBe('existing@example.com');
    expect(await verifyRawToken(sent.rawToken, user.resetPasswordToken!)).toBe(true);
    expect(user.resetPasswordTokenLookup).toBe(parseTokenLookupId(sent.rawToken));
    expect(sent.resetUrl).toBe(`https://app.example.com/reset-password#token=${sent.rawToken}`);
    const resetUrl = new URL(sent.resetUrl);
    expect(resetUrl.search).toBe('');
    expect(resetUrl.pathname).toBe('/reset-password');
    expect(resetUrl.searchParams.get('token')).toBeNull();

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({ user: userId, action: 'password_reset_request', status: 'success' })
    ]);
  });

  it('returns the same response and audits the failure for an unknown email', async () => {
    const result = await forgotPassword(
      { email: 'not-existing@gmail.com' },
      forgotDeps(),
      {},
      resetConfig
    );
    expect(result.message).toBe('If an account exists, a password reset link has been sent');
    expect(deps.email.passwordResets).toHaveLength(0);
  });

  it('audits an unknown email failure with a hashed identifier', async () => {
    const result = await forgotPassword(
      { email: 'not-existing@gmail.com' },
      forgotDeps(),
      {},
      resetConfig
    );
    expect(result.message).toBe('If an account exists, a password reset link has been sent');
    expect(deps.email.passwordResets).toHaveLength(0);
    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        action: 'password_reset_request',
        status: 'failure',
        metadata: {
          reason: 'User not found',
          identifierHash: hashAuditIdentifier('not-existing@gmail.com')
        }
      })
    ]);
  });

  it('enforces the per-account cooldown without sending a second email', async () => {
    const first = await forgotPassword(
      { email: 'existing@example.com' },
      forgotDeps(),
      {},
      resetConfig
    );
    const second = await forgotPassword(
      { email: 'existing@example.com' },
      forgotDeps(),
      {},
      resetConfig
    );

    expect(first.message).toBe(second.message);
    expect(deps.email.passwordResets).toHaveLength(1);
    await vi.waitFor(() => {
      expect(deps.audit.logs).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            user: userId,
            action: 'password_reset_request',
            status: 'failure',
            metadata: { reason: 'Reset email cooldown active' }
          })
        ])
      );
    });
  });

  it('enforces the hourly password-reset send cap', async () => {
    const user = deps.users.users.find((u) => u.id === userId)!;
    user.resetPasswordSentAt = new Date(Date.now() - 5 * 60 * 1000);
    user.resetPasswordSendCount = 5;
    user.resetPasswordSendWindowAt = new Date(Date.now() - 5 * 60 * 1000);

    const result = await forgotPassword(
      { email: 'existing@example.com' },
      forgotDeps(),
      {},
      { ...resetConfig, passwordResetCooldownMs: 60_000, passwordResetMaxSendsPerHour: 5 }
    );

    expect(result.message).toBe('If an account exists, a password reset link has been sent');
    expect(deps.email.passwordResets).toHaveLength(0);
    await vi.waitFor(() => {
      expect(deps.audit.logs).toEqual([
        expect.objectContaining({
          user: userId,
          action: 'password_reset_request',
          status: 'failure',
          metadata: { reason: 'Reset email hourly limit reached' }
        })
      ]);
    });
  });

  it('returns before the email provider resolves and forwards the idempotency key', async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const sendSpy = vi.spyOn(deps.email, 'sendPasswordReset').mockImplementation(async () => {
      await gate;
    });

    const result = await forgotPassword(
      { email: 'existing@example.com' },
      forgotDeps(),
      { requestId: 'req-forgot' },
      resetConfig
    );

    expect(result.message).toBe('If an account exists, a password reset link has been sent');
    expect(sendSpy).toHaveBeenCalledWith(
      'existing@example.com',
      expect.stringContaining('#token='),
      { idempotencyKey: 'req-forgot:password-reset' }
    );

    // A repeat while the first request is still in flight is ignored via the
    // persisted cooldown instead of sending another email.
    await forgotPassword(
      { email: 'existing@example.com' },
      forgotDeps(),
      { requestId: 'req-forgot-2' },
      resetConfig
    );
    expect(sendSpy).toHaveBeenCalledTimes(1);

    release();
    await vi.waitFor(() => {
      expect(deps.audit.logs).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            user: userId,
            action: 'password_reset_request',
            status: 'success',
            requestId: 'req-forgot'
          })
        ])
      );
    });
  });

  it('maps a duplicate-key error to DUPLICATE_KEY and audits it', async () => {
    const updateSpy = vi
      .spyOn(deps.users, 'update')
      .mockRejectedValueOnce(new DuplicateKeyError('email'));

    try {
      await expect(
        forgotPassword({ email: 'existing@example.com' }, forgotDeps(), {}, resetConfig)
      ).rejects.toMatchObject({
        code: 'DUPLICATE_KEY',
        statusCode: 400,
        message: 'email is already taken'
      });
    } finally {
      updateSpy.mockRestore();
    }

    await vi.waitFor(() => {
      expect(deps.audit.logs).toEqual([
        expect.objectContaining({
          user: userId,
          action: 'password_reset_request',
          status: 'failure',
          metadata: { reason: 'email is already taken' }
        })
      ]);
    });
  });

  it('returns the same response and audits the failure for a social login account', async () => {
    await deps.users.create({
      username: 'googleuser',
      email: 'google@example.com',
      password: 'hashed-password',
      isVerified: true,
      provider: 'google',
      googleId: 'google123'
    });

    const result = await forgotPassword(
      { email: 'google@example.com' },
      forgotDeps(),
      {},
      resetConfig
    );
    expect(result.message).toBe('If an account exists, a password reset link has been sent');
    expect(deps.email.passwordResets).toHaveLength(0);
    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        user: expect.any(String),
        action: 'password_reset_request',
        status: 'failure',
        metadata: { reason: 'Social login account', provider: 'google' }
      })
    ]);
  });

  it('fails before mutating the account when the reset page URL is not configured', async () => {
    await expect(
      forgotPassword({ email: 'existing@example.com' }, forgotDeps(), {}, {})
    ).rejects.toThrow('passwordResetPageUrl');

    const user = deps.users.users.find((u) => u.id === userId)!;
    expect(user.resetPasswordToken).toBeNull();
    expect(deps.email.passwordResets).toHaveLength(0);
    expect(deps.audit.logs).toHaveLength(0);
  });

  it('rolls back the reset token asynchronously when the email fails', async () => {
    deps.email.passwordResetFails = true;

    const result = await forgotPassword(
      { email: 'existing@example.com' },
      forgotDeps(),
      {},
      resetConfig
    );
    expect(result.message).toBe('If an account exists, a password reset link has been sent');

    const user = () => deps.users.users.find((u) => u.id === userId)!;
    await vi.waitFor(() => {
      expect(user().resetPasswordToken).toBeNull();
      expect(user().resetPasswordExpires).toBeNull();
    });
    await vi.waitFor(() => {
      expect(deps.audit.logs).toEqual([
        expect.objectContaining({
          user: userId,
          action: 'password_reset_request',
          status: 'failure',
          metadata: { reason: 'Failed to send password reset email' }
        })
      ]);
    });
  });
});

// ---------------------------------------------------------------------------
// resetPassword
// ---------------------------------------------------------------------------
describe('resetPassword', () => {
  const lookupId = crypto.randomBytes(16).toString('hex');
  const rawToken = `${lookupId}.${crypto.randomBytes(32).toString('hex')}`;
  const newPassword = 'NewPass123';
  let deps = makeDeps();
  let userId: string;

  beforeEach(async () => {
    deps = makeDeps();
    const user = await deps.users.create({
      username: 'resetuser',
      email: 'reset@example.com',
      password: await bcrypt.hash('OldPass123', 10),
      isVerified: true,
      resetPasswordToken: await hashToken(parseToken(rawToken)!.secret),
      resetPasswordExpires: new Date(Date.now() + 3600_000),
      resetPasswordTokenLookup: lookupId,
      loginAttempts: 3,
      lockoutUntil: new Date(Date.now() + 60_000)
    });
    userId = user.id;
  });

  const resetDeps = () => ({
    userDatabase: deps.users,
    refreshTokenDatabase: deps.tokens,
    auditDatabase: deps.audit
  });

  it('resets the password with a valid non-expired token and audits the success', async () => {
    const result = await resetPassword({ token: rawToken, newPassword }, resetDeps(), {
      ip: '127.0.0.1'
    });

    expect(result.message).toBe('Password Updated.');

    const user = deps.users.users.find((u) => u.id === userId)!;
    expect(await bcrypt.compare(newPassword, user.password)).toBe(true);
    expect(user.resetPasswordToken).toBeNull();
    expect(user.resetPasswordExpires).toBeNull();
    expect(user.loginAttempts).toBe(0);
    expect(user.lockoutUntil).toBeNull();
    expect(user.tokenVersion).toBe(1);

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({ user: userId, action: 'password_reset', status: 'success' })
    ]);
  });

  it('revokes all refresh tokens for the user', async () => {
    await deps.tokens.create({
      lookupId: crypto.randomBytes(16).toString('hex'),
      token: await hashToken(`some-lookup.${crypto.randomBytes(40).toString('hex')}`),
      user: userId,
      family: crypto.randomUUID(),
      expiresAt: new Date(Date.now() + 60_000),
      consumed: false
    });

    await resetPassword({ token: rawToken, newPassword }, resetDeps(), {});

    expect(deps.tokens.tokens).toHaveLength(0);
  });

  it('leaves the reset token usable when revocation fails so the reset can be retried', async () => {
    const revokeSpy = vi
      .spyOn(deps.tokens, 'deleteMany')
      .mockRejectedValueOnce(new Error('token store down'));

    try {
      await expect(
        resetPassword({ token: rawToken, newPassword }, resetDeps(), {})
      ).rejects.toThrow('token store down');
    } finally {
      revokeSpy.mockRestore();
    }

    const user = deps.users.users.find((u) => u.id === userId)!;
    expect(await bcrypt.compare('OldPass123', user.password)).toBe(true);
    expect(user.resetPasswordToken).not.toBeNull();
    expect(user.resetPasswordTokenLookup).toBe(lookupId);

    await resetPassword({ token: rawToken, newPassword }, resetDeps(), {});
    expect(await bcrypt.compare(newPassword, user.password)).toBe(true);
    expect(user.resetPasswordToken).toBeNull();
  });

  it('throws INVALID_TOKEN and audits the failure for an invalid token', async () => {
    await expect(
      resetPassword({ token: 'invalid-token', newPassword }, resetDeps(), {})
    ).rejects.toMatchObject({ code: 'INVALID_TOKEN', statusCode: 400 });

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        action: 'password_reset',
        status: 'failure',
        metadata: { reason: 'Invalid or expired token' }
      })
    ]);
  });

  it('throws INVALID_TOKEN for an expired token', async () => {
    const user = deps.users.users.find((u) => u.id === userId)!;
    user.resetPasswordExpires = new Date(Date.now() - 60_000);

    await expect(
      resetPassword({ token: rawToken, newPassword }, resetDeps(), {})
    ).rejects.toMatchObject({ code: 'INVALID_TOKEN' });

    expect(await bcrypt.compare('OldPass123', user.password)).toBe(true);
    expect(user.tokenVersion).toBe(0);
  });

  it('does not consume the token twice under a concurrent reset', async () => {
    const first = await resetPassword({ token: rawToken, newPassword }, resetDeps(), {});
    expect(first.message).toBe('Password Updated.');

    await expect(
      resetPassword({ token: rawToken, newPassword: 'OtherPass123' }, resetDeps(), {})
    ).rejects.toMatchObject({ code: 'INVALID_TOKEN', statusCode: 400 });

    const user = deps.users.users.find((u) => u.id === userId)!;
    expect(await bcrypt.compare(newPassword, user.password)).toBe(true);
    expect(user.tokenVersion).toBe(1);
  });
});
