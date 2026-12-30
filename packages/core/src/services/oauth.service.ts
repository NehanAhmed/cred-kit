import { AuthError } from '../errors/auth-error.js';
import {
  FindOrCreateOAuthUserInput,
  OAuthCallbackInput,
  OAuthCallbackResult
} from '../types/oauth.types.js';
import {
  AuditDatabaseAdapter,
  AuditErrorLogger,
  EmailAdapter,
  EmailSendOptions,
  RefreshTokenDatabaseAdapter,
  RequestAuditContext,
  UserDatabaseAdapter
} from '../types/deps.types.js';
import { PublicUser, User } from '../types/auth.types.js';
import { generateAccessToken, generateRefreshTokenData } from '../helpers/auth.helper.js';
import { createAuditLogger } from '../helpers/audit.helper.js';
import {
  assertRefreshTokenAdapterContract,
  assertUserAdapterContract
} from '../helpers/adapter.helper.js';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { DuplicateKeyError } from '../errors/duplicate-key-error.js';
import { resolveConfig, type CredConfig } from '../config.js';
import { sendBestEffort } from '../helpers/log.helper.js';
import { isValidUsername, normalizeUsername, toPublicUser } from '../helpers/user.helper.js';

const SYNTHETIC_OAUTH_DOMAINS = new Set(['github.oauth', 'google.oauth']);

type AuthContext = RequestAuditContext;

const emailOptions = (
  requestId: string | undefined,
  operation: string
): EmailSendOptions | undefined =>
  requestId ? { idempotencyKey: `${requestId}:${operation}` } : undefined;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isOAuthProvider = (value: unknown): value is 'google' | 'github' =>
  value === 'google' || value === 'github';

const isSyntheticOAuthEmail = (email: string): boolean => {
  const domain = email.trim().toLowerCase().split('@').pop();
  return domain !== undefined && SYNTHETIC_OAUTH_DOMAINS.has(domain);
};

const providerFieldFor = (provider: 'google' | 'github'): 'googleId' | 'githubId' =>
  provider === 'google' ? 'googleId' : 'githubId';

const stripUsernameEdgeCharacters = (value: string): string => {
  const isEdgeCharacter = (character: string | undefined): boolean =>
    character === '.' || character === '_' || character === '-';
  let start = 0;
  let end = value.length;

  while (start < end && isEdgeCharacter(value[start])) start += 1;
  while (end > start && isEdgeCharacter(value[end - 1])) end -= 1;

  return value.slice(start, end);
};

const generateUniqueUsername = async (
  base: string,
  deps: { userDatabase: UserDatabaseAdapter }
): Promise<string> => {
  const sanitized = stripUsernameEdgeCharacters(
    normalizeUsername(base).replace(/[^a-z0-9_.-]/g, '')
  ).slice(0, 24);

  const fallback = `user_${crypto.randomBytes(4).toString('hex')}`;
  const usableBase = sanitized.length >= 3 ? sanitized : fallback;
  const candidate = isValidUsername(usableBase) ? usableBase : fallback;

  if (!(await deps.userDatabase.findOne({ username: candidate }))) return candidate;

  const prefix = usableBase.slice(0, 23);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const suffix = crypto.randomBytes(3).toString('hex');
    const next = `${prefix}_${suffix}`;
    if (isValidUsername(next) && !(await deps.userDatabase.findOne({ username: next }))) {
      return next;
    }
  }
  return `user_${crypto.randomBytes(8).toString('hex')}`;
};

/**
 * Resolves an OAuth login without ever linking identities implicitly. A
 * verified provider email that already belongs to another account is an
 * account conflict, not permission to attach the provider to that account.
 */
export async function findOrCreateOAuthUser(
  input: FindOrCreateOAuthUserInput,
  deps: {
    userDatabase: UserDatabaseAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    logger?: AuditErrorLogger;
  },
  config: Partial<CredConfig> = {},
  context: AuthContext = {}
): Promise<PublicUser> {
  const cfg = resolveConfig(config);
  assertUserAdapterContract(deps.userDatabase);
  const audit = createAuditLogger(context, deps);
  if (
    !isRecord(input) ||
    !isOAuthProvider(input.provider) ||
    typeof input.profileId !== 'string' ||
    input.profileId.trim() === '' ||
    typeof input.isEmailVerified !== 'boolean' ||
    (input.email !== undefined && typeof input.email !== 'string') ||
    (input.displayName !== undefined && typeof input.displayName !== 'string') ||
    (input.avatar !== undefined && typeof input.avatar !== 'string')
  ) {
    audit({
      action: 'oauth_login',
      status: 'failure',
      metadata: { reason: 'Invalid OAuth identity payload' }
    });
    throw new AuthError('INVALID_REQUEST', 'Invalid OAuth identity', 400);
  }
  const { provider, profileId, email, displayName, avatar, isEmailVerified } = input;
  const providerField = providerFieldFor(provider);
  const normalizedEmail = email?.trim().toLowerCase();

  const existingByProvider = await deps.userDatabase.findOne({ [providerField]: profileId });
  if (existingByProvider) {
    if (isSyntheticOAuthEmail(existingByProvider.email)) {
      audit({
        user: existingByProvider.id,
        action: 'oauth_login',
        status: 'failure',
        provider,
        metadata: { reason: 'Legacy placeholder OAuth account must be re-linked' }
      });
      throw new AuthError(
        'OAUTH_FAILED',
        'This account must be re-linked with a verified email address',
        401
      );
    }
    return toPublicUser(existingByProvider);
  }

  if (
    !isEmailVerified ||
    normalizedEmail === undefined ||
    normalizedEmail === '' ||
    isSyntheticOAuthEmail(normalizedEmail)
  ) {
    audit({
      action: 'oauth_login',
      status: 'failure',
      provider,
      metadata: { reason: 'OAuth provider did not return a verified email' }
    });
    throw new AuthError(
      'EMAIL_NOT_VERIFIED',
      'OAuth provider did not return a verified email address',
      400
    );
  }

  const existingByEmail = await deps.userDatabase.findOne({ email: normalizedEmail });
  if (existingByEmail) {
    audit({
      user: existingByEmail.id,
      action: 'oauth_login',
      status: 'failure',
      provider,
      metadata: { reason: 'OAuth email matches an existing account; explicit linking required' }
    });
    throw new AuthError(
      'OAUTH_ACCOUNT_EXISTS',
      'An account with this email already exists. Sign in and link this provider from account settings.',
      409
    );
  }

  const username = await generateUniqueUsername(
    displayName || normalizedEmail.split('@')[0] || 'user',
    deps
  );

  try {
    const created = await deps.userDatabase.create({
      username,
      email: normalizedEmail,
      // The account never authenticates with a password, but the column
      // must still hold a bcrypt hash so nothing can compare against or
      // mistake a plaintext value.
      password: await bcrypt.hash(crypto.randomBytes(32).toString('hex'), cfg.passwordHashRounds),
      provider,
      [providerField]: profileId,
      avatar: avatar || null,
      isVerified: true
    });
    return toPublicUser(created);
  } catch (error: unknown) {
    if (error instanceof DuplicateKeyError) {
      audit({
        action: 'oauth_login',
        status: 'failure',
        provider,
        metadata: { reason: 'OAuth account or identity already exists' }
      });
      throw new AuthError(
        'OAUTH_ACCOUNT_EXISTS',
        'An account with this identity already exists. Sign in and link from account settings.',
        409
      );
    }
    throw error;
  }
}

/**
 * Explicitly links a provider identity to an already-authenticated user.
 * Linking never changes the account's primary provider and never removes
 * password login. Existing sessions are revoked by advancing tokenVersion.
 */
export async function linkOAuthAccount(
  input: { userId: string; provider: 'google' | 'github'; profileId: string },
  deps: {
    userDatabase: UserDatabaseAdapter;
    refreshTokenDatabase?: RefreshTokenDatabaseAdapter;
    email?: EmailAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    logger?: AuditErrorLogger;
  },
  context: AuthContext = {}
): Promise<PublicUser> {
  assertUserAdapterContract(deps.userDatabase);
  if (deps.refreshTokenDatabase) assertRefreshTokenAdapterContract(deps.refreshTokenDatabase);
  const audit = createAuditLogger(context, deps);
  if (
    !isRecord(input) ||
    typeof input.userId !== 'string' ||
    input.userId.trim() === '' ||
    !isOAuthProvider(input.provider) ||
    typeof input.profileId !== 'string' ||
    input.profileId.trim() === ''
  ) {
    throw new AuthError('INVALID_REQUEST', 'Invalid OAuth link request', 400);
  }

  const user = await deps.userDatabase.findOne({ id: input.userId });
  if (!user) {
    throw new AuthError('USER_NOT_FOUND', 'User not found', 404);
  }

  const providerField = providerFieldFor(input.provider);
  if (user[providerField] === input.profileId) {
    return toPublicUser(user);
  }
  if (user[providerField] && user[providerField] !== input.profileId) {
    throw new AuthError(
      'OAUTH_LINK_INVALID',
      'A different provider account is already linked',
      409
    );
  }

  const owner = await deps.userDatabase.findOne({ [providerField]: input.profileId });
  if (owner && owner.id !== user.id) {
    throw new AuthError('OAUTH_LINK_INVALID', 'This provider account is already linked', 409);
  }

  let updated: User | null;
  try {
    updated = await deps.userDatabase.findOneAndUpdate(
      { id: user.id, tokenVersion: user.tokenVersion },
      {
        [providerField]: input.profileId,
        tokenVersion: user.tokenVersion + 1
      }
    );
  } catch (error: unknown) {
    if (error instanceof DuplicateKeyError) {
      throw new AuthError('OAUTH_LINK_INVALID', 'This provider account is already linked', 409);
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

  if (deps.refreshTokenDatabase) {
    await deps.refreshTokenDatabase.deleteMany({ user: user.id }).catch(() => {});
  }

  sendBestEffort(
    deps.email?.sendOAuthAccountLinked?.(updated.email, input.provider),
    deps.logger,
    'OAuth link notification error:',
    context.requestId
  );

  audit({
    user: updated.id,
    action: 'oauth_login',
    status: 'success',
    provider: input.provider,
    metadata: { reason: 'Provider explicitly linked to authenticated account' }
  });

  return toPublicUser(updated);
}

export async function oauthCallback(
  input: OAuthCallbackInput,
  deps: {
    userDatabase: UserDatabaseAdapter;
    refreshTokenDatabase: RefreshTokenDatabaseAdapter;
    email?: EmailAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    logger?: AuditErrorLogger;
  },
  config: { jwtSecret: string } & Partial<CredConfig>,
  context: AuthContext = {}
): Promise<OAuthCallbackResult> {
  assertUserAdapterContract(deps.userDatabase);
  assertRefreshTokenAdapterContract(deps.refreshTokenDatabase);
  const audit = createAuditLogger(context, deps);
  if (
    !isRecord(input) ||
    !isOAuthProvider(input.provider) ||
    typeof input.profileId !== 'string' ||
    input.profileId.trim() === '' ||
    (input.user !== undefined &&
      input.user !== null &&
      (!isRecord(input.user) || typeof input.user.id !== 'string'))
  ) {
    throw new AuthError('INVALID_REQUEST', 'Invalid OAuth callback payload', 400);
  }
  const payload = input as OAuthCallbackInput;
  const { user: suppliedUser, provider, profileId } = payload;
  const userId = suppliedUser?.id;

  const failureAudit = (reason: string) => {
    audit({
      user: userId,
      action: 'oauth_login',
      status: 'failure',
      provider,
      metadata: { reason }
    });
  };

  if (!userId) {
    failureAudit('No user returned from OAuth provider');
    throw new AuthError('OAUTH_FAILED', 'No user returned from OAuth provider', 401);
  }

  const user = await deps.userDatabase.findOne({ id: userId });
  if (!user) {
    failureAudit('User account no longer exists');
    throw new AuthError('OAUTH_FAILED', 'User account no longer exists', 401);
  }

  const providerField = providerFieldFor(provider);
  if (user[providerField] !== profileId || !user.isVerified || isSyntheticOAuthEmail(user.email)) {
    failureAudit('Provider identity is not linked to a verified account');
    throw new AuthError('OAUTH_INVALID_USER', 'OAuth identity is not valid for this account', 401);
  }

  const isFirstLogin = user.lastLogin === null || user.lastLogin === undefined;
  const isNewIp = context.ip !== undefined && user.lastIp !== context.ip;
  const shouldNotifyNewLogin = isFirstLogin || isNewIp;

  // Touching lastLogin/lastIp is best-effort bookkeeping, but a storage
  // failure must surface as an `AuthError`, never as a raw driver error.
  let updatedUser: User = user;
  try {
    const updated = await deps.userDatabase.update(user.id, {
      lastLogin: new Date(),
      lastIp: context.ip || null
    });
    if (!updated) {
      failureAudit('User account no longer exists');
      throw new AuthError('OAUTH_FAILED', 'User account no longer exists', 401);
    }
    updatedUser = updated;
  } catch (error: unknown) {
    if (error instanceof AuthError) throw error;
    failureAudit('Failed to update login metadata');
    throw new AuthError('OAUTH_FAILED', 'OAuth login failed. Please try again.', 401);
  }

  const accessToken = generateAccessToken(
    {
      id: user.id,
      email: user.email,
      username: user.username,
      tokenVersion: user.tokenVersion
    },
    config.jwtSecret,
    config
  );
  const rtData = await generateRefreshTokenData(config);

  const refreshToken = await deps.refreshTokenDatabase.create({
    lookupId: rtData.lookupId,
    token: rtData.hashedToken,
    user: user.id,
    family: rtData.family,
    expiresAt: rtData.expiresAt,
    consumed: false,
    tokenVersion: user.tokenVersion
  });

  if (!refreshToken) {
    throw new AuthError('REFRESH_TOKEN_CREATION_FAILED', 'Failed to create refresh token', 500);
  }

  if (shouldNotifyNewLogin) {
    sendBestEffort(
      deps.email?.sendNewLogin?.(
        user.email,
        { ip: context.ip ?? null, userAgent: context.userAgent ?? null },
        emailOptions(context.requestId, 'new-login')
      ),
      deps.logger,
      'New login notification error:',
      context.requestId
    );
  }

  audit({
    user: user.id,
    action: 'oauth_login',
    status: 'success',
    provider
  });

  return {
    accessToken,
    refreshToken: rtData.rawToken,
    user: toPublicUser(updatedUser)
  };
}
