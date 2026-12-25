import { AuthError } from '../errors/auth-error.js';
import {
  FindOrCreateOAuthUserInput,
  OAuthCallbackInput,
  OAuthCallbackResult
} from '../types/oauth.types.js';
import {
  AuditDatabaseAdapter,
  EmailAdapter,
  RefreshTokenDatabaseAdapter,
  UserDatabaseAdapter
} from '../types/deps.types.js';
import { User } from '../types/auth.types.js';
import { generateAccessToken, generateRefreshTokenData } from '../helpers/auth.helper.js';
import { logAuditEvent } from '../helpers/audit.helper.js';
import {
  assertRefreshTokenAdapterContract,
  assertUserAdapterContract
} from '../helpers/adapter.helper.js';
import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import { DuplicateKeyError } from '../errors/duplicate-key-error.js';
import { resolveConfig, type CredConfig } from '../config.js';

const SYNTHETIC_OAUTH_DOMAINS = new Set(['github.oauth', 'google.oauth']);

const isSyntheticOAuthEmail = (email: string): boolean => {
  const domain = email.trim().toLowerCase().split('@').pop();
  return domain !== undefined && SYNTHETIC_OAUTH_DOMAINS.has(domain);
};

const providerFieldFor = (provider: 'google' | 'github'): 'googleId' | 'githubId' =>
  provider === 'google' ? 'googleId' : 'githubId';

const generateUniqueUsername = async (
  base: string,
  deps: { userDatabase: UserDatabaseAdapter }
): Promise<string> => {
  const sanitized =
    base
      .toLowerCase()
      .replace(/[^a-z0-9]/g, '')
      .slice(0, 25) || `user_${crypto.randomBytes(4).toString('hex')}`;

  const exists = await deps.userDatabase.findOne({ username: sanitized });
  if (!exists) return sanitized;

  const suffix = crypto.randomBytes(3).toString('hex');
  return `${sanitized}_${suffix}`;
};

/**
 * Resolves an OAuth login without ever linking identities implicitly. A
 * verified provider email that already belongs to another account is an
 * account conflict, not permission to attach the provider to that account.
 */
export async function findOrCreateOAuthUser(
  input: FindOrCreateOAuthUserInput,
  deps: { userDatabase: UserDatabaseAdapter; auditDatabase?: AuditDatabaseAdapter },
  config: Partial<CredConfig> = {}
): Promise<User> {
  const cfg = resolveConfig(config);
  assertUserAdapterContract(deps.userDatabase);
  const { provider, profileId, email, displayName, avatar, isEmailVerified } = input;
  const providerField = providerFieldFor(provider);
  const normalizedEmail = email?.trim().toLowerCase();

  const existingByProvider = await deps.userDatabase.findOne({ [providerField]: profileId });
  if (existingByProvider) {
    if (isSyntheticOAuthEmail(existingByProvider.email)) {
      await logAuditEvent(
        {
          user: existingByProvider.id,
          action: 'oauth_login',
          status: 'failure',
          provider,
          metadata: { reason: 'Legacy placeholder OAuth account must be re-linked' }
        },
        { auditDatabase: deps.auditDatabase }
      );
      throw new AuthError(
        'OAUTH_FAILED',
        'This account must be re-linked with a verified email address',
        401
      );
    }
    return existingByProvider;
  }

  if (
    !isEmailVerified ||
    normalizedEmail === undefined ||
    normalizedEmail === '' ||
    isSyntheticOAuthEmail(normalizedEmail)
  ) {
    await logAuditEvent(
      {
        action: 'oauth_login',
        status: 'failure',
        provider,
        metadata: { reason: 'OAuth provider did not return a verified email' }
      },
      { auditDatabase: deps.auditDatabase }
    );
    throw new AuthError(
      'EMAIL_NOT_VERIFIED',
      'OAuth provider did not return a verified email address',
      400
    );
  }

  const existingByEmail = await deps.userDatabase.findOne({ email: normalizedEmail });
  if (existingByEmail) {
    await logAuditEvent(
      {
        user: existingByEmail.id,
        action: 'oauth_login',
        status: 'failure',
        provider,
        metadata: { reason: 'OAuth email matches an existing account; explicit linking required' }
      },
      { auditDatabase: deps.auditDatabase }
    );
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
    return await deps.userDatabase.create({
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
  } catch (error: unknown) {
    if (error instanceof DuplicateKeyError) {
      await logAuditEvent(
        {
          action: 'oauth_login',
          status: 'failure',
          provider,
          metadata: { reason: 'OAuth account or identity already exists' }
        },
        { auditDatabase: deps.auditDatabase }
      );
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
  },
  context: { ip?: string; userAgent?: string } = {}
): Promise<User> {
  assertUserAdapterContract(deps.userDatabase);
  if (deps.refreshTokenDatabase) assertRefreshTokenAdapterContract(deps.refreshTokenDatabase);

  const user = await deps.userDatabase.findOne({ id: input.userId });
  if (!user) {
    throw new AuthError('USER_NOT_FOUND', 'User not found', 404);
  }

  const providerField = providerFieldFor(input.provider);
  if (user[providerField] === input.profileId) {
    return user;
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

  try {
    await deps.email?.sendOAuthAccountLinked?.(updated.email, input.provider);
  } catch {
    // Notification delivery must not undo a completed link or fail the request.
  }

  await logAuditEvent(
    {
      user: updated.id,
      action: 'oauth_login',
      status: 'success',
      ip: context.ip,
      userAgent: context.userAgent,
      provider: input.provider,
      metadata: { reason: 'Provider explicitly linked to authenticated account' }
    },
    { auditDatabase: deps.auditDatabase }
  );

  return updated;
}

export async function oauthCallback(
  input: OAuthCallbackInput,
  deps: {
    userDatabase: UserDatabaseAdapter;
    refreshTokenDatabase: RefreshTokenDatabaseAdapter;
    auditDatabase?: AuditDatabaseAdapter;
  },
  config: { jwtSecret: string } & Partial<CredConfig>,
  context: { ip?: string; userAgent?: string } = {}
): Promise<OAuthCallbackResult> {
  assertUserAdapterContract(deps.userDatabase);
  assertRefreshTokenAdapterContract(deps.refreshTokenDatabase);
  const { user: suppliedUser, provider, profileId } = input;
  const userId = suppliedUser?.id;

  const failureAudit = async (reason: string) => {
    await logAuditEvent(
      {
        user: userId,
        action: 'oauth_login',
        status: 'failure',
        ip: context.ip,
        userAgent: context.userAgent,
        provider,
        metadata: { reason }
      },
      { auditDatabase: deps.auditDatabase }
    );
  };

  if (!userId) {
    await failureAudit('No user returned from OAuth provider');
    throw new AuthError('OAUTH_FAILED', 'No user returned from OAuth provider', 401);
  }

  const user = await deps.userDatabase.findOne({ id: userId });
  if (!user) {
    await failureAudit('User account no longer exists');
    throw new AuthError('OAUTH_FAILED', 'User account no longer exists', 401);
  }

  const providerField = providerFieldFor(provider);
  if (user[providerField] !== profileId || !user.isVerified || isSyntheticOAuthEmail(user.email)) {
    await failureAudit('Provider identity is not linked to a verified account');
    throw new AuthError('OAUTH_INVALID_USER', 'OAuth identity is not valid for this account', 401);
  }

  // Touching lastLogin/lastIp is best-effort bookkeeping, but a storage
  // failure must surface as an `AuthError`, never as a raw driver error.
  try {
    const updated = await deps.userDatabase.update(user.id, {
      lastLogin: new Date(),
      lastIp: context.ip || null
    });
    if (!updated) {
      await failureAudit('User account no longer exists');
      throw new AuthError('OAUTH_FAILED', 'User account no longer exists', 401);
    }
  } catch (error: unknown) {
    if (error instanceof AuthError) throw error;
    await failureAudit('Failed to update login metadata');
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

  await logAuditEvent(
    {
      user: user.id,
      action: 'oauth_login',
      status: 'success',
      ip: context.ip,
      userAgent: context.userAgent,
      provider
    },
    { auditDatabase: deps.auditDatabase }
  );

  return {
    accessToken,
    refreshToken: rtData.rawToken,
    user: { id: user.id, email: user.email, username: user.username, provider: user.provider }
  };
}
