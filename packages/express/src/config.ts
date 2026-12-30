import {
  assertJwtSecret,
  assertRefreshTokenAdapterContract,
  assertUserAdapterContract,
  resolveConfig as resolveCoreConfig,
  type AuditDatabaseAdapter,
  type CredConfig,
  type EmailAdapter,
  type RefreshTokenDatabaseAdapter,
  type UserDatabaseAdapter
} from '@cred-kit/core';
import type { MongooseStorageOptions } from '@cred-kit/mongo-storage';
import type { emailServiceOptions } from '@cred-kit/smtp';
import type { Store } from 'express-rate-limit';

const PREFIX = '@cred-kit/express';

/** Cookie `sameSite` values accepted by the adapter. */
export type CredSameSite = 'strict' | 'lax' | 'none';

/**
 * Prebuilt storage adapters for hosts that implement the core storage
 * contract themselves (for example a SQL backend).
 */
export interface CredDatabaseConfig {
  /** User storage adapter. */
  user: UserDatabaseAdapter;
  /** Refresh-token storage adapter. */
  refreshToken: RefreshTokenDatabaseAdapter;
  /**
   * Optional audit-log storage adapter. Without it, audit writes are dropped
   * (core's documented fire-and-forget behaviour) and the audit-log route
   * responds with `503`.
   */
  audit?: AuditDatabaseAdapter;
}

/** Connection options for the bundled `@cred-kit/mongo-storage` adapter. */
export type CredMongoStorageOptions = MongooseStorageOptions;

/**
 * Storage configuration: either MongoDB options that the adapter builds into
 * `@cred-kit/mongo-storage`, or prebuilt core adapters for another backend.
 */
export type CredDatabaseInput = CredMongoStorageOptions | CredDatabaseConfig;

/** Options for the bundled `@cred-kit/smtp` email service. */
export type CredEmailServiceOptions = emailServiceOptions;

/**
 * Email configuration: either `@cred-kit/smtp` options that the adapter builds
 * into a core `EmailAdapter`, or a prebuilt adapter.
 */
export type CredEmailInput = CredEmailServiceOptions | EmailAdapter;

/** Resolved storage configuration, normalized for runtime construction. */
export type ResolvedCredDatabase =
  | { kind: 'mongoose'; options: CredMongoStorageOptions }
  | { kind: 'custom'; adapters: CredDatabaseConfig };

/** Resolved email configuration, normalized for runtime construction. */
export type ResolvedCredEmail =
  | { kind: 'email-service'; options: CredEmailServiceOptions }
  | { kind: 'custom'; adapter: EmailAdapter }
  | { kind: 'none' };

export interface CredOAuthProviderConfig {
  clientId: string;
  clientSecret: string;
}

/** Optional OAuth providers. A provider is enabled only when both fields are set. */
export interface CredOAuthConfig {
  google?: CredOAuthProviderConfig;
  github?: CredOAuthProviderConfig;
}

export interface CredCookieConfig {
  /**
   * Access-token cookie name. Defaults to `token`, or `__Host-token` when
   * `cookies.secure` is enabled.
   */
  accessTokenName?: string;
  /**
   * Refresh-token cookie name. Defaults to `refreshToken`, or
   * `__Host-refreshToken` when `cookies.secure` is enabled.
   */
  refreshTokenName?: string;
  /**
   * CSRF cookie name. Defaults to `csrfToken`, or `__Host-csrfToken` when
   * `cookies.secure` is enabled.
   */
  csrfTokenName?: string;
  /**
   * `Secure` flag for auth cookies. Defaults to `NODE_ENV === 'production'`.
   * In production it must be `true` unless `dangerouslyAllowInsecureCookies`
   * is explicitly enabled for local testing.
   */
  secure?: boolean;
  /** SameSite policy for standard auth cookies. Defaults to `strict`. */
  sameSite?: CredSameSite;
  /**
   * Optional cookie domain (for example `.example.com`). Disallowed for
   * `__Host-` cookie names, and rejected in production unless
   * `dangerouslyAllowParentDomainCookies` opts in explicitly.
   */
  domain?: string;
  /**
   * Access-token cookie path. Defaults to the configured `basePath` (or `/`
   * when the router is mounted at the root) so the cookie is not attached to
   * unrelated paths on the same origin.
   */
  accessTokenPath?: string;
  /**
   * Access-token cookie lifetime. Defaults to the parsed `core.accessTokenExpiry`
   * value and may not exceed it.
   */
  accessTokenMaxAgeMs?: number;
  /**
   * Refresh-token cookie lifetime. Defaults to core's `refreshTokenTtlMs`
   * and may not exceed it.
   */
  refreshTokenMaxAgeMs?: number;
  /**
   * CSRF token lifetime. Defaults to two hours (or the refresh-cookie lifetime
   * when shorter) and may not exceed the refresh-cookie lifetime.
   */
  csrfTokenMaxAgeMs?: number;
  /**
   * Separate secret used to encrypt refresh-token cookies (at least 32
   * characters). Defaults to an HKDF-derived key from `jwtSecret` with a
   * refresh-cookie-specific context.
   */
  cookieEncryptionKey?: string;
  /** Key version written into newly encrypted refresh cookies. Defaults to `1`. */
  cookieKeyVersion?: number;
  /**
   * Previous encryption keys kept for decryption during rotation, keyed by
   * the version id previously stored in the cookie.
   */
  cookiePreviousEncryptionKeys?: Record<string, string>;
}

/** Options for the optional health-check route mounted on the router. */
export interface CredHealthConfig {
  /**
   * Whether to mount the health route. Defaults to `true`. Set to `false` to
   * disable the route entirely.
   */
  enabled?: boolean;
  /**
   * Optional host-supplied readiness check. When set, the router calls it on
   * each request and returns `503` if the promise rejects. Otherwise the
   * runtime installs a bounded, cached check against the storage connection
   * (and the bundled mail transport when present).
   */
  check?: () => Promise<void>;
  /**
   * Per-second budget for the health route. Defaults to a 60-second window
   * allowing 30 requests, matching the shipped API.
   */
  rateLimit?: Partial<CredRateLimitRule>;
}

/** Resolved health-check configuration used at runtime. */
export interface ResolvedCredHealthConfig {
  enabled: boolean;
  check: () => Promise<void>;
  rateLimit: CredRateLimitRule;
  /** True when no host-supplied check was provided, so runtime may install its own. */
  usesDefaultCheck: boolean;
}

export interface CredRateLimitRule {
  windowMs: number;
  max: number;
  message: string;
}

export interface CredRateLimits {
  auth: CredRateLimitRule;
  login: CredRateLimitRule;
  register: CredRateLimitRule;
  forgotPassword: CredRateLimitRule;
  refresh: CredRateLimitRule;
  verifyEmail: CredRateLimitRule;
  resendVerification: CredRateLimitRule;
  resetPassword: CredRateLimitRule;
  logout: CredRateLimitRule;
  oauth: CredRateLimitRule;
  profile: CredRateLimitRule;
  profileUpdate: CredRateLimitRule;
}

export type CredRateLimitsInput = {
  [K in keyof CredRateLimits]?: Partial<CredRateLimitRule>;
};

/**
 * Creates one rate-limit store per limiter. Supply a shared backend store
 * (Redis, a database, ...) for multi-process deployments. The factory is
 * called once for each limiter because `express-rate-limit` rejects sharing a
 * single store instance between limiter instances.
 *
 * Each call receives a unique `keyPrefix` string — for example `"auth"` or
 * `"profile-update"` — so that a shared backend can namespace counters by
 * limiter rather than collapsing them into a single bucket.
 */
export type CredRateLimitStoreFactory = (keyPrefix: string) => Store;

/** Minimal logger contract; `console` satisfies it. */
export interface CredErrorLogger {
  error(...args: unknown[]): void;
}

/**
 * Host-supplied configuration for {@link credExpress}.
 *
 * By default the adapter builds the official `@cred-kit/mongo-storage` and
 * `@cred-kit/smtp` implementations from the supplied options and injects them
 * into `@cred-kit/core`. Prebuilt core adapters can be supplied instead when the
 * host uses a different backend.
 */
export interface CredExpressConfig {
  database: CredDatabaseInput;
  /**
   * Email configuration. Omit (or pass `null`/`false`) for email-less mode;
   * this is only valid when `core.requireEmailVerification` is `false`.
   */
  email?: CredEmailInput | null | false;
  /** HS256 signing secret. Must be at least 32 characters (enforced by core). */
  jwtSecret: string;
  /** Frontend origin used for email-verification and OAuth redirects. */
  clientUrl: string;
  /** Public API origin used to build OAuth callback URLs. */
  backendUrl: string;
  /**
   * Public path where this router is mounted. Defaults to `/api`.
   *
   * The same value scopes the refresh cookie and builds OAuth callback URLs,
   * so it must match the path passed to `app.use(...)`.
   */
  basePath?: string;
  oauth?: CredOAuthConfig;
  cookies?: CredCookieConfig;
  rateLimits?: CredRateLimitsInput;
  /**
   * Factory for the rate-limit store. Called once per limiter so each limiter
   * gets its own instance. Defaults to `express-rate-limit`'s in-memory store;
   * supply a shared backend for multi-process deployments.
   */
  rateLimitStoreFactory?: CredRateLimitStoreFactory;
  /** Core tunables (token lifetimes, bcrypt rounds, lockout policy, ...). */
  core?: Partial<CredConfig>;
  /** JSON body limit for the mounted router. Defaults to `10kb`. */
  jsonBodyLimit?: string;
  /** Optional error logger; defaults to `console`. */
  logger?: CredErrorLogger;
  /** Optional health-check route configuration. Enabled by default. */
  health?: CredHealthConfig;
  /**
   * Explicit Express `trust proxy` setting applied by the router. Configure
   * this to match the deployment topology (reverse-proxy hop count or trusted
   * subnet); leaving it unset keeps Express's default and never trusts
   * forwarded headers silently.
   */
  trustProxy?: boolean | number | string;
  /**
   * Escape hatch for local production-mode testing over plain HTTP. Refuses
   * insecure cookies in production by default.
   */
  dangerouslyAllowInsecureCookies?: boolean;
  /**
   * Escape hatch for single-instance production deployments that accept
   * in-memory rate-limit counters. A shared store factory is required in
   * production by default.
   */
  dangerouslyAllowMemoryRateLimit?: boolean;
  /**
   * Escape hatch for production deployments that intentionally share cookies
   * with subdomains. Parent-domain cookies weaken `__Host-` isolation and log a
   * warning when enabled.
   */
  dangerouslyAllowParentDomainCookies?: boolean;
}

export interface ResolvedCredCookieConfig {
  accessTokenName: string;
  refreshTokenName: string;
  csrfTokenName: string;
  secure: boolean;
  sameSite: CredSameSite;
  domain?: string;
  accessTokenPath: string;
  accessTokenMaxAgeMs: number;
  refreshTokenMaxAgeMs: number;
  csrfTokenMaxAgeMs: number;
  cookieEncryptionKey?: string;
  cookieKeyVersion: number;
  cookiePreviousEncryptionKeys: Record<number, string>;
}

/** Fully validated configuration used by the router and controllers. */
export interface ResolvedCredExpressConfig {
  database: ResolvedCredDatabase;
  email: ResolvedCredEmail;
  jwtSecret: string;
  clientUrl: string;
  backendUrl: string;
  basePath: string;
  /** Versioned auth prefix derived from `basePath`, used for links and cookies. */
  authPathPrefix: string;
  oauth: CredOAuthConfig;
  cookies: ResolvedCredCookieConfig;
  rateLimits: CredRateLimits;
  rateLimitStoreFactory?: CredRateLimitStoreFactory;
  core: CredConfig;
  jsonBodyLimit: string;
  logger: CredErrorLogger;
  health: ResolvedCredHealthConfig;
  /** Exact origins accepted by the unsafe-request Origin/Referer check. */
  allowedOrigins: string[];
  trustProxy?: boolean | number | string;
}

/**
 * Default rate limits, matching the shipped API. Each route also passes
 * through the global `auth` or `profile` limiter, so the tighter rule wins.
 */
export const defaultCredRateLimits: CredRateLimits = {
  auth: {
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: 'Too many authentication attempts, please try again later.'
  },
  login: {
    windowMs: 15 * 60 * 1000,
    max: 5,
    message: 'Too many login attempts, please try again in 15 minutes.'
  },
  register: {
    windowMs: 60 * 60 * 1000,
    max: 3,
    message: 'Too many registration attempts, please try again in 60 minutes.'
  },
  forgotPassword: {
    windowMs: 60 * 60 * 1000,
    max: 3,
    message: 'Too many password reset attempts, please try again in 60 minutes.'
  },
  refresh: {
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: 'Too many refresh attempts, please try again in 15 minutes.'
  },
  verifyEmail: {
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: 'Too many verification attempts, please try again later.'
  },
  resendVerification: {
    windowMs: 15 * 60 * 1000,
    max: 5,
    message: 'Too many verification email requests, please try again later.'
  },
  resetPassword: {
    windowMs: 15 * 60 * 1000,
    max: 5,
    message: 'Too many password reset attempts, please try again later.'
  },
  logout: {
    windowMs: 15 * 60 * 1000,
    max: 20,
    message: 'Too many logout attempts, please try again later.'
  },
  oauth: {
    windowMs: 15 * 60 * 1000,
    max: 10,
    message: 'Too many OAuth attempts, please try again later.'
  },
  profile: {
    windowMs: 15 * 60 * 1000,
    max: 50,
    message: 'Too many profile requests, please try again later.'
  },
  profileUpdate: {
    windowMs: 15 * 60 * 1000,
    max: 50,
    message: 'Too many profile update attempts, please try again later.'
  }
};

const AUDIT_ADAPTER_METHODS = ['create', 'find', 'count', 'deleteMany'] as const;
const EMAIL_ADAPTER_METHODS = ['sendEmailVerification', 'sendPasswordReset'] as const;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const readRequiredString = (name: string, value: unknown): string => {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`${PREFIX}: "${name}" is required and must be a non-empty string`);
  }

  return value.trim();
};

const readOptionalString = (name: string, value: unknown): string | undefined => {
  if (value === undefined) return undefined;
  return readRequiredString(name, value);
};

const stripTrailingSlashes = (value: string): string => {
  let end = value.length;

  while (end > 0 && value.charCodeAt(end - 1) === 47 /* '/' */) {
    end -= 1;
  }

  return value.slice(0, end);
};

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

const readUrl = (name: string, value: unknown, isProduction = false): string => {
  const raw = readRequiredString(name, value);

  let url: URL;
  try {
    url = new URL(raw);
  } catch (error) {
    throw new Error(`${PREFIX}: "${name}" must be an absolute URL, received "${raw}"`, {
      cause: error
    });
  }

  if (isProduction) {
    if (url.protocol !== 'https:') {
      throw new Error(
        `${PREFIX}: "${name}" must use https in production, received "${url.protocol}"`
      );
    }
  } else {
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error(`${PREFIX}: "${name}" must use http or https, received "${url.protocol}"`);
    }
    if (url.protocol === 'http:' && !LOOPBACK_HOSTS.has(url.hostname.toLowerCase())) {
      throw new Error(
        `${PREFIX}: "${name}" may only use http for localhost/127.0.0.1 outside production`
      );
    }
  }

  if (url.search !== '' || url.hash !== '') {
    throw new Error(`${PREFIX}: "${name}" must not contain a query string or fragment`);
  }

  return stripTrailingSlashes(url.href);
};

const readBasePath = (value: unknown): string => {
  const raw = readRequiredString('basePath', value);

  if (!raw.startsWith('/')) {
    throw new Error(`${PREFIX}: "basePath" must start with "/", received "${raw}"`);
  }

  if (raw.includes('?') || raw.includes('#') || /\s/.test(raw)) {
    throw new Error(`${PREFIX}: "basePath" must be a plain URL path, received "${raw}"`);
  }

  return stripTrailingSlashes(raw);
};

const readPositiveInteger = (name: string, value: unknown): number => {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new Error(`${PREFIX}: "${name}" must be a positive integer, received "${String(value)}"`);
  }

  return value;
};

const readSecret = (name: string, value: unknown): string => {
  if (typeof value !== 'string' || value.length < 32) {
    throw new Error(`${PREFIX}: "${name}" must be a string of at least 32 characters`);
  }

  return value;
};

const DURATION_UNIT_MS: Record<string, number> = {
  ms: 1,
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
  w: 7 * 24 * 60 * 60 * 1000
};

const parseDurationMs = (name: string, value: string): number => {
  const match = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d|w)$/i.exec(value.trim());
  if (!match) {
    throw new Error(
      `${PREFIX}: "${name}" must be a duration such as "15m", "1h", or "7d", received "${value}"`
    );
  }

  const amount = Number(match[1]);
  const unit = DURATION_UNIT_MS[match[2].toLowerCase()];
  const duration = Math.floor(amount * unit);
  if (!Number.isFinite(duration) || duration <= 0) {
    throw new Error(`${PREFIX}: "${name}" must be a positive duration, received "${value}"`);
  }

  return duration;
};

const siteKey = (url: string): string => {
  const parsed = new URL(url);
  const host = parsed.hostname.toLowerCase();
  const isIp = host.includes(':') || /^\d{1,3}(?:\.\d{1,3}){3}$/.test(host);
  if (isIp || host === 'localhost' || host.endsWith('.localhost')) {
    return `${parsed.protocol}//${host}`;
  }

  const parts = host.split('.');
  const twoPartSuffixes = new Set([
    'co.uk',
    'org.uk',
    'co.jp',
    'com.au',
    'net.au',
    'org.au',
    'com.br',
    'co.in',
    'co.nz',
    'co.za',
    'com.sg',
    'com.mx'
  ]);
  const lastTwo = parts.slice(-2).join('.');
  const registrable =
    twoPartSuffixes.has(lastTwo) && parts.length >= 3
      ? parts.slice(-3).join('.')
      : parts.length <= 2
        ? host
        : lastTwo;

  return `${parsed.protocol}//${registrable}`;
};

const isSameSite = (left: string, right: string): boolean => siteKey(left) === siteKey(right);

const allowedOriginsFor = (clientUrl: string, backendUrl: string): string[] =>
  Array.from(new Set([new URL(clientUrl).origin, new URL(backendUrl).origin]));

const readBoolean = (name: string, value: unknown, fallback: boolean): boolean => {
  if (value === undefined) return fallback;

  if (typeof value !== 'boolean') {
    throw new Error(`${PREFIX}: "${name}" must be a boolean, received "${String(value)}"`);
  }

  return value;
};

const readSameSite = (value: unknown): CredSameSite => {
  if (value === undefined) return 'strict';

  if (value !== 'strict' && value !== 'lax' && value !== 'none') {
    throw new Error(
      `${PREFIX}: "cookies.sameSite" must be "strict", "lax", or "none", received "${String(value)}"`
    );
  }

  return value;
};

/**
 * Validates the subset of `bytes` syntax accepted by `express.json({ limit })`
 * so a typo fails at startup instead of on the first request.
 */
const readBodyLimit = (value: unknown): string => {
  const raw = readRequiredString('jsonBodyLimit', value ?? '10kb');
  const match = /^(\d+(?:\.\d+)?)\s*(b|kb|mb|gb|tb|pb)?$/i.exec(raw);

  if (!match) {
    throw new Error(
      `${PREFIX}: "jsonBodyLimit" must be a size such as "10kb" or "1mb", received "${raw}"`
    );
  }

  const units: Record<string, number> = {
    b: 1,
    kb: 1024,
    mb: 1024 * 1024,
    gb: 1024 ** 3,
    tb: 1024 ** 4,
    pb: 1024 ** 5
  };
  const bytes = Number(match[1]) * units[(match[2] ?? 'b').toLowerCase()];
  if (!Number.isFinite(bytes) || bytes <= 0) {
    throw new Error(`${PREFIX}: "jsonBodyLimit" must be a positive size`);
  }
  if (bytes > 1024 * 1024) {
    throw new Error(`${PREFIX}: "jsonBodyLimit" must not exceed "1mb", received "${raw}"`);
  }

  return raw;
};

const assertAdapter = (name: string, value: unknown, methods: readonly string[]): void => {
  if (!isRecord(value)) {
    throw new Error(`${PREFIX}: "${name}" adapter is required`);
  }

  const missing = methods.filter((method) => typeof value[method] !== 'function');

  if (missing.length > 0) {
    throw new Error(
      `${PREFIX}: "${name}" adapter is missing required method(s): ${missing.join(', ')}`
    );
  }
};

const hasDatabaseOptions = (value: Record<string, unknown>): boolean =>
  value.uri !== undefined || value.connection !== undefined;

const hasDatabaseAdapters = (value: Record<string, unknown>): boolean =>
  value.user !== undefined || value.refreshToken !== undefined || value.audit !== undefined;

/**
 * Normalizes the two supported storage inputs into a runtime instruction:
 * build the bundled Mongo adapter, or use host-supplied core adapters.
 */
const readStorageExtras = (value: Record<string, unknown>) => {
  const auditRetentionMs =
    value.auditRetentionMs === undefined
      ? undefined
      : readPositiveInteger('database.auditRetentionMs', value.auditRetentionMs);
  if (value.mongooseOptions !== undefined && !isRecord(value.mongooseOptions)) {
    throw new Error(`${PREFIX}: "database.mongooseOptions" must be an object`);
  }
  return {
    ...(auditRetentionMs === undefined ? {} : { auditRetentionMs }),
    ...(value.mongooseOptions === undefined
      ? {}
      : { mongooseOptions: value.mongooseOptions as CredMongoStorageOptions['mongooseOptions'] })
  };
};

const resolveDatabase = (value: unknown): ResolvedCredDatabase => {
  if (!isRecord(value)) {
    throw new Error(`${PREFIX}: "database" is required`);
  }

  const hasOptions = hasDatabaseOptions(value);
  const hasAdapters = hasDatabaseAdapters(value);

  if (hasOptions && hasAdapters) {
    throw new Error(
      `${PREFIX}: "database" cannot combine "uri"/"connection" options with prebuilt adapters`
    );
  }

  if (hasOptions) {
    const extras = readStorageExtras(value);
    if (value.uri !== undefined && value.connection !== undefined) {
      throw new Error(`${PREFIX}: "database" must set either "uri" or "connection", not both`);
    }

    if (value.uri !== undefined) {
      return {
        kind: 'mongoose',
        options: {
          uri: readRequiredString('database.uri', value.uri),
          ...extras
        } as CredMongoStorageOptions
      };
    }

    if (!isRecord(value.connection) || typeof value.connection.asPromise !== 'function') {
      throw new Error(`${PREFIX}: "database.connection" must be a Mongoose Connection`);
    }

    return {
      kind: 'mongoose',
      options: { connection: value.connection, ...extras } as unknown as CredMongoStorageOptions
    };
  }

  if (hasAdapters) {
    if (!isRecord(value.user)) {
      throw new Error(`${PREFIX}: "database.user" adapter is required`);
    }
    if (!isRecord(value.refreshToken)) {
      throw new Error(`${PREFIX}: "database.refreshToken" adapter is required`);
    }

    // Storage contracts are stronger than method presence: the adapter must
    // declare the capabilities (atomic compare-and-set, unique constraints,
    // query operators) the security model depends on.
    assertUserAdapterContract(value.user as unknown as UserDatabaseAdapter);
    assertRefreshTokenAdapterContract(value.refreshToken as unknown as RefreshTokenDatabaseAdapter);

    if (value.audit !== undefined) {
      assertAdapter('database.audit', value.audit, AUDIT_ADAPTER_METHODS);
    }

    return {
      kind: 'custom',
      adapters: {
        user: value.user as unknown as UserDatabaseAdapter,
        refreshToken: value.refreshToken as unknown as RefreshTokenDatabaseAdapter,
        audit: value.audit as unknown as AuditDatabaseAdapter | undefined
      }
    };
  }

  throw new Error(
    `${PREFIX}: "database" must provide MongoDB options ("uri" or "connection") or prebuilt adapters ("user" and "refreshToken")`
  );
};

/**
 * Normalizes the two supported email inputs into a runtime instruction: build
 * the bundled `@cred-kit/smtp` service, or use a host-supplied core adapter.
 */
const resolveEmail = (
  value: unknown,
  context: {
    authPathPrefix: string;
    resetTokenTtlMs: number;
    logger: CredErrorLogger;
    isProduction: boolean;
  }
): ResolvedCredEmail => {
  if (value === undefined || value === null || value === false) {
    return { kind: 'none' };
  }
  if (!isRecord(value)) {
    throw new Error(`${PREFIX}: "email" must be an object, false, null, or omitted`);
  }

  const hasAdapterShape =
    value.sendEmailVerification !== undefined || value.sendPasswordReset !== undefined;

  if (hasAdapterShape) {
    assertAdapter('email', value, EMAIL_ADAPTER_METHODS);
    return { kind: 'custom', adapter: value as unknown as EmailAdapter };
  }

  if (value.EMAIL_FROM === undefined && value.BACKEND_URL === undefined) {
    throw new Error(
      `${PREFIX}: "email" must provide email service options ("EMAIL_FROM" and "BACKEND_URL") or a prebuilt EmailAdapter`
    );
  }

  if (
    value.authPathPrefix !== undefined &&
    readRequiredString('email.authPathPrefix', value.authPathPrefix) !== context.authPathPrefix
  ) {
    throw new Error(
      `${PREFIX}: "email.authPathPrefix" must match "${context.authPathPrefix}" derived from "basePath"`
    );
  }
  if (
    value.resetTokenTtlMs !== undefined &&
    readPositiveInteger('email.resetTokenTtlMs', value.resetTokenTtlMs) !== context.resetTokenTtlMs
  ) {
    throw new Error(
      `${PREFIX}: "email.resetTokenTtlMs" must match "core.resetTokenTtlMs" (${context.resetTokenTtlMs}ms)`
    );
  }
  if (value.logger !== undefined && !isRecord(value.logger)) {
    throw new Error(`${PREFIX}: "email.logger" must be an object`);
  }

  return {
    kind: 'email-service',
    options: {
      ...value,
      EMAIL_FROM: readRequiredString('email.EMAIL_FROM', value.EMAIL_FROM),
      BACKEND_URL: readUrl('email.BACKEND_URL', value.BACKEND_URL, context.isProduction),
      authPathPrefix: context.authPathPrefix,
      resetTokenTtlMs: context.resetTokenTtlMs,
      logger: value.logger ?? context.logger
    } as unknown as CredEmailServiceOptions
  };
};

const resolveCookies = (
  overrides: CredCookieConfig | undefined,
  core: CredConfig,
  isProduction: boolean,
  basePath: string,
  options: {
    dangerouslyAllowInsecureCookies: boolean;
    dangerouslyAllowParentDomainCookies: boolean;
    logger: CredErrorLogger;
  }
): ResolvedCredCookieConfig => {
  if (overrides !== undefined && !isRecord(overrides)) {
    throw new Error(`${PREFIX}: "cookies" must be an object`);
  }

  const input: CredCookieConfig = overrides ?? {};
  const secure = readBoolean('cookies.secure', input.secure, isProduction);

  if (isProduction && !secure && !options.dangerouslyAllowInsecureCookies) {
    throw new Error(
      `${PREFIX}: "cookies.secure" must be true in production; set "dangerouslyAllowInsecureCookies" only for local testing`
    );
  }

  const sameSite = readSameSite(input.sameSite);

  if (sameSite === 'none' && !secure) {
    throw new Error(
      `${PREFIX}: "cookies.sameSite" cannot be "none" while "cookies.secure" is false`
    );
  }

  const accessTokenName = readRequiredString(
    'cookies.accessTokenName',
    input.accessTokenName ?? (secure ? '__Host-token' : 'token')
  );
  const refreshTokenName = readRequiredString(
    'cookies.refreshTokenName',
    input.refreshTokenName ?? (secure ? '__Host-refreshToken' : 'refreshToken')
  );
  const csrfTokenName = readRequiredString(
    'cookies.csrfTokenName',
    input.csrfTokenName ?? (secure ? '__Host-csrfToken' : 'csrfToken')
  );
  const usesHostPrefix = [accessTokenName, refreshTokenName, csrfTokenName].some((name) =>
    name.startsWith('__Host-')
  );
  const domain = readOptionalString('cookies.domain', input.domain);

  if (usesHostPrefix) {
    if (!secure) {
      throw new Error(`${PREFIX}: "__Host-" cookies require "cookies.secure": true`);
    }
    if (domain !== undefined) {
      throw new Error(`${PREFIX}: "__Host-" cookies cannot be combined with "cookies.domain"`);
    }
  }

  if (domain !== undefined) {
    if (isProduction && !options.dangerouslyAllowParentDomainCookies) {
      throw new Error(
        `${PREFIX}: "cookies.domain" is not allowed in production unless "dangerouslyAllowParentDomainCookies" is enabled`
      );
    }
    if (isProduction && options.dangerouslyAllowParentDomainCookies) {
      options.logger.error(
        `${PREFIX}: warning: parent-domain cookies are enabled in production and weaken cookie isolation`
      );
    }
  }

  const accessTokenPath = readRequiredString(
    'cookies.accessTokenPath',
    input.accessTokenPath ??
      (accessTokenName.startsWith('__Host-') || basePath === '' ? '/' : basePath)
  );

  if (!accessTokenPath.startsWith('/')) {
    throw new Error(`${PREFIX}: "cookies.accessTokenPath" must start with "/"`);
  }

  if (accessTokenName.startsWith('__Host-') && accessTokenPath !== '/') {
    throw new Error(`${PREFIX}: "__Host-" cookies require "cookies.accessTokenPath" to be "/"`);
  }

  const accessTokenExpiresInMs = parseDurationMs('core.accessTokenExpiry', core.accessTokenExpiry);
  const accessTokenMaxAgeMs = readPositiveInteger(
    'cookies.accessTokenMaxAgeMs',
    input.accessTokenMaxAgeMs ?? accessTokenExpiresInMs
  );
  if (accessTokenMaxAgeMs > accessTokenExpiresInMs) {
    throw new Error(
      `${PREFIX}: "cookies.accessTokenMaxAgeMs" cannot exceed the access-token lifetime (${accessTokenExpiresInMs}ms)`
    );
  }

  const refreshTokenMaxAgeMs = readPositiveInteger(
    'cookies.refreshTokenMaxAgeMs',
    input.refreshTokenMaxAgeMs ?? core.refreshTokenTtlMs
  );
  if (refreshTokenMaxAgeMs > core.refreshTokenTtlMs) {
    throw new Error(
      `${PREFIX}: "cookies.refreshTokenMaxAgeMs" cannot exceed "core.refreshTokenTtlMs" (${core.refreshTokenTtlMs}ms)`
    );
  }

  const csrfTokenMaxAgeMs = readPositiveInteger(
    'cookies.csrfTokenMaxAgeMs',
    input.csrfTokenMaxAgeMs ?? Math.min(2 * 60 * 60 * 1000, refreshTokenMaxAgeMs)
  );
  if (csrfTokenMaxAgeMs > refreshTokenMaxAgeMs) {
    throw new Error(
      `${PREFIX}: "cookies.csrfTokenMaxAgeMs" cannot exceed "cookies.refreshTokenMaxAgeMs" (${refreshTokenMaxAgeMs}ms)`
    );
  }

  const cookieEncryptionKey =
    input.cookieEncryptionKey === undefined
      ? undefined
      : readSecret('cookies.cookieEncryptionKey', input.cookieEncryptionKey);
  const cookieKeyVersion = readPositiveInteger(
    'cookies.cookieKeyVersion',
    input.cookieKeyVersion ?? 1
  );
  const previousKeys: Record<number, string> = {};
  if (input.cookiePreviousEncryptionKeys !== undefined) {
    if (!isRecord(input.cookiePreviousEncryptionKeys)) {
      throw new Error(`${PREFIX}: "cookies.cookiePreviousEncryptionKeys" must be an object`);
    }
    for (const [keyVersion, secret] of Object.entries(input.cookiePreviousEncryptionKeys)) {
      if (!/^[1-9]\d*$/.test(keyVersion)) {
        throw new Error(
          `${PREFIX}: "cookies.cookiePreviousEncryptionKeys" keys must be positive integers`
        );
      }
      const version = Number(keyVersion);
      if (version === cookieKeyVersion) {
        throw new Error(
          `${PREFIX}: "cookies.cookiePreviousEncryptionKeys" cannot reuse the current key version (${cookieKeyVersion})`
        );
      }
      previousKeys[version] = readSecret(
        `cookies.cookiePreviousEncryptionKeys.${keyVersion}`,
        secret
      );
    }
  }

  return {
    accessTokenName,
    refreshTokenName,
    csrfTokenName,
    secure,
    sameSite,
    ...(domain === undefined ? {} : { domain }),
    accessTokenPath,
    accessTokenMaxAgeMs,
    refreshTokenMaxAgeMs,
    csrfTokenMaxAgeMs,
    cookieEncryptionKey,
    cookieKeyVersion,
    cookiePreviousEncryptionKeys: previousKeys
  };
};

const resolveOAuth = (oauth: CredOAuthConfig | undefined): CredOAuthConfig => {
  if (oauth === undefined) return {};

  if (!isRecord(oauth)) {
    throw new Error(`${PREFIX}: "oauth" must be an object`);
  }

  const resolved: CredOAuthConfig = {};

  for (const provider of ['google', 'github'] as const) {
    const providerConfig = oauth[provider];
    if (providerConfig === undefined) continue;

    if (!isRecord(providerConfig)) {
      throw new Error(`${PREFIX}: "oauth.${provider}" must be an object`);
    }

    resolved[provider] = {
      clientId: readRequiredString(`oauth.${provider}.clientId`, providerConfig.clientId),
      clientSecret: readRequiredString(
        `oauth.${provider}.clientSecret`,
        providerConfig.clientSecret
      )
    };
  }

  return resolved;
};

const resolveRateLimitRule = (
  name: keyof CredRateLimits,
  defaults: CredRateLimitRule,
  override: Partial<CredRateLimitRule> | undefined
): CredRateLimitRule => {
  if (override !== undefined && !isRecord(override)) {
    throw new Error(`${PREFIX}: "rateLimits.${name}" must be an object`);
  }

  const value = { ...defaults, ...(override ?? {}) };

  return {
    windowMs: readPositiveInteger(`rateLimits.${name}.windowMs`, value.windowMs),
    max: readPositiveInteger(`rateLimits.${name}.max`, value.max),
    message: readRequiredString(`rateLimits.${name}.message`, value.message)
  };
};

/** Merges caller overrides over the default rate-limit table. */
export const resolveCredRateLimits = (overrides: CredRateLimitsInput = {}): CredRateLimits => {
  if (!isRecord(overrides)) {
    throw new Error(`${PREFIX}: "rateLimits" must be an object`);
  }

  return {
    auth: resolveRateLimitRule('auth', defaultCredRateLimits.auth, overrides.auth),
    login: resolveRateLimitRule('login', defaultCredRateLimits.login, overrides.login),
    register: resolveRateLimitRule('register', defaultCredRateLimits.register, overrides.register),
    forgotPassword: resolveRateLimitRule(
      'forgotPassword',
      defaultCredRateLimits.forgotPassword,
      overrides.forgotPassword
    ),
    refresh: resolveRateLimitRule('refresh', defaultCredRateLimits.refresh, overrides.refresh),
    verifyEmail: resolveRateLimitRule(
      'verifyEmail',
      defaultCredRateLimits.verifyEmail,
      overrides.verifyEmail
    ),
    resendVerification: resolveRateLimitRule(
      'resendVerification',
      defaultCredRateLimits.resendVerification,
      overrides.resendVerification
    ),
    resetPassword: resolveRateLimitRule(
      'resetPassword',
      defaultCredRateLimits.resetPassword,
      overrides.resetPassword
    ),
    logout: resolveRateLimitRule('logout', defaultCredRateLimits.logout, overrides.logout),
    oauth: resolveRateLimitRule('oauth', defaultCredRateLimits.oauth, overrides.oauth),
    profile: resolveRateLimitRule('profile', defaultCredRateLimits.profile, overrides.profile),
    profileUpdate: resolveRateLimitRule(
      'profileUpdate',
      defaultCredRateLimits.profileUpdate,
      overrides.profileUpdate
    )
  };
};

const resolveLogger = (logger: CredErrorLogger | undefined): CredErrorLogger => {
  if (logger === undefined) return console;

  if (!isRecord(logger) || typeof logger.error !== 'function') {
    throw new Error(`${PREFIX}: "logger" must expose an error(...args) method`);
  }

  return logger;
};

const resolveRateLimitStoreFactory = (
  factory: CredRateLimitStoreFactory | undefined
): CredRateLimitStoreFactory | undefined => {
  if (factory === undefined) return undefined;

  if (typeof factory !== 'function') {
    throw new Error(`${PREFIX}: "rateLimitStoreFactory" must be a function`);
  }

  return factory;
};

const HEALTH_RATE_LIMIT_DEFAULTS: CredRateLimitRule = {
  windowMs: 60 * 1000,
  max: 30,
  message: 'Too many health checks, please try again later.'
};

const resolveHealth = (userHealth: CredHealthConfig | undefined): ResolvedCredHealthConfig => {
  if (
    userHealth !== undefined &&
    (typeof userHealth !== 'object' || userHealth === null || Array.isArray(userHealth))
  ) {
    throw new Error(`${PREFIX}: "health" must be an object or omitted`);
  }

  if (userHealth?.check !== undefined && typeof userHealth.check !== 'function') {
    throw new Error(`${PREFIX}: "health.check" must be a function`);
  }

  if (userHealth?.rateLimit !== undefined && !isRecord(userHealth.rateLimit)) {
    throw new Error(`${PREFIX}: "health.rateLimit" must be an object`);
  }

  const enabled = readBoolean('health.enabled', userHealth?.enabled, true);
  const rateLimitInput = userHealth?.rateLimit ?? {};
  const rateLimit: CredRateLimitRule = {
    windowMs: readPositiveInteger(
      'health.rateLimit.windowMs',
      rateLimitInput.windowMs ?? HEALTH_RATE_LIMIT_DEFAULTS.windowMs
    ),
    max: readPositiveInteger(
      'health.rateLimit.max',
      rateLimitInput.max ?? HEALTH_RATE_LIMIT_DEFAULTS.max
    ),
    message: readRequiredString(
      'health.rateLimit.message',
      rateLimitInput.message ?? HEALTH_RATE_LIMIT_DEFAULTS.message
    )
  };

  const usesDefaultCheck = userHealth?.check === undefined;
  const defaultCheck = (): Promise<void> => Promise.resolve();

  return {
    enabled,
    check: userHealth?.check ?? defaultCheck,
    rateLimit,
    usesDefaultCheck
  };
};

const resolveTrustProxy = (value: unknown): boolean | number | string | undefined => {
  if (value === undefined) return undefined;

  if (typeof value === 'boolean') return value;

  if (typeof value === 'number') {
    if (!Number.isInteger(value) || value < 0) {
      throw new Error(`${PREFIX}: "trustProxy" must be a non-negative integer hop count`);
    }
    return value;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (trimmed === '') {
      throw new Error(`${PREFIX}: "trustProxy" must not be an empty string`);
    }
    return trimmed;
  }

  throw new Error(`${PREFIX}: "trustProxy" must be a boolean, number, or string`);
};

/**
 * Validates a user configuration and fills in defaults.
 *
 * Throws a descriptive error before any route is mounted so configuration
 * mistakes surface at startup rather than on the first request.
 */
export const resolveCredConfig = (userConfig: CredExpressConfig): ResolvedCredExpressConfig => {
  if (!isRecord(userConfig)) {
    throw new Error(`${PREFIX}: configuration object is required`);
  }

  const database = resolveDatabase(userConfig.database);
  const isProduction = process.env.NODE_ENV === 'production';
  const dangerouslyAllowInsecureCookies = readBoolean(
    'dangerouslyAllowInsecureCookies',
    userConfig.dangerouslyAllowInsecureCookies,
    false
  );
  const dangerouslyAllowMemoryRateLimit = readBoolean(
    'dangerouslyAllowMemoryRateLimit',
    userConfig.dangerouslyAllowMemoryRateLimit,
    false
  );
  const dangerouslyAllowParentDomainCookies = readBoolean(
    'dangerouslyAllowParentDomainCookies',
    userConfig.dangerouslyAllowParentDomainCookies,
    false
  );
  const trustProxy = resolveTrustProxy(userConfig.trustProxy);

  const jwtSecretCheck = (): void => {
    if (typeof userConfig.jwtSecret !== 'string') {
      throw new Error(`${PREFIX}: "jwtSecret" is required and must be a string`);
    }

    try {
      assertJwtSecret(userConfig.jwtSecret);
    } catch (error) {
      throw new Error(
        `${PREFIX}: ${error instanceof Error ? error.message : 'invalid "jwtSecret" configuration'}`,
        { cause: error }
      );
    }
  };
  jwtSecretCheck();

  const clientUrl = readUrl('clientUrl', userConfig.clientUrl, isProduction);
  const backendUrl = readUrl('backendUrl', userConfig.backendUrl, isProduction);
  const passwordResetPageUrl =
    userConfig.core?.passwordResetPageUrl !== undefined
      ? readUrl('core.passwordResetPageUrl', userConfig.core.passwordResetPageUrl, isProduction)
      : `${clientUrl}/reset-password`;
  const core: CredConfig = {
    ...resolveCoreConfig(userConfig.core),
    passwordResetPageUrl
  };
  const basePath = readBasePath(userConfig.basePath ?? '/api');
  const authPathPrefix = `${basePath}/auth`;
  const logger = resolveLogger(userConfig.logger);
  const email = resolveEmail(userConfig.email, {
    authPathPrefix,
    resetTokenTtlMs: core.resetTokenTtlMs,
    logger,
    isProduction
  });
  const cookies = resolveCookies(userConfig.cookies, core, isProduction, basePath, {
    dangerouslyAllowInsecureCookies,
    dangerouslyAllowParentDomainCookies,
    logger
  });

  if (email.kind === 'none' && core.requireEmailVerification) {
    throw new Error(`${PREFIX}: "email" is required when "core.requireEmailVerification" is true`);
  }

  const rateLimitStoreFactory = resolveRateLimitStoreFactory(userConfig.rateLimitStoreFactory);
  if (isProduction && rateLimitStoreFactory === undefined && !dangerouslyAllowMemoryRateLimit) {
    throw new Error(
      `${PREFIX}: "rateLimitStoreFactory" is required in production; set "dangerouslyAllowMemoryRateLimit" to accept in-memory counters`
    );
  }

  if (!isSameSite(clientUrl, backendUrl) && cookies.sameSite !== 'none') {
    throw new Error(
      `${PREFIX}: "clientUrl" and "backendUrl" are cross-site; configure "cookies.sameSite": "none" with "cookies.secure": true`
    );
  }

  const resolvedDatabase: ResolvedCredDatabase =
    database.kind === 'mongoose'
      ? {
          kind: 'mongoose',
          options: {
            ...database.options,
            auditRetentionMs:
              database.options.auditRetentionMs ??
              readPositiveInteger('core.auditRetentionMs', core.auditRetentionMs)
          } as CredMongoStorageOptions
        }
      : database;

  return {
    database: resolvedDatabase,
    email,
    jwtSecret: userConfig.jwtSecret,
    clientUrl,
    backendUrl,
    basePath,
    authPathPrefix,
    oauth: resolveOAuth(userConfig.oauth),
    cookies,
    rateLimits: resolveCredRateLimits(userConfig.rateLimits),
    rateLimitStoreFactory,
    core,
    jsonBodyLimit: readBodyLimit(userConfig.jsonBodyLimit),
    logger,
    health: resolveHealth(userConfig.health),
    allowedOrigins: allowedOriginsFor(clientUrl, backendUrl),
    ...(trustProxy === undefined ? {} : { trustProxy })
  };
};

/** Builds the config object expected by core's token-issuing services. */
export const createCoreAuthConfig = (
  config: ResolvedCredExpressConfig
): { jwtSecret: string } & CredConfig => ({
  jwtSecret: config.jwtSecret,
  ...config.core
});
