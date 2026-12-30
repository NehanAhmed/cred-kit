import bcrypt from 'bcryptjs';
import { AuthError } from '../errors/auth-error.js';
import { DuplicateKeyError } from '../errors/duplicate-key-error.js';
import {
  PasswordChangeRequest,
  ProfileUpdateRequest,
  PublicUser,
  User
} from '../types/auth.types.js';
import {
  AuditDatabaseAdapter,
  AuditErrorLogger,
  EmailAdapter,
  EmailSendOptions,
  RefreshTokenDatabaseAdapter,
  RequestAuditContext,
  UserDatabaseAdapter
} from '../types/deps.types.js';
import { createAuditLogger } from '../helpers/audit.helper.js';
import { resolveConfig, type CredConfig } from '../config.js';
import {
  assertRefreshTokenAdapterContract,
  assertUserAdapterContract
} from '../helpers/adapter.helper.js';
import { sanitizeErrorForLog, sendBestEffort } from '../helpers/log.helper.js';
import {
  isValidUsername,
  normalizePassword,
  normalizeUsername,
  PASSWORD_MAX_LENGTH,
  toPublicUser,
  validatePasswordPolicy
} from '../helpers/user.helper.js';

type AuthContext = RequestAuditContext;

const emailOptions = (
  requestId: string | undefined,
  operation: string
): EmailSendOptions | undefined =>
  requestId ? { idempotencyKey: `${requestId}:${operation}` } : undefined;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

export async function getProfile(
  context: { userId: string },
  deps: { userDatabase: UserDatabaseAdapter }
): Promise<PublicUser> {
  assertUserAdapterContract(deps.userDatabase);
  if (!isRecord(context) || typeof context.userId !== 'string' || context.userId.trim() === '') {
    throw new AuthError('INVALID_REQUEST', 'Invalid request body', 400);
  }
  const user = await deps.userDatabase.findOne({ id: context.userId });
  if (!user) {
    throw new AuthError('USER_NOT_FOUND', 'User not found', 404);
  }

  return toPublicUser(user);
}

export async function updatePassword(
  input: PasswordChangeRequest,
  context: { userId: string } & AuthContext,
  deps: {
    userDatabase: UserDatabaseAdapter;
    refreshTokenDatabase: RefreshTokenDatabaseAdapter;
    email?: EmailAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    logger?: AuditErrorLogger;
  },
  config: Partial<CredConfig> = {}
): Promise<PublicUser> {
  const cfg = resolveConfig(config);
  const audit = createAuditLogger(context, deps);
  if (!isRecord(context) || typeof context.userId !== 'string' || context.userId.trim() === '') {
    throw new AuthError('INVALID_REQUEST', 'Invalid request body', 400);
  }
  const body = isRecord(input) ? input : null;
  if (!body || typeof body.currentPassword !== 'string' || typeof body.newPassword !== 'string') {
    audit({
      action: 'password_change',
      status: 'failure',
      metadata: { reason: 'Invalid request body' }
    });
    throw new AuthError('INVALID_REQUEST', 'Invalid request body', 400);
  }
  const user = await deps.userDatabase.findOne({ id: context.userId }, { includeSensitive: true });

  if (!user) {
    audit({
      user: context.userId,
      action: 'password_change',
      status: 'failure',
      metadata: { reason: 'User not found' }
    });
    throw new AuthError('USER_NOT_FOUND', 'User not found', 404);
  }

  if (user.provider !== 'local') {
    audit({
      user: user.id,
      action: 'password_change',
      status: 'failure',
      metadata: { reason: 'Social login account', provider: user.provider }
    });
    throw new AuthError(
      'SOCIAL_LOGIN_ACCOUNT',
      'Cannot change password for social login accounts',
      400
    );
  }

  const currentPassword = normalizePassword(body.currentPassword);
  const newPassword = normalizePassword(body.newPassword);
  const passwordIssue = validatePasswordPolicy(newPassword);
  if (passwordIssue) {
    audit({
      user: user.id,
      action: 'password_change',
      status: 'failure',
      metadata: { reason: 'Password does not meet policy' }
    });
    throw new AuthError('INVALID_PASSWORD', passwordIssue, 400);
  }

  const currentPasswordTooLong =
    currentPassword.length > PASSWORD_MAX_LENGTH ||
    Buffer.byteLength(currentPassword, 'utf8') > PASSWORD_MAX_LENGTH;
  const isPasswordValid =
    !currentPasswordTooLong && (await bcrypt.compare(currentPassword, user.password || ''));
  if (!isPasswordValid) {
    audit({
      user: user.id,
      action: 'password_change',
      status: 'failure',
      metadata: { reason: 'Incorrect current password' }
    });
    throw new AuthError('INVALID_CURRENT_PASSWORD', 'Current password is incorrect', 400);
  }

  const hashedPassword = await bcrypt.hash(newPassword, cfg.passwordHashRounds);
  assertUserAdapterContract(deps.userDatabase);
  assertRefreshTokenAdapterContract(deps.refreshTokenDatabase);

  // Change the credential and advance the session version in one atomic
  // compare-and-set. A failure leaves the old password and version untouched.
  let updated: User | null;
  try {
    updated = await deps.userDatabase.findOneAndUpdate(
      { id: user.id, tokenVersion: user.tokenVersion },
      {
        password: hashedPassword,
        tokenVersion: user.tokenVersion + 1,
        loginAttempts: 0,
        lockoutUntil: null
      }
    );
  } catch (error: unknown) {
    if (error instanceof DuplicateKeyError) {
      const field = error.field || 'field';
      audit({
        user: context.userId,
        action: 'password_change',
        status: 'failure',
        metadata: { reason: `${field} is already taken` }
      });
      throw new AuthError('DUPLICATE_KEY', `${field} is already taken`, 400);
    }
    throw error;
  }

  if (!updated) {
    throw new AuthError(
      'SESSION_CHANGED',
      'Your session changed. Please sign in and try again.',
      401
    );
  }

  // The version mismatch above already makes every existing token unusable;
  // deleting the refresh records is cleanup and must not fail the change.
  await deps.refreshTokenDatabase.deleteMany({ user: user.id }).catch(() => {});

  sendBestEffort(
    deps.email?.sendPasswordChanged?.(
      user.email,
      emailOptions(context.requestId, 'password-changed')
    ),
    deps.logger,
    'Password change notification error:',
    context.requestId
  );

  audit({
    user: user.id,
    action: 'password_change',
    status: 'success'
  });

  return await getProfile(context, deps);
}

export async function updateProfile(
  input: ProfileUpdateRequest,
  context: { userId: string } & AuthContext,
  deps: {
    userDatabase: UserDatabaseAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    logger?: AuditErrorLogger;
  }
): Promise<PublicUser> {
  const audit = createAuditLogger(context, deps);
  if (!isRecord(context) || typeof context.userId !== 'string' || context.userId.trim() === '') {
    throw new AuthError('INVALID_REQUEST', 'Invalid request body', 400);
  }
  const body = isRecord(input) ? input : null;
  if (!body) {
    throw new AuthError('INVALID_REQUEST', 'Invalid request body', 400);
  }
  const user = await deps.userDatabase.findOne({ id: context.userId });
  if (!user) {
    audit({
      user: context.userId,
      action: 'profile_update',
      status: 'failure',
      metadata: { reason: 'User not found' }
    });
    throw new AuthError('USER_NOT_FOUND', 'User not found', 404);
  }

  const updates: Partial<User> = {};
  if (body.username !== undefined) {
    if (typeof body.username !== 'string') {
      throw new AuthError('INVALID_USERNAME', 'Username is not allowed', 400);
    }
    const username = normalizeUsername(body.username);
    if (!isValidUsername(username)) {
      audit({
        user: user.id,
        action: 'profile_update',
        status: 'failure',
        metadata: { reason: 'Username is invalid or reserved' }
      });
      throw new AuthError('INVALID_USERNAME', 'Username is not allowed', 400);
    }
    updates.username = username;
  }
  if (body.bio !== undefined) {
    if (typeof body.bio !== 'string' || body.bio.length > 200) {
      throw new AuthError('INVALID_PROFILE', 'Invalid bio', 400);
    }
    updates.bio = body.bio;
  }
  if (body.phoneNumber !== undefined) {
    if (typeof body.phoneNumber !== 'string' || body.phoneNumber.length > 32) {
      throw new AuthError('INVALID_PROFILE', 'Invalid phone number', 400);
    }
    updates.phoneNumber = body.phoneNumber;
  }
  if (body.gender !== undefined) {
    if (body.gender !== 'male' && body.gender !== 'female' && body.gender !== 'other') {
      throw new AuthError('INVALID_PROFILE', 'Invalid gender', 400);
    }
    updates.gender = body.gender;
  }

  let updatedUser: User;
  try {
    updatedUser = await deps.userDatabase.update(user.id, updates);
  } catch (error: unknown) {
    if (error instanceof DuplicateKeyError) {
      const field = error.field || 'field';
      audit({
        user: context.userId,
        action: 'profile_update',
        status: 'failure',
        metadata: { reason: `${field} is already taken` }
      });
      throw new AuthError('DUPLICATE_KEY', `${field} is already taken`, 400);
    }
    throw error;
  }

  audit({
    user: user.id,
    action: 'profile_update',
    status: 'success'
  });

  return toPublicUser(updatedUser);
}

export async function deleteAccount(
  context: { userId: string; password?: string; confirm?: boolean } & AuthContext,
  deps: {
    userDatabase: UserDatabaseAdapter;
    refreshTokenDatabase: RefreshTokenDatabaseAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    email?: EmailAdapter;
    logger?: AuditErrorLogger;
  }
): Promise<void> {
  const audit = createAuditLogger(context, deps);
  assertUserAdapterContract(deps.userDatabase);
  assertRefreshTokenAdapterContract(deps.refreshTokenDatabase);
  if (!isRecord(context) || typeof context.userId !== 'string' || context.userId.trim() === '') {
    throw new AuthError('INVALID_REQUEST', 'Invalid request body', 400);
  }
  const user = await deps.userDatabase.findOne({ id: context.userId }, { includeSensitive: true });
  if (!user) {
    throw new AuthError('USER_NOT_FOUND', 'User not found', 404);
  }

  // Deleting an account is destructive and must require re-authentication:
  // the current password for local accounts, or an explicit confirmation for
  // accounts that have no password (social-only).
  if (user.provider === 'local') {
    const password =
      typeof context.password === 'string' ? normalizePassword(context.password) : '';
    const tooLong =
      password.length > PASSWORD_MAX_LENGTH ||
      Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_LENGTH;
    const valid =
      !tooLong && password.length > 0 && (await bcrypt.compare(password, user.password || ''));
    if (!valid) {
      audit({
        user: user.id,
        action: 'account_deletion',
        status: 'failure',
        metadata: { reason: 'Incorrect current password' }
      });
      throw new AuthError('INVALID_CURRENT_PASSWORD', 'Current password is incorrect', 400);
    }
  } else if (context.confirm !== true) {
    audit({
      user: user.id,
      action: 'account_deletion',
      status: 'failure',
      metadata: { reason: 'Deletion confirmation required' }
    });
    throw new AuthError('CONFIRMATION_REQUIRED', 'Please confirm account deletion', 400);
  }

  // Removing the user first immediately invalidates access and refresh
  // tokens (both guards and refresh load the user). Token cleanup is best
  // effort and cannot resurrect a deleted account.
  await deps.userDatabase.delete(user.id);
  await deps.refreshTokenDatabase.deleteMany({ user: user.id }).catch(() => {});

  // Erase the user's historical audit logs (they contain IP/user-agent and
  // activity metadata) instead of retaining them until the TTL expires. A
  // failure here is logged but does not resurrect or fail the deletion.
  if (deps.auditDatabase) {
    try {
      await deps.auditDatabase.deleteMany({ user: user.id });
    } catch (error) {
      deps.logger?.error(
        'Audit log deletion error:',
        sanitizeErrorForLog(error, { requestId: context.requestId })
      );
    }
  }

  sendBestEffort(
    deps.email?.sendAccountDeleted?.(
      user.email,
      emailOptions(context.requestId, 'account-deleted')
    ),
    deps.logger,
    'Account deletion notification error:',
    context.requestId
  );

  // Keep one anonymized tombstone event; it deliberately has no user id.
  audit({
    user: null,
    action: 'account_deletion',
    status: 'success',
    metadata: { anonymized: true }
  });
}
