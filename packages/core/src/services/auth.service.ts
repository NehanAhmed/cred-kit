import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { AuthError } from '../errors/auth-error.js';
import { LoginRequest, RegisterRequest, User } from '../types/auth.types.js';
import {
  AuditDatabaseAdapter,
  UserDatabaseAdapter,
  EmailAdapter,
  RefreshTokenDatabaseAdapter
} from '../types/deps.types.js';
import {
  generateAccessToken,
  generateRefreshTokenData,
  generateToken,
  parseTokenLookupId,
  verifyRawToken
} from '../helpers/auth.helper.js';
import { logAuditEvent } from '../helpers/audit.helper.js';
import { DuplicateKeyError } from '../errors/duplicate-key-error.js';
import { resolveConfig, type CredConfig } from '../config.js';
import {
  assertRefreshTokenAdapterContract,
  assertUserAdapterContract
} from '../helpers/adapter.helper.js';

const dummyHashCache = new Map<number, string>();

const getDummyPasswordHash = async (rounds: number): Promise<string> => {
  let hash = dummyHashCache.get(rounds);
  if (!hash) {
    hash = await bcrypt.hash(crypto.randomBytes(32).toString('hex'), rounds);
    dummyHashCache.set(rounds, hash);
  }
  return hash;
};

const buildPasswordResetUrl = (config: CredConfig, token: string): string => {
  const configured = config.passwordResetPageUrl;
  if (!configured) {
    throw new Error('cred-kit: "passwordResetPageUrl" is required to send password reset emails');
  }

  let url: URL;
  try {
    url = new URL(configured);
  } catch {
    throw new Error('cred-kit: "passwordResetPageUrl" must be an absolute URL');
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('cred-kit: "passwordResetPageUrl" must use http or https');
  }

  url.hash = `token=${encodeURIComponent(token)}`;
  return url.toString();
};

export async function register(
  input: RegisterRequest,
  deps: {
    userDatabase: UserDatabaseAdapter;
    email: EmailAdapter;
    auditDatabase?: AuditDatabaseAdapter;
  },
  context: { ip?: string; userAgent?: string } = {},
  config: Partial<CredConfig> = {}
) {
  const cfg = resolveConfig(config);
  assertUserAdapterContract(deps.userDatabase);
  const { email: rawEmail, username, password, bio, phoneNumber, gender } = input;
  const email = rawEmail.toLowerCase().trim();
  const now = new Date();

  const [byUsername, byEmail] = await Promise.all([
    deps.userDatabase.findOne({ username }),
    deps.userDatabase.findOne({ email })
  ]);

  const existing = byEmail ?? byUsername;
  const reclaimable =
    existing !== null &&
    !existing.isVerified &&
    existing.unverifiedExpiresAt !== null &&
    existing.unverifiedExpiresAt !== undefined &&
    existing.unverifiedExpiresAt <= now &&
    (!byEmail || byEmail.id === existing.id) &&
    (!byUsername || byUsername.id === existing.id);

  if ((byUsername || byEmail) && !reclaimable) {
    await logAuditEvent(
      {
        action: 'register',
        status: 'failure',
        ip: context.ip,
        userAgent: context.userAgent,
        metadata: { reason: 'User already exists', email, username }
      },
      { auditDatabase: deps.auditDatabase }
    );
    throw new AuthError('USER_EXISTS', 'User already exists', 400);
  }

  const hashedPassword = await bcrypt.hash(password, cfg.passwordHashRounds);
  const { rawToken, hashedToken, lookupId } = await generateToken(32, config);
  const verificationTokenExpires = new Date(now.getTime() + cfg.verificationTokenTtlMs);
  const unverifiedExpiresAt = new Date(now.getTime() + cfg.unverifiedAccountTtlMs);

  let user: User;
  try {
    if (reclaimable && existing) {
      // Expired, unverified registrations are unowned. Replacing the pending
      // record atomically lets the address/username be reclaimed without
      // waiting for MongoDB's TTL monitor.
      const reclaimed = await deps.userDatabase.findOneAndUpdate(
        {
          id: existing.id,
          email: existing.email,
          username: existing.username,
          isVerified: false,
          unverifiedExpiresAt: { $lte: now }
        },
        {
          email,
          username,
          password: hashedPassword,
          bio,
          phoneNumber,
          gender,
          provider: 'local',
          googleId: undefined,
          githubId: undefined,
          avatar: null,
          isVerified: false,
          verificationToken: hashedToken,
          verificationTokenExpires,
          verificationTokenLookup: lookupId,
          verificationSentAt: now,
          unverifiedExpiresAt,
          resetPasswordToken: null,
          resetPasswordExpires: null,
          resetPasswordTokenLookup: null,
          loginAttempts: 0,
          lockoutUntil: null,
          tokenVersion: 0
        }
      );
      if (!reclaimed) {
        throw new AuthError('USER_EXISTS', 'User already exists', 400);
      }
      user = reclaimed;
    } else {
      // A concurrent registration can pass the pre-check above and lose the
      // unique-index race; the adapter translates E11000 into
      // `DuplicateKeyError`, which must not escape as a raw driver error.
      user = await deps.userDatabase.create({
        email,
        username,
        password: hashedPassword,
        bio,
        phoneNumber,
        gender,
        verificationToken: hashedToken,
        verificationTokenExpires,
        verificationTokenLookup: lookupId,
        verificationSentAt: now,
        unverifiedExpiresAt,
        tokenVersion: 0
      });
    }
  } catch (error: unknown) {
    if (
      error instanceof DuplicateKeyError ||
      (error instanceof AuthError && error.code === 'USER_EXISTS')
    ) {
      await logAuditEvent(
        {
          action: 'register',
          status: 'failure',
          ip: context.ip,
          userAgent: context.userAgent,
          metadata: { reason: 'User already exists', email, username }
        },
        { auditDatabase: deps.auditDatabase }
      );
      throw new AuthError('USER_EXISTS', 'User already exists', 400);
    }
    throw error;
  }

  if (!user) {
    throw new AuthError('USER_CREATION_FAILED', 'Failed to create user', 500);
  }

  try {
    await deps.email.sendEmailVerification(user.email, rawToken);
  } catch {
    // Keep the pending account: it can be retried through resend-verification
    // and will expire automatically if it is never verified. Clearing the send
    // timestamp lets the user request an immediate resend after an outage.
    await deps.userDatabase.update(user.id, { verificationSentAt: null }).catch(() => {});
    await logAuditEvent(
      {
        user: user.id,
        action: 'register',
        status: 'failure',
        ip: context.ip,
        userAgent: context.userAgent,
        metadata: { reason: 'Failed to send verification email', email }
      },
      { auditDatabase: deps.auditDatabase }
    );
    throw new AuthError(
      'EMAIL_SEND_FAILED',
      'Failed to send verification email. Please try again.',
      500
    );
  }

  await logAuditEvent(
    {
      user: user.id,
      action: 'register',
      status: 'success',
      ip: context.ip,
      userAgent: context.userAgent
    },
    { auditDatabase: deps.auditDatabase }
  );
}

export async function verifyEmail(
  token: string,
  deps: { userDatabase: UserDatabaseAdapter; auditDatabase?: AuditDatabaseAdapter },
  context: { ip?: string; userAgent?: string } = {}
) {
  assertUserAdapterContract(deps.userDatabase);
  const lookupId = parseTokenLookupId(token);
  const user = lookupId
    ? await deps.userDatabase.findOne({ verificationTokenLookup: lookupId })
    : null;

  const tokenMatches = user?.verificationToken
    ? await verifyRawToken(token, user.verificationToken)
    : false;

  if (
    !user ||
    !user.verificationToken ||
    !user.verificationTokenExpires ||
    user.verificationTokenExpires < new Date() ||
    !tokenMatches
  ) {
    await logAuditEvent(
      {
        action: 'email_verification',
        status: 'failure',
        ip: context.ip,
        userAgent: context.userAgent,
        metadata: { reason: 'Invalid or expired token' }
      },
      { auditDatabase: deps.auditDatabase }
    );
    throw new AuthError('INVALID_TOKEN', 'Invalid or expired token', 400);
  }

  // Consume the token and verify the account atomically so concurrent uses
  // cannot both succeed.
  const updatedUser = await deps.userDatabase.findOneAndUpdate(
    {
      id: user.id,
      verificationToken: user.verificationToken,
      verificationTokenExpires: { $gt: new Date() }
    },
    {
      verificationToken: null,
      verificationTokenExpires: null,
      verificationTokenLookup: null,
      verificationSentAt: null,
      unverifiedExpiresAt: null,
      isVerified: true
    }
  );

  if (!updatedUser) {
    await logAuditEvent(
      {
        action: 'email_verification',
        status: 'failure',
        ip: context.ip,
        userAgent: context.userAgent,
        metadata: { reason: 'Invalid or expired token' }
      },
      { auditDatabase: deps.auditDatabase }
    );
    throw new AuthError('INVALID_TOKEN', 'Invalid or expired token', 400);
  }

  await logAuditEvent(
    {
      user: user.id,
      action: 'email_verification',
      status: 'success',
      ip: context.ip,
      userAgent: context.userAgent
    },
    { auditDatabase: deps.auditDatabase }
  );

  return { isVerified: true };
}

export async function resendVerification(
  input: { email: string },
  deps: {
    userDatabase: UserDatabaseAdapter;
    email: EmailAdapter;
    auditDatabase?: AuditDatabaseAdapter;
  },
  context: { ip?: string; userAgent?: string } = {},
  config: Partial<CredConfig> = {}
): Promise<void> {
  const cfg = resolveConfig(config);
  assertUserAdapterContract(deps.userDatabase);
  const email = input.email.trim().toLowerCase();
  const user = await deps.userDatabase.findOne({ email });
  const now = new Date();

  if (
    !user ||
    user.isVerified ||
    user.provider !== 'local' ||
    (user.unverifiedExpiresAt !== undefined &&
      user.unverifiedExpiresAt !== null &&
      user.unverifiedExpiresAt <= now)
  ) {
    return;
  }

  const cooldownCutoff = new Date(now.getTime() - cfg.verificationResendCooldownMs);
  if (
    user.verificationSentAt !== undefined &&
    user.verificationSentAt !== null &&
    user.verificationSentAt > cooldownCutoff
  ) {
    return;
  }

  const { rawToken, hashedToken, lookupId } = await generateToken(32, config);
  const rotated = await deps.userDatabase.findOneAndUpdate(
    {
      id: user.id,
      isVerified: false,
      verificationSentAt: user.verificationSentAt ?? null
    },
    {
      verificationToken: hashedToken,
      verificationTokenExpires: new Date(now.getTime() + cfg.verificationTokenTtlMs),
      verificationTokenLookup: lookupId,
      verificationSentAt: now,
      unverifiedExpiresAt: new Date(now.getTime() + cfg.unverifiedAccountTtlMs)
    }
  );

  if (!rotated) {
    return;
  }

  try {
    await deps.email.sendEmailVerification(rotated.email, rawToken);
  } catch {
    await logAuditEvent(
      {
        user: rotated.id,
        action: 'email_verification',
        status: 'failure',
        ip: context.ip,
        userAgent: context.userAgent,
        metadata: { reason: 'Failed to resend verification email' }
      },
      { auditDatabase: deps.auditDatabase }
    );
    return;
  }

  await logAuditEvent(
    {
      user: rotated.id,
      action: 'email_verification',
      status: 'success',
      ip: context.ip,
      userAgent: context.userAgent,
      metadata: { reason: 'Verification email resent' }
    },
    { auditDatabase: deps.auditDatabase }
  );
}

export async function login(
  input: LoginRequest,
  deps: {
    userDatabase: UserDatabaseAdapter;
    refreshTokenDatabase: RefreshTokenDatabaseAdapter;
    auditDatabase?: AuditDatabaseAdapter;
  },
  config: { jwtSecret: string } & Partial<CredConfig>,
  context: { ip?: string; userAgent?: string } = {}
) {
  const cfg = resolveConfig(config);
  assertUserAdapterContract(deps.userDatabase);
  assertRefreshTokenAdapterContract(deps.refreshTokenDatabase);

  const user = await deps.userDatabase.findOneByTwoConditions(
    { username: input.username },
    { email: input.email?.toLowerCase().trim() }
  );
  const now = new Date();
  const lockActive = user !== null && user.lockoutUntil !== null && user.lockoutUntil > now;
  const unverifiedExpired =
    user !== null &&
    !user.isVerified &&
    user.unverifiedExpiresAt !== null &&
    user.unverifiedExpiresAt !== undefined &&
    user.unverifiedExpiresAt <= now;

  // Unknown, locked, and expired-unverified accounts all take the same
  // bcrypt cost path and return the same error. Never compare the real
  // password while locked: that would turn the lockout response into an
  // online password oracle.
  const hashToCompare =
    user && !lockActive && !unverifiedExpired && user.password
      ? user.password
      : await getDummyPasswordHash(cfg.passwordHashRounds);
  const isPasswordValid = await bcrypt.compare(input.password, hashToCompare);

  if (!user) {
    await logAuditEvent(
      {
        action: 'login',
        status: 'failure',
        ip: context.ip,
        userAgent: context.userAgent,
        metadata: { reason: 'Invalid credentials' }
      },
      { auditDatabase: deps.auditDatabase }
    );
    throw new AuthError('INVALID_CREDENTIALS', 'Invalid Credentials', 401);
  }

  if (lockActive || unverifiedExpired) {
    await logAuditEvent(
      {
        user: user.id,
        action: 'login',
        status: 'failure',
        ip: context.ip,
        userAgent: context.userAgent,
        metadata: { reason: lockActive ? 'Account locked' : 'Unverified account expired' }
      },
      { auditDatabase: deps.auditDatabase }
    );
    throw new AuthError('INVALID_CREDENTIALS', 'Invalid Credentials', 401);
  }

  if (!isPasswordValid) {
    const loginAttempts = await deps.userDatabase.incrementLoginAttempts(user.id);
    if (loginAttempts >= cfg.lockoutThreshold) {
      const lockoutUntil = new Date(Date.now() + cfg.lockoutDurationMs);
      // Only (re)arm the lock when it is not currently active, so an
      // attacker cannot extend the window indefinitely by continuing to
      // fail. The filter language has no `$or`, so cover both "never
      // locked" and "lock already lapsed" with two conditional writes.
      const lockSet = await deps.userDatabase.findOneAndUpdate(
        { id: user.id, lockoutUntil: null },
        { lockoutUntil }
      );
      if (!lockSet) {
        await deps.userDatabase.findOneAndUpdate(
          { id: user.id, lockoutUntil: { $lte: new Date() } },
          { lockoutUntil }
        );
      }
    }
    await logAuditEvent(
      {
        user: user.id,
        action: 'login',
        status: 'failure',
        ip: context.ip,
        userAgent: context.userAgent,
        metadata: { reason: 'Invalid credentials', loginAttempts }
      },
      { auditDatabase: deps.auditDatabase }
    );
    throw new AuthError('INVALID_CREDENTIALS', 'Invalid Credentials', 401);
  }

  if (user.provider !== 'local') {
    await logAuditEvent(
      {
        user: user.id,
        action: 'login',
        status: 'failure',
        ip: context.ip,
        userAgent: context.userAgent,
        metadata: { reason: `Account uses ${user.provider} login`, provider: user.provider }
      },
      { auditDatabase: deps.auditDatabase }
    );
    throw new AuthError(
      'INVALID_LOGIN_METHOD',
      `This account uses social login method. Please sign in with respective social login method.`,
      400
    );
  }

  if (!user.isVerified) {
    await logAuditEvent(
      {
        user: user.id,
        action: 'login',
        status: 'failure',
        ip: context.ip,
        userAgent: context.userAgent,
        metadata: { reason: 'Email not verified' }
      },
      { auditDatabase: deps.auditDatabase }
    );
    throw new AuthError('EMAIL_NOT_VERIFIED', 'Please verify your email first.', 401);
  }

  try {
    await deps.userDatabase.update(user.id, {
      lockoutUntil: null,
      lastLogin: new Date(),
      loginAttempts: 0,
      lastIp: context.ip || null
    });
  } catch (error: unknown) {
    if (error instanceof DuplicateKeyError) {
      const field = error.field || 'field';
      await logAuditEvent(
        {
          user: user.id,
          action: 'profile_update',
          status: 'failure',
          ip: context.ip,
          userAgent: context.userAgent,
          metadata: { reason: `${field} is already taken` }
        },
        { auditDatabase: deps.auditDatabase }
      );
      throw new AuthError('DUPLICATE_KEY', `${field} is already taken`, 400);
    }
    throw error;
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
    user: user.id,
    family: rtData.family,
    token: rtData.hashedToken,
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
      action: 'login',
      status: 'success',
      ip: context.ip,
      userAgent: context.userAgent
    },
    { auditDatabase: deps.auditDatabase }
  );

  return {
    accessToken,
    refreshToken: rtData.rawToken,
    user: {
      id: user.id,
      email: user.email,
      username: user.username,
      bio: user.bio,
      phoneNumber: user.phoneNumber,
      gender: user.gender,
      avatar: user.avatar,
      provider: user.provider,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt
    }
  };
}

export async function logout(
  context: { rawToken: string; ip?: string; userAgent?: string },
  deps: { refreshTokenDatabase: RefreshTokenDatabaseAdapter; auditDatabase?: AuditDatabaseAdapter }
) {
  assertRefreshTokenAdapterContract(deps.refreshTokenDatabase);
  let revokedUserId: string | null = null;

  // Logout is idempotent and needs only the refresh token: an expired access
  // token must not prevent server-side revocation. The whole token family is
  // removed so a concurrent rotation cannot leave a live successor.
  if (context.rawToken) {
    const lookupId = parseTokenLookupId(context.rawToken);
    if (lookupId) {
      const stored = await deps.refreshTokenDatabase.findOne({ lookupId });
      if (stored && (await verifyRawToken(context.rawToken, stored.token))) {
        await deps.refreshTokenDatabase.deleteMany({
          family: stored.family,
          user: stored.user
        });
        revokedUserId = stored.user;
      }
    }
  }

  await logAuditEvent(
    {
      user: revokedUserId,
      action: 'logout',
      status: 'success',
      ip: context.ip,
      userAgent: context.userAgent
    },
    { auditDatabase: deps.auditDatabase }
  );
}

export async function refresh(
  context: { rawToken: string; ip?: string; userAgent?: string },
  deps: {
    refreshTokenDatabase: RefreshTokenDatabaseAdapter;
    userDatabase: UserDatabaseAdapter;
    auditDatabase?: AuditDatabaseAdapter;
  },
  config: { jwtSecret: string } & Partial<CredConfig>
) {
  assertRefreshTokenAdapterContract(deps.refreshTokenDatabase);
  assertUserAdapterContract(deps.userDatabase);
  if (!context.rawToken) {
    await logAuditEvent(
      {
        action: 'token_refresh',
        status: 'failure',
        ip: context.ip,
        userAgent: context.userAgent,
        metadata: { reason: 'Refresh token not found' }
      },
      { auditDatabase: deps.auditDatabase }
    );
    // A missing refresh cookie is an authentication failure, not a
    // missing resource, so it maps to 401 like the legacy API.
    throw new AuthError('MISSING_TOKEN', 'Refresh token not found.', 401);
  }
  const lookupId = parseTokenLookupId(context.rawToken);
  const candidate = lookupId ? await deps.refreshTokenDatabase.findOne({ lookupId }) : null;
  const tokenMatches = candidate ? await verifyRawToken(context.rawToken, candidate.token) : false;

  if (!lookupId || !candidate || !tokenMatches) {
    await logAuditEvent(
      {
        action: 'token_refresh',
        status: 'failure',
        ip: context.ip,
        userAgent: context.userAgent,
        metadata: { reason: 'Invalid or already consumed refresh token' }
      },
      { auditDatabase: deps.auditDatabase }
    );
    throw new AuthError('REFRESH_TOKEN_NOT_FOUND', 'Invalid token.', 401);
  }

  const claimed = await deps.refreshTokenDatabase.findOneAndUpdate(
    { lookupId, consumed: false },
    { consumed: true }
  );
  if (!claimed) {
    const existing = await deps.refreshTokenDatabase.findOne({ lookupId });
    if (existing) {
      await deps.refreshTokenDatabase.deleteMany({ family: existing.family, user: existing.user });
      await logAuditEvent(
        {
          user: existing.user,
          action: 'token_refresh',
          status: 'failure',
          ip: context.ip,
          userAgent: context.userAgent,
          metadata: { reason: 'Refresh token reuse detected' }
        },
        { auditDatabase: deps.auditDatabase }
      );
      throw new AuthError(
        'REFRESH_TOKEN_REUSE_DETECTED',
        'Refresh token reuse detected. All sessions revoked.',
        401
      );
    }
    await logAuditEvent(
      {
        action: 'token_refresh',
        status: 'failure',
        ip: context.ip,
        userAgent: context.userAgent,
        metadata: { reason: 'Invalid or already consumed refresh token' }
      },
      { auditDatabase: deps.auditDatabase }
    );
    throw new AuthError('REFRESH_TOKEN_NOT_FOUND', 'Invalid token.', 401);
  }
  if (claimed.expiresAt < new Date()) {
    await logAuditEvent(
      {
        user: claimed.user,
        action: 'token_refresh',
        status: 'failure',
        ip: context.ip,
        userAgent: context.userAgent,
        metadata: { reason: 'Refresh token expired' }
      },
      { auditDatabase: deps.auditDatabase }
    );
    throw new AuthError('REFRESH_TOKEN_EXPIRED', 'Refresh token expired.', 401);
  }
  const user = await deps.userDatabase.findOne({ id: claimed.user });
  if (!user) {
    await deps.refreshTokenDatabase
      .deleteMany({ family: claimed.family, user: claimed.user })
      .catch(() => {});
    await logAuditEvent(
      {
        action: 'token_refresh',
        status: 'failure',
        ip: context.ip,
        userAgent: context.userAgent,
        metadata: { reason: 'User not found' }
      },
      { auditDatabase: deps.auditDatabase }
    );
    throw new AuthError('UNEXPECTED_ERROR_OCCURRED', 'User not found.', 500);
  }

  if (!Number.isInteger(claimed.tokenVersion) || claimed.tokenVersion !== user.tokenVersion) {
    await deps.refreshTokenDatabase
      .deleteMany({ family: claimed.family, user: claimed.user })
      .catch(() => {});
    await logAuditEvent(
      {
        user: user.id,
        action: 'token_refresh',
        status: 'failure',
        ip: context.ip,
        userAgent: context.userAgent,
        metadata: { reason: 'Refresh token session version is no longer valid' }
      },
      { auditDatabase: deps.auditDatabase }
    );
    throw new AuthError('REFRESH_TOKEN_NOT_FOUND', 'Invalid token.', 401);
  }

  const rtData = await generateRefreshTokenData(config);
  const successor = await deps.refreshTokenDatabase.create({
    lookupId: rtData.lookupId,
    user: user.id,
    family: claimed.family,
    token: rtData.hashedToken,
    expiresAt: rtData.expiresAt,
    consumed: false,
    tokenVersion: user.tokenVersion
  });
  if (!successor) {
    throw new AuthError('REFRESH_TOKEN_CREATION_FAILED', 'Failed to create refresh token', 500);
  }

  // A concurrent replay of the consumed predecessor revokes the whole family.
  // The successor is issued into that same family, so the revocation deletes it
  // as well. Re-check the predecessor after issuing the successor to close the
  // window where a replay removed the family before the successor was written.
  const predecessor = await deps.refreshTokenDatabase.findOne({ lookupId });
  if (!predecessor) {
    await deps.refreshTokenDatabase.delete(rtData.hashedToken).catch(() => {});
    throw new AuthError(
      'REFRESH_TOKEN_REUSE_DETECTED',
      'Refresh token reuse detected. All sessions revoked.',
      401
    );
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

  await logAuditEvent(
    {
      user: user.id,
      action: 'token_refresh',
      status: 'success',
      ip: context.ip,
      userAgent: context.userAgent
    },
    { auditDatabase: deps.auditDatabase }
  );

  return { accessToken, refreshToken: rtData.rawToken };
}

export async function forgotPassword(
  input: { email: string },
  deps: {
    userDatabase: UserDatabaseAdapter;
    email: EmailAdapter;
    auditDatabase?: AuditDatabaseAdapter;
  },
  context: { ip?: string; userAgent?: string } = {},
  config: Partial<CredConfig> = {}
) {
  const cfg = resolveConfig(config);
  assertUserAdapterContract(deps.userDatabase);
  const { email: rawEmail } = input;
  if (typeof rawEmail !== 'string' || !rawEmail.trim()) {
    return { message: 'If an account exists, a password reset link has been sent' };
  }
  const email = rawEmail.trim().toLowerCase();
  if (!email) {
    return { message: 'If an account exists, a password reset link has been sent' };
  }
  const user = await deps.userDatabase.findOne({ email: email });
  if (!user) {
    await logAuditEvent(
      {
        action: 'password_reset_request',
        status: 'failure',
        ip: context.ip,
        userAgent: context.userAgent,
        metadata: { reason: 'User not found', email }
      },
      { auditDatabase: deps.auditDatabase }
    );
    return { message: 'If an account exists, a password reset link has been sent' };
  }
  if (user.provider !== 'local') {
    await logAuditEvent(
      {
        user: user.id,
        action: 'password_reset_request',
        status: 'failure',
        ip: context.ip,
        userAgent: context.userAgent,
        metadata: { reason: 'Social login account', provider: user.provider }
      },
      { auditDatabase: deps.auditDatabase }
    );
    return { message: 'If an account exists, a password reset link has been sent' };
  }

  const { rawToken: token, hashedToken, lookupId } = await generateToken(32, config);
  // Validate reset-page configuration before mutating the account.
  const resetUrl = buildPasswordResetUrl(cfg, token);
  try {
    await deps.userDatabase.update(user.id, {
      resetPasswordToken: hashedToken,
      resetPasswordExpires: new Date(Date.now() + cfg.resetTokenTtlMs),
      resetPasswordTokenLookup: lookupId
    });
  } catch (error: unknown) {
    if (error instanceof DuplicateKeyError) {
      const field = error.field || 'field';
      await logAuditEvent(
        {
          user: user.id,
          action: 'profile_update',
          status: 'failure',
          ip: context.ip,
          userAgent: context.userAgent,
          metadata: { reason: `${field} is already taken` }
        },
        { auditDatabase: deps.auditDatabase }
      );
      throw new AuthError('DUPLICATE_KEY', `${field} is already taken`, 400);
    }
    throw error;
  }

  try {
    await deps.email.sendPasswordReset(user.email, resetUrl);
  } catch {
    await deps.userDatabase.update(user.id, {
      resetPasswordToken: null,
      resetPasswordExpires: null,
      resetPasswordTokenLookup: null
    });
    await logAuditEvent(
      {
        user: user.id,
        action: 'password_reset_request',
        status: 'failure',
        ip: context.ip,
        userAgent: context.userAgent,
        metadata: { reason: 'Failed to send password reset email' }
      },
      { auditDatabase: deps.auditDatabase }
    );
    throw new AuthError(
      'EMAIL_SEND_FAILED',
      'Failed to send password reset email. Please try again.',
      500
    );
  }

  await logAuditEvent(
    {
      user: user.id,
      action: 'password_reset_request',
      status: 'success',
      ip: context.ip,
      userAgent: context.userAgent
    },
    { auditDatabase: deps.auditDatabase }
  );

  return { message: 'If an account exists, a password reset link has been sent' };
}

export async function resetPassword(
  input: { token: string; newPassword: string },
  deps: {
    userDatabase: UserDatabaseAdapter;
    refreshTokenDatabase: RefreshTokenDatabaseAdapter;
    auditDatabase?: AuditDatabaseAdapter;
  },
  context: { ip?: string; userAgent?: string } = {},
  config: Partial<CredConfig> = {}
) {
  const cfg = resolveConfig(config);
  assertUserAdapterContract(deps.userDatabase);
  assertRefreshTokenAdapterContract(deps.refreshTokenDatabase);
  const lookupId = parseTokenLookupId(input.token);
  const user = lookupId
    ? await deps.userDatabase.findOne({ resetPasswordTokenLookup: lookupId })
    : null;
  const tokenMatches = user?.resetPasswordToken
    ? await verifyRawToken(input.token, user.resetPasswordToken)
    : false;

  if (
    !user ||
    !user.resetPasswordToken ||
    !user.resetPasswordExpires ||
    user.resetPasswordExpires <= new Date() ||
    !tokenMatches
  ) {
    await logAuditEvent(
      {
        action: 'password_reset',
        status: 'failure',
        ip: context.ip,
        userAgent: context.userAgent,
        metadata: { reason: 'Invalid or expired token' }
      },
      { auditDatabase: deps.auditDatabase }
    );
    throw new AuthError('INVALID_TOKEN', 'Invalid or expired token', 400);
  }

  const hashedPassword = await bcrypt.hash(input.newPassword, cfg.passwordHashRounds);

  // Revoke sessions before consuming the reset token. If revocation fails the
  // password and token are untouched, so the same reset link can be retried.
  await deps.refreshTokenDatabase.deleteMany({ user: user.id });

  // Consume the token and replace the password in one conditional update so
  // concurrent/replayed resets cannot both succeed and expired tokens are rejected.
  const updateUser = await deps.userDatabase.findOneAndUpdate(
    {
      id: user.id,
      resetPasswordToken: user.resetPasswordToken,
      resetPasswordExpires: { $gt: new Date() },
      tokenVersion: user.tokenVersion
    },
    {
      password: hashedPassword,
      resetPasswordToken: null,
      resetPasswordExpires: null,
      resetPasswordTokenLookup: null,
      loginAttempts: 0,
      lockoutUntil: null,
      tokenVersion: user.tokenVersion + 1
    }
  );
  if (!updateUser) {
    await logAuditEvent(
      {
        action: 'password_reset',
        status: 'failure',
        ip: context.ip,
        userAgent: context.userAgent,
        metadata: { reason: 'Invalid or expired token' }
      },
      { auditDatabase: deps.auditDatabase }
    );
    throw new AuthError('INVALID_TOKEN', 'Invalid or expired token', 400);
  }

  await logAuditEvent(
    {
      user: updateUser.id,
      action: 'password_reset',
      status: 'success',
      ip: context.ip,
      userAgent: context.userAgent
    },
    { auditDatabase: deps.auditDatabase }
  );

  return {
    message: 'Password Updated.'
  };
}
