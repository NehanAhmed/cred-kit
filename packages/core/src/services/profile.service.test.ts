import { describe, it, expect, beforeEach, vi } from 'vitest';
import bcrypt from 'bcryptjs';
import { getProfile, updateProfile, updatePassword, deleteAccount } from './profile.service.js';
import { DuplicateKeyError } from '../errors/duplicate-key-error.js';
import { makeDeps } from '../__tests__/fakes.js';

const CURRENT_PASSWORD = 'CurrentPass1';
let deps = makeDeps();
let userId: string;

beforeEach(async () => {
  deps = makeDeps();
  const user = await deps.users.create({
    username: 'profileuser',
    email: 'profile@example.com',
    password: await bcrypt.hash(CURRENT_PASSWORD, 10),
    bio: 'Original bio',
    phoneNumber: '1234567890',
    gender: 'male',
    isVerified: true
  });
  userId = user.id;
});

// ---------------------------------------------------------------------------
// getProfile
// ---------------------------------------------------------------------------
describe('getProfile', () => {
  it('returns the user without the password', async () => {
    const result = await getProfile({ userId }, { userDatabase: deps.users });

    expect(result).toMatchObject({
      id: userId,
      username: 'profileuser',
      email: 'profile@example.com'
    });
    expect('password' in result).toBe(false);
  });

  it('throws USER_NOT_FOUND when the user no longer exists', async () => {
    await deps.users.delete(userId);

    await expect(getProfile({ userId }, { userDatabase: deps.users })).rejects.toMatchObject({
      code: 'USER_NOT_FOUND',
      statusCode: 404
    });
  });
});

// ---------------------------------------------------------------------------
// updateProfile
// ---------------------------------------------------------------------------
describe('updateProfile', () => {
  it('updates all provided fields and audits the success', async () => {
    const result = await updateProfile(
      {
        username: 'updateduser',
        bio: 'Updated bio text',
        phoneNumber: '0987654321',
        gender: 'female'
      },
      { userId, ip: '127.0.0.1', userAgent: 'test-agent' },
      { userDatabase: deps.users, auditDatabase: deps.audit }
    );

    expect(result).toMatchObject({
      username: 'updateduser',
      bio: 'Updated bio text',
      phoneNumber: '0987654321',
      gender: 'female'
    });
    expect('password' in result).toBe(false);

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({ user: userId, action: 'profile_update', status: 'success' })
    ]);
  });

  it('partially updates a single field and leaves the others untouched', async () => {
    const result = await updateProfile(
      { username: 'newname' },
      { userId },
      { userDatabase: deps.users }
    );

    expect(result.username).toBe('newname');
    expect(result.bio).toBe('Original bio');
    expect(result.gender).toBe('male');
  });

  it('throws USER_NOT_FOUND and audits the failure when the user is gone', async () => {
    await deps.users.delete(userId);

    await expect(
      updateProfile(
        { username: 'test' },
        { userId, ip: '127.0.0.1' },
        { userDatabase: deps.users, auditDatabase: deps.audit }
      )
    ).rejects.toMatchObject({ code: 'USER_NOT_FOUND', statusCode: 404 });

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        user: userId,
        action: 'profile_update',
        status: 'failure',
        metadata: { reason: 'User not found' }
      })
    ]);
  });

  it('maps a duplicate-key adapter error to a field-specific AuthError and audits it', async () => {
    const duplicateError = new DuplicateKeyError('username');
    const updateSpy = vi.spyOn(deps.users, 'update').mockRejectedValue(duplicateError);

    try {
      await expect(
        updateProfile(
          { username: 'taken' },
          { userId },
          { userDatabase: deps.users, auditDatabase: deps.audit }
        )
      ).rejects.toMatchObject({
        code: 'DUPLICATE_KEY',
        statusCode: 400,
        message: 'username is already taken'
      });

      expect(deps.audit.logs).toEqual([
        expect.objectContaining({
          user: userId,
          action: 'profile_update',
          status: 'failure',
          metadata: { reason: 'username is already taken' }
        })
      ]);
    } finally {
      updateSpy.mockRestore();
    }
  });

  it('rethrows unknown database errors without auditing', async () => {
    const updateSpy = vi.spyOn(deps.users, 'update').mockRejectedValue(new Error('boom'));

    try {
      await expect(
        updateProfile(
          { username: 'test' },
          { userId },
          { userDatabase: deps.users, auditDatabase: deps.audit }
        )
      ).rejects.toThrow('boom');

      expect(deps.audit.logs).toHaveLength(0);
    } finally {
      updateSpy.mockRestore();
    }
  });

  it('canonicalizes username updates and rejects reserved names', async () => {
    const result = await updateProfile(
      { username: ' NewName_1 ' },
      { userId, ip: '127.0.0.1' },
      { userDatabase: deps.users, auditDatabase: deps.audit }
    );
    expect(result.username).toBe('newname_1');

    await expect(
      updateProfile(
        { username: 'Admin' },
        { userId, ip: '127.0.0.1' },
        { userDatabase: deps.users, auditDatabase: deps.audit }
      )
    ).rejects.toMatchObject({
      code: 'INVALID_USERNAME',
      statusCode: 400,
      message: 'Username is not allowed'
    });

    await vi.waitFor(() => {
      expect(deps.audit.logs).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            user: userId,
            action: 'profile_update',
            status: 'failure',
            metadata: { reason: 'Username is invalid or reserved' }
          })
        ])
      );
    });
  });

  it('maps a uniqueness violation enforced by the adapter to DUPLICATE_KEY', async () => {
    await deps.users.create({
      username: 'taken',
      email: 'taken@example.com',
      password: 'hashed-password'
    });

    await expect(
      updateProfile(
        { username: 'taken' },
        { userId },
        { userDatabase: deps.users, auditDatabase: deps.audit }
      )
    ).rejects.toMatchObject({
      code: 'DUPLICATE_KEY',
      statusCode: 400,
      message: 'username is already taken'
    });
  });
});

// ---------------------------------------------------------------------------
// updatePassword
// ---------------------------------------------------------------------------
describe('updatePassword', () => {
  const newPassword = 'NewPassword1';
  const passwordDeps = () => ({
    userDatabase: deps.users,
    refreshTokenDatabase: deps.tokens,
    auditDatabase: deps.audit
  });

  it('changes the password, revokes refresh tokens, and audits the success', async () => {
    await deps.tokens.create({
      token: 'stored-hash',
      user: userId,
      family: 'family-1',
      expiresAt: new Date(Date.now() + 60_000),
      consumed: false
    });

    const result = await updatePassword(
      { currentPassword: CURRENT_PASSWORD, newPassword },
      { userId, ip: '127.0.0.1', userAgent: 'test-agent' },
      passwordDeps()
    );

    expect('password' in result).toBe(false);
    const user = deps.users.users.find((u) => u.id === userId)!;
    expect(await bcrypt.compare(newPassword, user.password)).toBe(true);
    expect(user.loginAttempts).toBe(0);
    expect(user.lockoutUntil).toBeNull();
    expect(user.tokenVersion).toBe(1);
    expect(deps.tokens.tokens).toHaveLength(0);

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({ user: userId, action: 'password_change', status: 'success' })
    ]);
  });

  it('keeps the password change and tokenVersion bump when token cleanup fails', async () => {
    const revokeSpy = vi
      .spyOn(deps.tokens, 'deleteMany')
      .mockRejectedValueOnce(new Error('token store down'));

    try {
      await expect(
        updatePassword(
          { currentPassword: CURRENT_PASSWORD, newPassword },
          { userId },
          passwordDeps()
        )
      ).resolves.toMatchObject({ id: userId });
    } finally {
      revokeSpy.mockRestore();
    }

    const user = deps.users.users.find((u) => u.id === userId)!;
    expect(await bcrypt.compare(newPassword, user.password)).toBe(true);
    // Advancing tokenVersion is what invalidates outstanding JWTs; refresh
    // cleanup is best-effort. A retry with the old password must now fail.
    expect(user.tokenVersion).toBe(1);
    await expect(
      updatePassword(
        { currentPassword: CURRENT_PASSWORD, newPassword: 'AnotherPass1' },
        { userId },
        passwordDeps()
      )
    ).rejects.toMatchObject({ code: 'INVALID_CURRENT_PASSWORD' });
  });

  it('throws SESSION_CHANGED when the account changes mid-update', async () => {
    const spy = vi.spyOn(deps.users, 'findOneAndUpdate').mockResolvedValueOnce(null);

    try {
      await expect(
        updatePassword(
          { currentPassword: CURRENT_PASSWORD, newPassword },
          { userId },
          passwordDeps()
        )
      ).rejects.toMatchObject({ code: 'SESSION_CHANGED', statusCode: 401 });
    } finally {
      spy.mockRestore();
    }

    const user = deps.users.users.find((u) => u.id === userId)!;
    expect(await bcrypt.compare(CURRENT_PASSWORD, user.password)).toBe(true);
    expect(user.tokenVersion).toBe(0);
  });

  it('throws INVALID_CURRENT_PASSWORD and audits the failure for a wrong current password', async () => {
    await expect(
      updatePassword(
        { currentPassword: 'WrongPass1', newPassword },
        { userId, ip: '127.0.0.1' },
        passwordDeps()
      )
    ).rejects.toMatchObject({ code: 'INVALID_CURRENT_PASSWORD', statusCode: 400 });

    const user = deps.users.users.find((u) => u.id === userId)!;
    expect(await bcrypt.compare(CURRENT_PASSWORD, user.password)).toBe(true);

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        user: userId,
        action: 'password_change',
        status: 'failure',
        metadata: { reason: 'Incorrect current password' }
      })
    ]);
  });

  it('throws SOCIAL_LOGIN_ACCOUNT and audits the failure for a social account', async () => {
    const user = deps.users.users.find((u) => u.id === userId)!;
    user.provider = 'google';
    user.googleId = 'google-1';

    await expect(
      updatePassword(
        { currentPassword: CURRENT_PASSWORD, newPassword },
        { userId, ip: '127.0.0.1' },
        passwordDeps()
      )
    ).rejects.toMatchObject({ code: 'SOCIAL_LOGIN_ACCOUNT', statusCode: 400 });

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        user: userId,
        action: 'password_change',
        status: 'failure',
        metadata: { reason: 'Social login account', provider: 'google' }
      })
    ]);
  });

  it('sends a password-changed notification best-effort with the request idempotency key', async () => {
    const sendSpy = vi.spyOn(deps.email, 'sendPasswordChanged');

    await updatePassword(
      { currentPassword: CURRENT_PASSWORD, newPassword },
      { userId, requestId: 'req-pw' },
      { ...passwordDeps(), email: deps.email }
    );

    expect(sendSpy).toHaveBeenCalledWith('profile@example.com', {
      idempotencyKey: 'req-pw:password-changed'
    });
    await vi.waitFor(() => {
      expect(deps.email.passwordChanged).toEqual([{ to: 'profile@example.com' }]);
    });
  });

  it('keeps the password change when the notification fails and logs it sanitized', async () => {
    vi.spyOn(deps.email, 'sendPasswordChanged').mockRejectedValueOnce(
      new Error('mail down for profile@example.com')
    );
    const errors: unknown[][] = [];
    const logger = { error: (...args: unknown[]) => errors.push(args) };

    await expect(
      updatePassword(
        { currentPassword: CURRENT_PASSWORD, newPassword },
        { userId, requestId: 'req-pw-fail' },
        { ...passwordDeps(), email: deps.email, logger }
      )
    ).resolves.toMatchObject({ id: userId });

    await vi.waitFor(() => {
      expect(errors).toEqual([
        [
          'Password change notification error:',
          expect.objectContaining({
            name: 'Error',
            message: 'mail down for [redacted-email]',
            requestId: 'req-pw-fail'
          })
        ]
      ]);
    });
    const user = deps.users.users.find((u) => u.id === userId)!;
    expect(await bcrypt.compare(newPassword, user.password)).toBe(true);
  });

  it('rejects a common new password before changing the credential', async () => {
    await expect(
      updatePassword(
        { currentPassword: CURRENT_PASSWORD, newPassword: 'P@ssw0rd1' },
        { userId },
        passwordDeps()
      )
    ).rejects.toMatchObject({ code: 'INVALID_PASSWORD', statusCode: 400 });

    const user = deps.users.users.find((u) => u.id === userId)!;
    expect(await bcrypt.compare(CURRENT_PASSWORD, user.password)).toBe(true);
    expect(user.tokenVersion).toBe(0);
  });

  it('throws USER_NOT_FOUND and audits the failure when the user is gone', async () => {
    await deps.users.delete(userId);

    await expect(
      updatePassword(
        { currentPassword: CURRENT_PASSWORD, newPassword },
        { userId, ip: '127.0.0.1' },
        passwordDeps()
      )
    ).rejects.toMatchObject({ code: 'USER_NOT_FOUND', statusCode: 404 });

    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        user: userId,
        action: 'password_change',
        status: 'failure',
        metadata: { reason: 'User not found' }
      })
    ]);
  });
});

// ---------------------------------------------------------------------------
// deleteAccount
// ---------------------------------------------------------------------------
describe('deleteAccount', () => {
  it('revokes refresh tokens, deletes the user, and audits the success', async () => {
    await deps.tokens.create({
      token: 'stored-hash',
      user: userId,
      family: 'family-1',
      expiresAt: new Date(Date.now() + 60_000),
      consumed: false
    });

    await deleteAccount(
      { userId, password: CURRENT_PASSWORD, ip: '127.0.0.1', userAgent: 'test-agent' },
      { userDatabase: deps.users, refreshTokenDatabase: deps.tokens, auditDatabase: deps.audit }
    );

    expect(deps.users.users).toHaveLength(0);
    expect(deps.tokens.tokens).toHaveLength(0);
    expect(deps.audit.logs).toEqual([
      expect.objectContaining({
        user: null,
        action: 'account_deletion',
        status: 'success',
        metadata: { anonymized: true }
      })
    ]);
  });

  it('deletes prior audit logs, notifies the user, and leaves only an anonymized tombstone', async () => {
    await deps.audit.create({
      user: userId,
      action: 'login',
      status: 'success',
      ip: '127.0.0.1',
      userAgent: 'agent'
    });
    await deps.audit.create({
      user: 'other-user',
      action: 'login',
      status: 'success'
    });
    const sendSpy = vi.spyOn(deps.email, 'sendAccountDeleted');

    await deleteAccount(
      { userId, password: CURRENT_PASSWORD, ip: '127.0.0.1', requestId: 'req-del' },
      {
        userDatabase: deps.users,
        refreshTokenDatabase: deps.tokens,
        auditDatabase: deps.audit,
        email: deps.email
      }
    );

    expect(sendSpy).toHaveBeenCalledWith('profile@example.com', {
      idempotencyKey: 'req-del:account-deleted'
    });
    await vi.waitFor(() => {
      expect(deps.audit.logs).toHaveLength(2);
    });
    expect(deps.audit.logs).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ user: 'other-user', action: 'login' }),
        expect.objectContaining({
          user: null,
          action: 'account_deletion',
          status: 'success',
          metadata: { anonymized: true },
          requestId: 'req-del'
        })
      ])
    );
    expect(deps.audit.logs.some((log) => log.user === userId)).toBe(false);
  });

  it('keeps deletion successful and logs when audit-log erasure fails', async () => {
    await deps.audit.create({ user: userId, action: 'login', status: 'success' });
    vi.spyOn(deps.audit, 'deleteMany').mockRejectedValueOnce(new Error('audit store down'));
    const errors: unknown[][] = [];

    await expect(
      deleteAccount(
        { userId, password: CURRENT_PASSWORD, requestId: 'req-del-fail' },
        {
          userDatabase: deps.users,
          refreshTokenDatabase: deps.tokens,
          auditDatabase: deps.audit,
          logger: { error: (...args: unknown[]) => errors.push(args) }
        }
      )
    ).resolves.toBeUndefined();

    expect(deps.users.users).toHaveLength(0);
    expect(errors).toEqual([
      [
        'Audit log deletion error:',
        expect.objectContaining({
          name: 'Error',
          message: 'audit store down',
          requestId: 'req-del-fail'
        })
      ]
    ]);
    await vi.waitFor(() => {
      expect(deps.audit.logs).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ user: userId, action: 'login' }),
          expect.objectContaining({
            user: null,
            action: 'account_deletion',
            status: 'success'
          })
        ])
      );
    });
  });

  it('does not audit account deletion as successful when the delete fails', async () => {
    const deleteSpy = vi
      .spyOn(deps.users, 'delete')
      .mockRejectedValueOnce(new Error('delete failed'));

    try {
      await expect(
        deleteAccount(
          { userId, password: CURRENT_PASSWORD },
          { userDatabase: deps.users, refreshTokenDatabase: deps.tokens, auditDatabase: deps.audit }
        )
      ).rejects.toThrow('delete failed');

      expect(deps.audit.logs).toHaveLength(0);
    } finally {
      deleteSpy.mockRestore();
    }
  });

  it('throws USER_NOT_FOUND without auditing when the user is gone', async () => {
    await deps.users.delete(userId);

    await expect(
      deleteAccount(
        { userId },
        { userDatabase: deps.users, refreshTokenDatabase: deps.tokens, auditDatabase: deps.audit }
      )
    ).rejects.toMatchObject({ code: 'USER_NOT_FOUND', statusCode: 404 });

    expect(deps.audit.logs).toHaveLength(0);
  });
});
