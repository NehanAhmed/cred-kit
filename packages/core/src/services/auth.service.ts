import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { AuthError } from '../errors/auth-error.js';
import { PublicUser, RegisterRequest, User } from '../types/auth.types.js';
import {
  AuditDatabaseAdapter,
  AuditErrorLogger,
  EmailAdapter,
  EmailSendOptions,
  RefreshTokenDatabaseAdapter,
  RequestAuditContext,
  UserDatabaseAdapter
} from '../types/deps.types.js';
import {
  decryptStoredSecret,
  encryptStoredSecret,
  generateAccessToken,
  generateRefreshTokenData,
  generateToken,
  parseTokenLookupId,
  verifyRawToken
} from '../helpers/auth.helper.js';
import { createAuditLogger, hashAuditIdentifier } from '../helpers/audit.helper.js';
import { DuplicateKeyError } from '../errors/duplicate-key-error.js';
import { resolveConfig, type CredConfig } from '../config.js';
import {
  assertRefreshTokenAdapterContract,
  assertUserAdapterContract
} from '../helpers/adapter.helper.js';
import { sendBestEffort } from '../helpers/log.helper.js';
import {
  isValidUsername,
  normalizePassword,
  normalizeUsername,
  PASSWORD_MAX_LENGTH,
  toPublicUser,
  validatePasswordPolicy
} from '../helpers/user.helper.js';

const dummyHashCache = new Map<number, string>();

type AuthContext = RequestAuditContext;

const emailOptions = (
  requestId: string | undefined,
  operation: string
): EmailSendOptions | undefined =>
  requestId ? { idempotencyKey: `${requestId}:${operation}` } : undefined;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const requireObject = (value: unknown): Record<string, unknown> => {
  if (!isRecord(value)) {
    throw new AuthError('INVALID_REQUEST', 'Invalid request body', 400);
  }
  return value;
};

const isEmailShaped = (value: string): boolean => {
  return value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
};

const isRefreshRotationGrace = (
  candidate: { rotatedAt?: Date | null },
  graceMs: number,
  now: Date
): boolean => {
  if (graceMs <= 0 || !(candidate.rotatedAt instanceof Date)) return false;
  const elapsed = now.getTime() - candidate.rotatedAt.getTime();
  return elapsed >= 0 && elapsed <= graceMs;
};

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
    email?: EmailAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    logger?: AuditErrorLogger;
  },
  context: AuthContext = {},
  config: Partial<CredConfig> = {}
): Promise<void> {
  const cfg = resolveConfig(config);
  if (!cfg.localAuthEnabled) {
    throw new AuthError('LOCAL_AUTH_DISABLED', 'Local authentication is disabled', 403);
  }
  assertUserAdapterContract(deps.userDatabase);
  const audit = createAuditLogger(context, deps);
  const body = requireObject(input);
  const rawEmail = body.email;
  const rawUsername = body.username;
  const rawPassword = body.password;
  const bio = body.bio;
  const phoneNumber = body.phoneNumber;
  const gender = body.gender;
  const now = new Date();

  if (typeof rawUsername !== 'string') {
    audit({
      action: 'register',
      status: 'failure',
      metadata: { reason: 'Username is invalid or reserved', usernameHash: hashAuditIdentifier('') }
    });
    throw new AuthError('INVALID_USERNAME', 'Username is not allowed', 400);
  }
  const username = normalizeUsername(rawUsername);
  if (!isValidUsername(username)) {
    audit({
      action: 'register',
      status: 'failure',
      metadata: {
        reason: 'Username is invalid or reserved',
        usernameHash: hashAuditIdentifier(rawUsername)
      }
    });
    throw new AuthError('INVALID_USERNAME', 'Username is not allowed', 400);
  }

  if (typeof rawEmail !== 'string') {
    throw new AuthError('INVALID_EMAIL', 'A valid email address is required', 400);
  }
  const email = rawEmail.trim().toLowerCase();
  if (!isEmailShaped(email)) {
    throw new AuthError('INVALID_EMAIL', 'A valid email address is required', 400);
  }

  if (typeof rawPassword !== 'string') {
    throw new AuthError('INVALID_PASSWORD', 'Password is required', 400);
  }
  const password = normalizePassword(rawPassword);
  const passwordIssue = validatePasswordPolicy(password);
  if (passwordIssue) {
    audit({
      action: 'register',
      status: 'failure',
      metadata: { reason: 'Password does not meet policy' }
    });
    throw new AuthError('INVALID_PASSWORD', passwordIssue, 400);
  }
  if (bio !== undefined && (typeof bio !== 'string' || bio.length > 200)) {
    throw new AuthError('INVALID_PROFILE', 'Invalid bio', 400);
  }
  if (phoneNumber !== undefined && (typeof phoneNumber !== 'string' || phoneNumber.length > 32)) {
    throw new AuthError('INVALID_PROFILE', 'Invalid phone number', 400);
  }
  if (gender !== undefined && gender !== 'male' && gender !== 'female' && gender !== 'other') {
    throw new AuthError('INVALID_PROFILE', 'Invalid gender', 400);
  }

  const duplicateMetadata = {
    reason: 'User already exists',
    emailHash: hashAuditIdentifier(email),
    usernameHash: hashAuditIdentifier(username)
  };
  const emailHash = hashAuditIdentifier(email);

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

  // Perform comparable hashing work even for duplicate/unknown paths so the
  // response timing does not reveal whether the email/username exists.
  const hashedPassword = await bcrypt.hash(password, cfg.passwordHashRounds);
  const { rawToken, hashedToken, lookupId } = await generateToken(32, config);
  const verificationTokenExpires = new Date(now.getTime() + cfg.verificationTokenTtlMs);
  const unverifiedExpiresAt = new Date(now.getTime() + cfg.unverifiedAccountTtlMs);

  const notifyExisting = (): void => {
    audit({ action: 'register', status: 'failure', metadata: duplicateMetadata });
    if (deps.email?.sendAccountExists) {
      sendBestEffort(
        deps.email.sendAccountExists(email, emailOptions(context.requestId, 'account-exists')),
        deps.logger,
        'Account-exists notification error:',
        context.requestId
      );
    }
  };

  if ((byUsername || byEmail) && !reclaimable) {
    notifyExisting();
    return;
  }

  const requireVerification = cfg.requireEmailVerification;
  const verificationFields = requireVerification
    ? {
        verificationToken: hashedToken,
        verificationTokenExpires,
        verificationTokenLookup: lookupId,
        verificationSentAt: now,
        verificationSendCount: 1,
        verificationSendWindowAt: now,
        unverifiedExpiresAt
      }
    : {
        verificationToken: null,
        verificationTokenExpires: null,
        verificationTokenLookup: null,
        verificationSentAt: null,
        verificationSendCount: 0,
        verificationSendWindowAt: null,
        unverifiedExpiresAt: null
      };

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
          isVerified: !requireVerification,
          ...verificationFields,
          resetPasswordToken: null,
          resetPasswordExpires: null,
          resetPasswordTokenLookup: null,
          resetPasswordSentAt: null,
          resetPasswordSendCount: 0,
          resetPasswordSendWindowAt: null,
          loginAttempts: 0,
          lockoutUntil: null,
          tokenVersion: 0
        }
      );
      if (!reclaimed) {
        notifyExisting();
        return;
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
        isVerified: !requireVerification,
        ...verificationFields,
        tokenVersion: 0
      });
    }
  } catch (error: unknown) {
    if (
      error instanceof DuplicateKeyError ||
      (error instanceof AuthError && error.code === 'USER_EXISTS')
    ) {
      notifyExisting();
      return;
    }
    throw error;
  }

  if (!user) {
    throw new AuthError('USER_CREATION_FAILED', 'Failed to create user', 500);
  }

  audit({
    user: user.id,
    action: 'register',
    status: 'success'
  });

  if (!requireVerification || !deps.email) {
    return;
  }

  // Email delivery is off the request path. The pending account remains
  // recoverable through resend-verification (or expires) if delivery fails.
  const emailAdapter = deps.email;
  void Promise.resolve(
    emailAdapter.sendEmailVerification(
      user.email,
      rawToken,
      emailOptions(context.requestId, 'verification')
    )
  ).then(
    () => {},
    () => {
      void deps.userDatabase
        .update(user.id, {
          verificationSentAt: null,
          verificationSendCount: 0,
          verificationSendWindowAt: null
        })
        .catch(() => {});
      audit({
        user: user.id,
        action: 'register',
        status: 'failure',
        metadata: { reason: 'Failed to send verification email', emailHash }
      });
    }
  );
}

export async function verifyEmail(
  token: string,
  deps: {
    userDatabase: UserDatabaseAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    logger?: AuditErrorLogger;
  },
  context: AuthContext = {}
) {
  assertUserAdapterContract(deps.userDatabase);
  const audit = createAuditLogger(context, deps);
  if (typeof token !== 'string' || token.trim() === '') {
    audit({
      action: 'email_verification',
      status: 'failure',
      metadata: { reason: 'Invalid or expired token' }
    });
    throw new AuthError('INVALID_TOKEN', 'Invalid or expired token', 400);
  }
  const lookupId = parseTokenLookupId(token);
  const user = lookupId
    ? await deps.userDatabase.findOne(
        { verificationTokenLookup: lookupId },
        { includeSensitive: true }
      )
    : null;

  const tokenMatches = user?.verificationToken
    ? await verifyRawToken(token, user.verificationToken)
    : false;

  const reject = (): never => {
    audit({
      action: 'email_verification',
      status: 'failure',
      metadata: { reason: 'Invalid or expired token' }
    });
    throw new AuthError('INVALID_TOKEN', 'Invalid or expired token', 400);
  };

  if (!user || !user.verificationToken || !tokenMatches) {
    return reject();
  }

  // Link scanners and mail gateways may fetch the verification URL before the
  // user clicks it. Once an account is verified, retain the token hash/lookup
  // and treat replays of that same token as an idempotent success.
  if (user.isVerified) {
    return { isVerified: true };
  }

  const now = new Date();
  if (!user.verificationTokenExpires || user.verificationTokenExpires <= now) {
    return reject();
  }

  // Consume the expiry and verify atomically so concurrent uses cannot both
  // perform a state transition. The token hash and lookup are retained so a
  // later replay (for example the real user clicking after a scanner) succeeds.
  const updatedUser = await deps.userDatabase.findOneAndUpdate(
    {
      id: user.id,
      verificationToken: user.verificationToken,
      isVerified: false,
      verificationTokenExpires: { $gt: now }
    },
    {
      verificationTokenExpires: null,
      verificationSentAt: null,
      unverifiedExpiresAt: null,
      isVerified: true
    }
  );

  if (!updatedUser) {
    const current = await deps.userDatabase.findOne({ id: user.id }, { includeSensitive: true });
    if (
      current?.isVerified &&
      current.verificationToken &&
      (await verifyRawToken(token, current.verificationToken))
    ) {
      return { isVerified: true };
    }
    return reject();
  }

  audit({
    user: user.id,
    action: 'email_verification',
    status: 'success'
  });

  return { isVerified: true };
}

export async function resendVerification(
  input: { email: string },
  deps: {
    userDatabase: UserDatabaseAdapter;
    email?: EmailAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    logger?: AuditErrorLogger;
  },
  context: AuthContext = {},
  config: Partial<CredConfig> = {}
): Promise<void> {
  const cfg = resolveConfig(config);
  if (!cfg.localAuthEnabled) return;
  assertUserAdapterContract(deps.userDatabase);
  const audit = createAuditLogger(context, deps);
  if (!isRecord(input) || typeof input.email !== 'string' || input.email.trim() === '') {
    return;
  }
  const email = input.email.trim().toLowerCase();
  if (!isEmailShaped(email)) return;
  if (!deps.email) return;
  const emailAdapter = deps.email;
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

  const oneHourMs = 60 * 60 * 1000;
  const verificationWindowAt =
    user.verificationSendWindowAt !== undefined && user.verificationSendWindowAt !== null
      ? user.verificationSendWindowAt
      : null;
  const windowActive =
    verificationWindowAt !== null && now.getTime() - verificationWindowAt.getTime() < oneHourMs;
  const previousCount = windowActive ? (user.verificationSendCount ?? 0) : 0;
  if (previousCount >= cfg.verificationMaxSendsPerHour) {
    return;
  }
  const nextCount = previousCount + 1;
  const nextWindowAt = windowActive ? verificationWindowAt : now;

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
      verificationSendCount: nextCount,
      verificationSendWindowAt: nextWindowAt,
      unverifiedExpiresAt: new Date(now.getTime() + cfg.unverifiedAccountTtlMs)
    }
  );

  if (!rotated) {
    return;
  }

  void Promise.resolve(
    emailAdapter.sendEmailVerification(
      rotated.email,
      rawToken,
      emailOptions(context.requestId, 'verification-resend')
    )
  ).then(
    () => {
      audit({
        user: rotated.id,
        action: 'email_verification',
        status: 'success',
        metadata: { reason: 'Verification email resent' }
      });
    },
    () => {
      audit({
        user: rotated.id,
        action: 'email_verification',
        status: 'failure',
        metadata: { reason: 'Failed to resend verification email' }
      });
    }
  );
}

export async function login(
  input: { email?: string; username?: string; password: string },
  deps: {
    userDatabase: UserDatabaseAdapter;
    refreshTokenDatabase: RefreshTokenDatabaseAdapter;
    email?: EmailAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    logger?: AuditErrorLogger;
  },
  config: { jwtSecret: string } & Partial<CredConfig>,
  context: AuthContext = {}
): Promise<{ accessToken: string; refreshToken: string; user: PublicUser }> {
  const cfg = resolveConfig(config);
  if (!cfg.localAuthEnabled) {
    throw new AuthError('LOCAL_AUTH_DISABLED', 'Local authentication is disabled', 403);
  }
  assertUserAdapterContract(deps.userDatabase);
  assertRefreshTokenAdapterContract(deps.refreshTokenDatabase);
  const audit = createAuditLogger(context, deps);
  const body = requireObject(input);
  if (
    (body.email !== undefined && typeof body.email !== 'string') ||
    (body.username !== undefined && typeof body.username !== 'string') ||
    typeof body.password !== 'string'
  ) {
    throw new AuthError('INVALID_REQUEST', 'Invalid request body', 400);
  }

  const username =
    body.username !== undefined && body.username.trim() !== ''
      ? normalizeUsername(body.username)
      : undefined;
  const email =
    body.email !== undefined && body.email.trim() !== ''
      ? body.email.trim().toLowerCase()
      : undefined;

  let user: User | null = null;
  if (username !== undefined && email !== undefined) {
    // When both identifiers are supplied they must resolve to the same
    // account; an OR lookup could otherwise pick either of two accounts.
    const [byUsername, byEmail] = await Promise.all([
      deps.userDatabase.findOne({ username }, { includeSensitive: true }),
      deps.userDatabase.findOne({ email }, { includeSensitive: true })
    ]);
    user = byUsername && byEmail && byUsername.id === byEmail.id ? byUsername : null;
  } else if (username !== undefined) {
    user = await deps.userDatabase.findOne({ username }, { includeSensitive: true });
  } else if (email !== undefined) {
    user = await deps.userDatabase.findOne({ email }, { includeSensitive: true });
  }

  const identifierHash = hashAuditIdentifier(username ?? email ?? '');
  const now = new Date();
  const unverifiedExpired =
    cfg.requireEmailVerification &&
    user !== null &&
    !user.isVerified &&
    user.unverifiedExpiresAt !== null &&
    user.unverifiedExpiresAt !== undefined &&
    user.unverifiedExpiresAt <= now;

  const password = normalizePassword(body.password);
  const passwordTooLong =
    password.length > PASSWORD_MAX_LENGTH ||
    Buffer.byteLength(password, 'utf8') > PASSWORD_MAX_LENGTH;

  // Reset a lapsed lock before reserving the next attempt so an attacker
  // cannot immediately re-lock the account with a single extra failure.
  if (user && user.lockoutUntil instanceof Date && user.lockoutUntil <= now) {
    const reset = await deps.userDatabase.findOneAndUpdate(
      { id: user.id, lockoutUntil: user.lockoutUntil },
      { loginAttempts: 0, lockoutUntil: null }
    );
    if (reset) {
      user = reset;
    }
  }

  // Reserve the attempt before comparing the password so concurrent requests
  // cannot all observe a count below the threshold and exceed the budget.
  const reservedAttempts =
    user !== null && !unverifiedExpired
      ? await deps.userDatabase.incrementLoginAttempts(user.id)
      : 0;

  // Compare against the real hash even while locked: a correct password still
  // signs in and clears the lock, while a wrong password takes the same cost
  // path for every account state (no lockout oracle).
  const realHash =
    user !== null && !unverifiedExpired && !passwordTooLong && user.password ? user.password : null;
  const hashToCompare = realHash ?? (await getDummyPasswordHash(cfg.passwordHashRounds));
  const isPasswordValid = !passwordTooLong && (await bcrypt.compare(password, hashToCompare));

  if (!user) {
    audit({
      action: 'login',
      status: 'failure',
      metadata: { reason: 'Invalid credentials', identifierHash }
    });
    throw new AuthError('INVALID_CREDENTIALS', 'Invalid Credentials', 401);
  }

  if (unverifiedExpired) {
    audit({
      user: user.id,
      action: 'login',
      status: 'failure',
      metadata: {
        reason: 'Unverified account expired',
        identifierHash
      }
    });
    throw new AuthError('INVALID_CREDENTIALS', 'Invalid Credentials', 401);
  }

  if (!isPasswordValid) {
    const loginAttempts = reservedAttempts;
    const lockStillActive = user.lockoutUntil !== null && user.lockoutUntil > now;
    if (loginAttempts >= cfg.lockoutThreshold && !lockStillActive) {
      const lockoutUntil = new Date(Date.now() + cfg.lockoutDurationMs);
      // Only (re)arm the lock when it is not currently active, so an
      // attacker cannot extend the window indefinitely by continuing to
      // fail. The filter language has no `$or`, so cover both "never
      // locked" and "lock already lapsed" with two conditional writes.
      let lockSet = await deps.userDatabase.findOneAndUpdate(
        { id: user.id, lockoutUntil: null },
        { lockoutUntil }
      );
      if (!lockSet) {
        lockSet = await deps.userDatabase.findOneAndUpdate(
          { id: user.id, lockoutUntil: { $lte: new Date() } },
          { lockoutUntil }
        );
      }
      if (lockSet && deps.email?.sendAccountLocked) {
        sendBestEffort(
          deps.email.sendAccountLocked(
            user.email,
            { lockoutUntil },
            emailOptions(context.requestId, 'account-locked')
          ),
          deps.logger,
          'Account lock notification error:',
          context.requestId
        );
      }
    }
    audit({
      user: user.id,
      action: 'login',
      status: 'failure',
      metadata: { reason: 'Invalid credentials', loginAttempts, identifierHash }
    });
    throw new AuthError('INVALID_CREDENTIALS', 'Invalid Credentials', 401);
  }

  if (user.provider !== 'local') {
    audit({
      user: user.id,
      action: 'login',
      status: 'failure',
      metadata: { reason: `Account uses ${user.provider} login`, provider: user.provider }
    });
    throw new AuthError(
      'INVALID_LOGIN_METHOD',
      `This account uses social login method. Please sign in with respective social login method.`,
      400
    );
  }

  if (cfg.requireEmailVerification && !user.isVerified) {
    audit({
      user: user.id,
      action: 'login',
      status: 'failure',
      metadata: { reason: 'Email not verified' }
    });
    throw new AuthError('EMAIL_NOT_VERIFIED', 'Please verify your email first.', 401);
  }

  const isFirstLogin = user.lastLogin === null || user.lastLogin === undefined;
  const isNewIp = context.ip !== undefined && user.lastIp !== context.ip;
  const shouldNotifyNewLogin = isFirstLogin || isNewIp;

  let updatedUser: User;
  try {
    const updated = await deps.userDatabase.update(user.id, {
      lockoutUntil: null,
      lastLogin: new Date(),
      loginAttempts: 0,
      lastIp: context.ip || null
    });
    updatedUser = updated ?? user;
  } catch (error: unknown) {
    if (error instanceof DuplicateKeyError) {
      const field = error.field || 'field';
      audit({
        user: user.id,
        action: 'login',
        status: 'failure',
        metadata: { reason: `${field} is already taken` }
      });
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
    action: 'login',
    status: 'success'
  });

  return {
    accessToken,
    refreshToken: rtData.rawToken,
    user: toPublicUser(updatedUser)
  };
}

export async function logout(
  context: { rawToken: string } & AuthContext,
  deps: {
    refreshTokenDatabase: RefreshTokenDatabaseAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    logger?: AuditErrorLogger;
  }
): Promise<void> {
  assertRefreshTokenAdapterContract(deps.refreshTokenDatabase);
  const audit = createAuditLogger(context, deps);
  let revokedUserId: string | null = null;
  const rawToken = typeof context.rawToken === 'string' ? context.rawToken : '';

  // Logout is idempotent and needs only the refresh token: an expired access
  // token must not prevent server-side revocation. The whole token family is
  // removed so a concurrent rotation cannot leave a live successor.
  if (rawToken) {
    const lookupId = parseTokenLookupId(rawToken);
    if (lookupId) {
      const stored = await deps.refreshTokenDatabase.findOne(
        { lookupId },
        { includeSensitive: true }
      );
      if (stored && (await verifyRawToken(rawToken, stored.token))) {
        await deps.refreshTokenDatabase.deleteMany({
          family: stored.family,
          user: stored.user
        });
        revokedUserId = stored.user;
      }
    }
  }

  audit({
    user: revokedUserId,
    action: 'logout',
    status: 'success'
  });
}

export async function refresh(
  context: { rawToken: string } & AuthContext,
  deps: {
    refreshTokenDatabase: RefreshTokenDatabaseAdapter;
    userDatabase: UserDatabaseAdapter;
    email?: EmailAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    logger?: AuditErrorLogger;
  },
  config: { jwtSecret: string } & Partial<CredConfig>
): Promise<{ accessToken: string; refreshToken: string }> {
  const cfg = resolveConfig(config);
  assertRefreshTokenAdapterContract(deps.refreshTokenDatabase);
  assertUserAdapterContract(deps.userDatabase);
  const audit = createAuditLogger(context, deps);
  const rawToken = typeof context?.rawToken === 'string' ? context.rawToken : '';
  if (!rawToken) {
    audit({
      action: 'token_refresh',
      status: 'failure',
      metadata: { reason: 'Refresh token not found' }
    });
    // A missing refresh cookie is an authentication failure, not a
    // missing resource, so it maps to 401 like the legacy API.
    throw new AuthError('MISSING_TOKEN', 'Refresh token not found.', 401);
  }
  const lookupId = parseTokenLookupId(rawToken);
  const candidate = lookupId
    ? await deps.refreshTokenDatabase.findOne({ lookupId }, { includeSensitive: true })
    : null;
  const tokenMatches = candidate ? await verifyRawToken(rawToken, candidate.token) : false;

  if (!lookupId || !candidate || !tokenMatches) {
    audit({
      action: 'token_refresh',
      status: 'failure',
      metadata: { reason: 'Invalid or already consumed refresh token' }
    });
    throw new AuthError('REFRESH_TOKEN_NOT_FOUND', 'Invalid token.', 401);
  }

  const now = new Date();
  const rtData = await generateRefreshTokenData(config);
  const encryptedSuccessor = encryptStoredSecret(rtData.rawToken, config.jwtSecret);

  const claimed = await deps.refreshTokenDatabase.findOneAndUpdate(
    { lookupId, consumed: false },
    { consumed: true, rotatedAt: now, successorToken: encryptedSuccessor }
  );
  if (!claimed) {
    const existing = await deps.refreshTokenDatabase.findOne(
      { lookupId },
      { includeSensitive: true }
    );
    if (!existing) {
      audit({
        action: 'token_refresh',
        status: 'failure',
        metadata: { reason: 'Invalid or already consumed refresh token' }
      });
      throw new AuthError('REFRESH_TOKEN_NOT_FOUND', 'Invalid token.', 401);
    }

    // A just-rotated token replayed inside the grace window (two tabs, a
    // retried request) returns the same successor idempotently instead of
    // revoking the whole family. True reuse outside the window is treated as
    // compromise.
    const inGrace =
      isRefreshRotationGrace(existing, cfg.refreshRotationGraceMs, now) &&
      typeof existing.successorToken === 'string' &&
      existing.successorToken.length > 0;
    const storedRawToken = inGrace
      ? decryptStoredSecret(existing.successorToken!, config.jwtSecret)
      : null;

    if (storedRawToken) {
      if (existing.expiresAt < now) {
        audit({
          user: existing.user,
          action: 'token_refresh',
          status: 'failure',
          metadata: { reason: 'Refresh token expired' }
        });
        throw new AuthError('REFRESH_TOKEN_EXPIRED', 'Refresh token expired.', 401);
      }
      const user = await deps.userDatabase.findOne({ id: existing.user });
      if (!user) {
        await deps.refreshTokenDatabase
          .deleteMany({ family: existing.family, user: existing.user })
          .catch(() => {});
        audit({
          action: 'token_refresh',
          status: 'failure',
          metadata: { reason: 'User not found' }
        });
        throw new AuthError('UNEXPECTED_ERROR_OCCURRED', 'User not found.', 500);
      }
      if (!Number.isInteger(existing.tokenVersion) || existing.tokenVersion !== user.tokenVersion) {
        await deps.refreshTokenDatabase
          .deleteMany({ family: existing.family, user: existing.user })
          .catch(() => {});
        audit({
          user: user.id,
          action: 'token_refresh',
          status: 'failure',
          metadata: { reason: 'Refresh token session version is no longer valid' }
        });
        throw new AuthError('REFRESH_TOKEN_NOT_FOUND', 'Invalid token.', 401);
      }
      const graceAccessToken = generateAccessToken(
        {
          id: user.id,
          email: user.email,
          username: user.username,
          tokenVersion: user.tokenVersion
        },
        config.jwtSecret,
        config
      );
      audit({
        user: user.id,
        action: 'token_refresh',
        status: 'success'
      });
      return { accessToken: graceAccessToken, refreshToken: storedRawToken };
    }

    await deps.refreshTokenDatabase
      .deleteMany({ family: existing.family, user: existing.user })
      .catch(() => {});
    const owner = await deps.userDatabase.findOne({ id: existing.user }).catch(() => null);
    if (owner && deps.email?.sendSessionRevoked) {
      sendBestEffort(
        deps.email.sendSessionRevoked(
          owner.email,
          emailOptions(context.requestId, 'session-revoked')
        ),
        deps.logger,
        'Session revocation notification error:',
        context.requestId
      );
    }
    audit({
      user: existing.user,
      action: 'token_refresh',
      status: 'failure',
      metadata: { reason: 'Refresh token reuse detected' }
    });
    throw new AuthError(
      'REFRESH_TOKEN_REUSE_DETECTED',
      'Refresh token reuse detected. All sessions revoked.',
      401
    );
  }

  if (claimed.expiresAt < now) {
    audit({
      user: claimed.user,
      action: 'token_refresh',
      status: 'failure',
      metadata: { reason: 'Refresh token expired' }
    });
    throw new AuthError('REFRESH_TOKEN_EXPIRED', 'Refresh token expired.', 401);
  }
  const user = await deps.userDatabase.findOne({ id: claimed.user });
  if (!user) {
    await deps.refreshTokenDatabase
      .deleteMany({ family: claimed.family, user: claimed.user })
      .catch(() => {});
    audit({
      action: 'token_refresh',
      status: 'failure',
      metadata: { reason: 'User not found' }
    });
    throw new AuthError('UNEXPECTED_ERROR_OCCURRED', 'User not found.', 500);
  }

  if (!Number.isInteger(claimed.tokenVersion) || claimed.tokenVersion !== user.tokenVersion) {
    await deps.refreshTokenDatabase
      .deleteMany({ family: claimed.family, user: claimed.user })
      .catch(() => {});
    audit({
      user: user.id,
      action: 'token_refresh',
      status: 'failure',
      metadata: { reason: 'Refresh token session version is no longer valid' }
    });
    throw new AuthError('REFRESH_TOKEN_NOT_FOUND', 'Invalid token.', 401);
  }

  const successor = await deps.refreshTokenDatabase.create({
    lookupId: rtData.lookupId,
    user: user.id,
    family: claimed.family,
    token: rtData.hashedToken,
    expiresAt: rtData.expiresAt,
    consumed: false,
    tokenVersion: user.tokenVersion
  });
  // `successorToken` is encrypted at rest and only needed in the grace path.
  if (!successor) {
    await deps.refreshTokenDatabase
      .findOneAndUpdate({ lookupId }, { successorToken: null })
      .catch(() => {});
    throw new AuthError('REFRESH_TOKEN_CREATION_FAILED', 'Failed to create refresh token', 500);
  }

  // Re-check the predecessor after issuing the successor to close the window
  // where a concurrent logout removed the family before the successor was
  // written.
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

  audit({
    user: user.id,
    action: 'token_refresh',
    status: 'success'
  });

  return { accessToken, refreshToken: rtData.rawToken };
}

export async function forgotPassword(
  input: { email: string },
  deps: {
    userDatabase: UserDatabaseAdapter;
    email?: EmailAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    logger?: AuditErrorLogger;
  },
  context: AuthContext = {},
  config: Partial<CredConfig> = {}
): Promise<{ message: string }> {
  const cfg = resolveConfig(config);
  assertUserAdapterContract(deps.userDatabase);
  const audit = createAuditLogger(context, deps);
  const message = 'If an account exists, a password reset link has been sent';
  const rawEmail = isRecord(input) ? input.email : undefined;
  if (typeof rawEmail !== 'string' || !rawEmail.trim() || !deps.email) {
    return { message };
  }
  const email = rawEmail.trim().toLowerCase();
  const user = await deps.userDatabase.findOne({ email });
  const now = new Date();

  // Generate token material for every request so unknown/cooldown accounts
  // incur the same bcrypt cost as eligible accounts (anti-enumeration timing).
  const { rawToken, hashedToken, lookupId } = await generateToken(32, config);
  // Validate reset-page configuration before branching so bad config fails the
  // same way whether or not the account exists.
  const resetUrl = buildPasswordResetUrl(cfg, rawToken);

  if (!user) {
    audit({
      action: 'password_reset_request',
      status: 'failure',
      metadata: {
        reason: 'User not found',
        identifierHash: hashAuditIdentifier(email)
      }
    });
    return { message };
  }

  if (user.provider !== 'local') {
    audit({
      user: user.id,
      action: 'password_reset_request',
      status: 'failure',
      metadata: { reason: 'Social login account', provider: user.provider }
    });
    return { message };
  }

  const cooldownCutoff = new Date(now.getTime() - cfg.passwordResetCooldownMs);
  if (
    user.resetPasswordSentAt !== undefined &&
    user.resetPasswordSentAt !== null &&
    user.resetPasswordSentAt > cooldownCutoff
  ) {
    audit({
      user: user.id,
      action: 'password_reset_request',
      status: 'failure',
      metadata: { reason: 'Reset email cooldown active' }
    });
    return { message };
  }

  const oneHourMs = 60 * 60 * 1000;
  const resetWindowAt =
    user.resetPasswordSendWindowAt !== undefined && user.resetPasswordSendWindowAt !== null
      ? user.resetPasswordSendWindowAt
      : null;
  const windowActive =
    resetWindowAt !== null && now.getTime() - resetWindowAt.getTime() < oneHourMs;
  const previousCount = windowActive ? (user.resetPasswordSendCount ?? 0) : 0;
  if (previousCount >= cfg.passwordResetMaxSendsPerHour) {
    audit({
      user: user.id,
      action: 'password_reset_request',
      status: 'failure',
      metadata: { reason: 'Reset email hourly limit reached' }
    });
    return { message };
  }
  const nextCount = previousCount + 1;
  const nextWindowAt = windowActive ? resetWindowAt : now;

  const resetPasswordExpires = new Date(now.getTime() + cfg.resetTokenTtlMs);
  try {
    await deps.userDatabase.update(user.id, {
      resetPasswordToken: hashedToken,
      resetPasswordExpires,
      resetPasswordTokenLookup: lookupId,
      resetPasswordSentAt: now,
      resetPasswordSendCount: nextCount,
      resetPasswordSendWindowAt: nextWindowAt
    });
  } catch (error: unknown) {
    if (error instanceof DuplicateKeyError) {
      const field = error.field || 'field';
      audit({
        user: user.id,
        action: 'password_reset_request',
        status: 'failure',
        metadata: { reason: `${field} is already taken` }
      });
      throw new AuthError('DUPLICATE_KEY', `${field} is already taken`, 400);
    }
    throw error;
  }

  // Never await the mail provider on the forgot-password request path: this
  // keeps response timing independent of provider latency/availability and
  // avoids turning the endpoint into an enumeration or outage amplifier.
  const previousSentAt = user.resetPasswordSentAt ?? null;
  const previousWindowAt = user.resetPasswordSendWindowAt ?? null;
  const previousSendCount = user.resetPasswordSendCount ?? 0;

  void Promise.resolve(
    deps.email.sendPasswordReset(
      user.email,
      resetUrl,
      emailOptions(context.requestId, 'password-reset')
    )
  ).then(
    () => {
      audit({
        user: user.id,
        action: 'password_reset_request',
        status: 'success'
      });
    },
    () => {
      void deps.userDatabase
        .update(user.id, {
          resetPasswordToken: null,
          resetPasswordExpires: null,
          resetPasswordTokenLookup: null,
          resetPasswordSentAt: previousSentAt,
          resetPasswordSendCount: previousSendCount,
          resetPasswordSendWindowAt: previousWindowAt
        })
        .catch(() => {});
      audit({
        user: user.id,
        action: 'password_reset_request',
        status: 'failure',
        metadata: { reason: 'Failed to send password reset email' }
      });
    }
  );

  return { message };
}

export async function resetPassword(
  input: { token: string; newPassword: string },
  deps: {
    userDatabase: UserDatabaseAdapter;
    refreshTokenDatabase: RefreshTokenDatabaseAdapter;
    email?: EmailAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    logger?: AuditErrorLogger;
  },
  context: AuthContext = {},
  config: Partial<CredConfig> = {}
): Promise<{ message: string }> {
  const cfg = resolveConfig(config);
  assertUserAdapterContract(deps.userDatabase);
  assertRefreshTokenAdapterContract(deps.refreshTokenDatabase);
  const audit = createAuditLogger(context, deps);
  const body = requireObject(input);
  if (typeof body.newPassword !== 'string') {
    audit({
      action: 'password_reset',
      status: 'failure',
      metadata: { reason: 'Password does not meet policy' }
    });
    throw new AuthError('INVALID_PASSWORD', 'Password is required', 400);
  }

  const newPassword = normalizePassword(body.newPassword);
  const passwordIssue = validatePasswordPolicy(newPassword);
  if (passwordIssue) {
    audit({
      action: 'password_reset',
      status: 'failure',
      metadata: { reason: 'Password does not meet policy' }
    });
    throw new AuthError('INVALID_PASSWORD', passwordIssue, 400);
  }

  const rawToken = typeof body.token === 'string' ? body.token : '';
  const lookupId = rawToken ? parseTokenLookupId(rawToken) : null;
  const user = lookupId
    ? await deps.userDatabase.findOne(
        { resetPasswordTokenLookup: lookupId },
        { includeSensitive: true }
      )
    : null;
  const tokenMatches = user?.resetPasswordToken
    ? await verifyRawToken(rawToken, user.resetPasswordToken)
    : false;

  if (
    !user ||
    !user.resetPasswordToken ||
    !user.resetPasswordExpires ||
    user.resetPasswordExpires <= new Date() ||
    !tokenMatches
  ) {
    audit({
      action: 'password_reset',
      status: 'failure',
      metadata: { reason: 'Invalid or expired token' }
    });
    throw new AuthError('INVALID_TOKEN', 'Invalid or expired token', 400);
  }

  const hashedPassword = await bcrypt.hash(newPassword, cfg.passwordHashRounds);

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
      resetPasswordSentAt: null,
      resetPasswordSendCount: 0,
      resetPasswordSendWindowAt: null,
      loginAttempts: 0,
      lockoutUntil: null,
      tokenVersion: user.tokenVersion + 1
    }
  );
  if (!updateUser) {
    audit({
      action: 'password_reset',
      status: 'failure',
      metadata: { reason: 'Invalid or expired token' }
    });
    throw new AuthError('INVALID_TOKEN', 'Invalid or expired token', 400);
  }

  sendBestEffort(
    deps.email?.sendPasswordResetCompleted?.(
      updateUser.email,
      emailOptions(context.requestId, 'password-reset-completed')
    ),
    deps.logger,
    'Password reset notification error:',
    context.requestId
  );

  audit({
    user: updateUser.id,
    action: 'password_reset',
    status: 'success'
  });

  return {
    message: 'Password Updated.'
  };
}
