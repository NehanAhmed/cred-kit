/**
 * Central configuration for every tunable constant in the cred-kit services.
 *
 * Values here are the single source of truth; service entry points merge a
 * caller-supplied `Partial<CredConfig>` over `defaultConfig`, so hosts can
 * override any lifetime without core re-reading environment variables (core
 * never touches `process.env` — wiring real values stays the host's job).
 *
 * Overrides are validated strictly: unknown keys, explicit `undefined` values,
 * and unsafe bounds fail at startup instead of silently weakening a control.
 */
export interface CredConfig {
  /** Access-token lifetime (jsonwebtoken `expiresIn` string). */
  accessTokenExpiry: string;
  /** Refresh-token lifetime in milliseconds. */
  refreshTokenTtlMs: number;
  /** bcrypt rounds used to hash refresh/verification/reset token secrets. */
  tokenHashRounds: number;
  /** bcrypt rounds used to hash user passwords. */
  passwordHashRounds: number;
  /** Failed-login attempts before the account is locked. */
  lockoutThreshold: number;
  /** How long an account stays locked after hitting the threshold. */
  lockoutDurationMs: number;
  /** Lifetime of email-verification tokens. */
  verificationTokenTtlMs: number;
  /** Lifetime of password-reset tokens. */
  resetTokenTtlMs: number;
  /** Maximum page size accepted by the audit-log listing. */
  auditMaxLimit: number;
  /** Default audit-log page size. */
  auditDefaultLimit: number;
  /** Maximum accepted audit-log page number (bounds skip-based pagination). */
  auditMaxPage: number;
  /** Audit-log retention period in milliseconds (Mongo TTL index). */
  auditRetentionMs: number;
  /** Minimum delay between verification emails for the same account. */
  verificationResendCooldownMs: number;
  /** Maximum verification emails an account may receive per rolling hour. */
  verificationMaxSendsPerHour: number;
  /** Minimum delay between password-reset emails for the same account. */
  passwordResetCooldownMs: number;
  /** Maximum password-reset emails an account may receive per rolling hour. */
  passwordResetMaxSendsPerHour: number;
  /** How long an unverified account is retained before it can be reclaimed. */
  unverifiedAccountTtlMs: number;
  /**
   * Absolute URL of the client reset-password page. The reset token is appended
   * as a URL fragment (`#token=...`), never as a path or query parameter.
   */
  passwordResetPageUrl?: string;
  /** Expected `iss` claim on issued access tokens. */
  jwtIssuer: string;
  /** Expected `aud` claim on issued access tokens. */
  jwtAudience: string;
  /** Idempotency window for a just-rotated refresh token (concurrent tabs). */
  refreshRotationGraceMs: number;
  /** Require verification before a local account can log in. */
  requireEmailVerification: boolean;
  /** Allow local (password) registration and login flows. */
  localAuthEnabled: boolean;
}

export const defaultConfig: CredConfig = {
  accessTokenExpiry: '15m',
  refreshTokenTtlMs: 7 * 24 * 60 * 60 * 1000, // 7 days
  tokenHashRounds: 10,
  passwordHashRounds: 10,
  lockoutThreshold: 5,
  lockoutDurationMs: 15 * 60 * 1000, // 15 minutes
  verificationTokenTtlMs: 24 * 60 * 60 * 1000, // 24 hours
  resetTokenTtlMs: 60 * 60 * 1000, // 1 hour
  auditMaxLimit: 100,
  auditDefaultLimit: 20,
  auditMaxPage: 100,
  auditRetentionMs: 90 * 24 * 60 * 60 * 1000, // 90 days
  verificationResendCooldownMs: 60 * 1000, // 1 minute
  verificationMaxSendsPerHour: 5,
  passwordResetCooldownMs: 60 * 1000, // 1 minute
  passwordResetMaxSendsPerHour: 5,
  unverifiedAccountTtlMs: 7 * 24 * 60 * 60 * 1000, // 7 days
  jwtIssuer: 'cred-kit',
  jwtAudience: 'cred-kit',
  refreshRotationGraceMs: 10 * 1000,
  requireEmailVerification: true,
  localAuthEnabled: true
};

const CONFIG_KEYS = new Set(Object.keys(defaultConfig));
const DAY_MS = 24 * 60 * 60 * 1000;

const configError = (field: string, requirement: string): never => {
  throw new Error(`cred-kit: invalid config "${field}": ${requirement}`);
};

const readString = (field: string, value: unknown): string => {
  if (typeof value !== 'string' || value.trim() === '') {
    return configError(field, 'must be a non-empty string');
  }
  if (value.length > 512) {
    return configError(field, 'is too long');
  }
  return value;
};

const readInteger = (
  field: string,
  value: unknown,
  min: number,
  max: number = Number.MAX_SAFE_INTEGER
): number => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    return configError(field, `must be an integer between ${min} and ${max}`);
  }
  return value;
};

const readBoolean = (field: string, value: unknown): boolean => {
  if (typeof value !== 'boolean') {
    return configError(field, 'must be a boolean');
  }
  return value;
};

const DURATION_PATTERN = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d|w)$/i;
const DURATION_UNIT_MS: Record<string, number> = {
  ms: 1,
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: DAY_MS,
  w: 7 * DAY_MS
};

const readDuration = (field: string, value: unknown): string => {
  const raw = readString(field, value);
  const match = DURATION_PATTERN.exec(raw.trim());
  if (!match) {
    return configError(field, 'must be a duration such as "15m", "1h", or "7d"');
  }
  const amount = Number(match[1]);
  const durationMs = amount * DURATION_UNIT_MS[match[2].toLowerCase()];
  if (!Number.isFinite(durationMs) || durationMs <= 0 || durationMs > 365 * DAY_MS) {
    return configError(field, 'must be a positive duration no greater than 365 days');
  }
  return raw.trim();
};

const readUrl = (field: string, value: unknown): string => {
  const raw = readString(field, value).trim();
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return configError(field, 'must be an absolute URL');
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return configError(field, 'must use http or https');
  }
  return raw;
};

const validateValues = (config: CredConfig): CredConfig => {
  const accessTokenExpiry = readDuration('accessTokenExpiry', config.accessTokenExpiry);
  const refreshTokenTtlMs = readInteger(
    'refreshTokenTtlMs',
    config.refreshTokenTtlMs,
    1,
    365 * DAY_MS
  );
  const tokenHashRounds = readInteger('tokenHashRounds', config.tokenHashRounds, 8, 15);
  const passwordHashRounds = readInteger('passwordHashRounds', config.passwordHashRounds, 10, 15);
  const lockoutThreshold = readInteger('lockoutThreshold', config.lockoutThreshold, 1, 1000);
  const lockoutDurationMs = readInteger(
    'lockoutDurationMs',
    config.lockoutDurationMs,
    1000,
    30 * DAY_MS
  );
  const verificationTokenTtlMs = readInteger(
    'verificationTokenTtlMs',
    config.verificationTokenTtlMs,
    1,
    365 * DAY_MS
  );
  const resetTokenTtlMs = readInteger('resetTokenTtlMs', config.resetTokenTtlMs, 1, 30 * DAY_MS);
  const auditMaxLimit = readInteger('auditMaxLimit', config.auditMaxLimit, 1, 1000);
  const auditDefaultLimit = readInteger(
    'auditDefaultLimit',
    config.auditDefaultLimit,
    1,
    auditMaxLimit
  );
  const auditMaxPage = readInteger('auditMaxPage', config.auditMaxPage, 1, 100_000);
  const auditRetentionMs = readInteger(
    'auditRetentionMs',
    config.auditRetentionMs,
    1000,
    10 * 365 * DAY_MS
  );
  const verificationResendCooldownMs = readInteger(
    'verificationResendCooldownMs',
    config.verificationResendCooldownMs,
    0,
    DAY_MS
  );
  const verificationMaxSendsPerHour = readInteger(
    'verificationMaxSendsPerHour',
    config.verificationMaxSendsPerHour,
    1,
    1000
  );
  const passwordResetCooldownMs = readInteger(
    'passwordResetCooldownMs',
    config.passwordResetCooldownMs,
    0,
    DAY_MS
  );
  const passwordResetMaxSendsPerHour = readInteger(
    'passwordResetMaxSendsPerHour',
    config.passwordResetMaxSendsPerHour,
    1,
    1000
  );
  const unverifiedAccountTtlMs = readInteger(
    'unverifiedAccountTtlMs',
    config.unverifiedAccountTtlMs,
    1,
    365 * DAY_MS
  );
  const jwtIssuer = readString('jwtIssuer', config.jwtIssuer).trim();
  const jwtAudience = readString('jwtAudience', config.jwtAudience).trim();
  const refreshRotationGraceMs = readInteger(
    'refreshRotationGraceMs',
    config.refreshRotationGraceMs,
    0,
    5 * 60 * 1000
  );
  const requireEmailVerification = readBoolean(
    'requireEmailVerification',
    config.requireEmailVerification
  );
  const localAuthEnabled = readBoolean('localAuthEnabled', config.localAuthEnabled);
  const passwordResetPageUrl =
    config.passwordResetPageUrl === undefined
      ? undefined
      : readUrl('passwordResetPageUrl', config.passwordResetPageUrl).trim();

  return {
    accessTokenExpiry,
    refreshTokenTtlMs,
    tokenHashRounds,
    passwordHashRounds,
    lockoutThreshold,
    lockoutDurationMs,
    verificationTokenTtlMs,
    resetTokenTtlMs,
    auditMaxLimit,
    auditDefaultLimit,
    auditMaxPage,
    auditRetentionMs,
    verificationResendCooldownMs,
    verificationMaxSendsPerHour,
    passwordResetCooldownMs,
    passwordResetMaxSendsPerHour,
    unverifiedAccountTtlMs,
    ...(passwordResetPageUrl === undefined ? {} : { passwordResetPageUrl }),
    jwtIssuer,
    jwtAudience,
    refreshRotationGraceMs,
    requireEmailVerification,
    localAuthEnabled
  };
};

/** Validates and merges caller overrides over the defaults, field by field. */
export const resolveConfig = (overrides: Partial<CredConfig> = {}): CredConfig => {
  if (overrides === null || typeof overrides !== 'object' || Array.isArray(overrides)) {
    throw new Error('cred-kit: config overrides must be an object');
  }

  const cleanOverrides: Partial<CredConfig> = {};
  for (const [key, value] of Object.entries(overrides)) {
    // Services accept `{ jwtSecret, ...coreConfig }`; the secret is validated
    // separately and is not part of the tunable config.
    if (key === 'jwtSecret') continue;
    if (!CONFIG_KEYS.has(key) || key === 'passwordResetPageUrl') {
      if (key === 'passwordResetPageUrl') {
        if (value === undefined) {
          throw new Error('cred-kit: config override "passwordResetPageUrl" cannot be undefined');
        }
        cleanOverrides.passwordResetPageUrl = value as string;
        continue;
      }
      throw new Error(`cred-kit: unknown config option "${key}"`);
    }
    if (value === undefined) {
      throw new Error(`cred-kit: config override "${key}" cannot be undefined`);
    }
    (cleanOverrides as Record<string, unknown>)[key] = value;
  }

  return validateValues({ ...defaultConfig, ...cleanOverrides });
};
