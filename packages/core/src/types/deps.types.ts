import { AuditLogInterface } from './audit.types.js';
import { RefreshToken, RegisterRequest, User } from './auth.types.js';

/**
 * A filter value that also supports the comparison operators needed for
 * time-based conditional updates (for example, an unexpired deadline).
 */
export type QueryValue<T> = T | { $gt?: T; $gte?: T; $lt?: T; $lte?: T; $ne?: T };

export type UserQuery = {
  [K in keyof User]?: QueryValue<User[K]>;
};

export type CreateUserInput = RegisterRequest &
  Partial<
    Pick<
      User,
      | 'verificationToken'
      | 'verificationTokenExpires'
      | 'verificationTokenLookup'
      | 'verificationSentAt'
      | 'verificationSendCount'
      | 'verificationSendWindowAt'
      | 'unverifiedExpiresAt'
      | 'tokenVersion'
      | 'provider'
      | 'googleId'
      | 'githubId'
      | 'avatar'
      | 'isVerified'
      | 'resetPasswordToken'
      | 'resetPasswordExpires'
      | 'resetPasswordTokenLookup'
      | 'resetPasswordSentAt'
      | 'resetPasswordSendCount'
      | 'resetPasswordSendWindowAt'
      | 'loginAttempts'
      | 'lockoutUntil'
    >
  >;

/**
 * Capabilities a storage adapter must provide for the authentication security
 * model to hold. Declarations make missing capabilities fail at startup; the
 * conformance suite proves the declared semantics.
 */
export interface AdapterCapabilities {
  readonly contractVersion: 1;
  /** `findOneAndUpdate` is a real atomic compare-and-set operation. */
  readonly atomicCompareAndSet: true;
  /** Native uniqueness violations are translated to `DuplicateKeyError`. */
  readonly uniqueConstraints: true;
  /** `$gt`, `$gte`, `$lt`, `$lte`, and `$ne` filters are supported. */
  readonly queryOperators: true;
}

export const REQUIRED_ADAPTER_CAPABILITIES: AdapterCapabilities = Object.freeze({
  contractVersion: 1,
  atomicCompareAndSet: true,
  uniqueConstraints: true,
  queryOperators: true
} as const);

/**
 * Storage adapters must translate native uniqueness violations (for example,
 * MongoDB error code 11000) into `DuplicateKeyError` from
 * `../errors/duplicate-key-error.js`. Core services never inspect driver
 * specific error codes.
 *
 * `findOneByTwoConditions` matches either condition (OR). It remains for
 * backwards compatibility; callers needing unambiguous identity must validate
 * both identifiers themselves.
 */
export interface AdapterReadOptions {
  /**
   * Return secret fields (password hashes, verification/reset/refresh token
   * hashes) that adapters omit from reads by default.
   */
  includeSensitive?: boolean;
  /**
   * Allow a filter with no identity/equality fields. Adapters fail closed on
   * empty filters by default; administrative callers must opt in explicitly.
   */
  allowEmptyFilter?: boolean;
}

export interface UserDatabaseAdapter {
  readonly capabilities: AdapterCapabilities;
  findOne(filter: Partial<User>, options?: AdapterReadOptions): Promise<User | null>;
  create(user: CreateUserInput): Promise<User>;
  delete(id: string): Promise<void>;
  update(id: string, updates: Partial<User>): Promise<User>;
  /**
   * Legacy lookup matching either condition (OR), returning the first match.
   * Callers needing unambiguous identity must validate both lookups themselves.
   */
  findOneByTwoConditions(filter1: Partial<User>, filter2: Partial<User>): Promise<User | null>;
  incrementLoginAttempts(id: string): Promise<number>;
  /**
   * Atomically updates the first user matching `condition`.
   * Returns `null` when no user matches; a no-match must not throw.
   */
  findOneAndUpdate(
    condition: UserQuery,
    updates: Partial<User>,
    options?: AdapterReadOptions
  ): Promise<User | null>;
}

export interface RefreshTokenDatabaseAdapter {
  readonly capabilities: AdapterCapabilities;
  findOne(
    filter: Partial<RefreshToken>,
    options?: AdapterReadOptions
  ): Promise<RefreshToken | null>;
  create(token: RefreshToken): Promise<RefreshToken>;
  delete(token: string): Promise<void>;
  update(id: string, updates: Partial<RefreshToken>): Promise<RefreshToken>;
  /**
   * Atomically updates the first token matching `condition`.
   * Returns `null` when no token matches; a no-match must not throw.
   */
  findOneAndUpdate(
    condition: Partial<RefreshToken>,
    updation: Partial<RefreshToken>,
    options?: AdapterReadOptions
  ): Promise<RefreshToken | null>;
  deleteMany(filter: Partial<RefreshToken>, options?: AdapterReadOptions): Promise<void>;
}

export interface EmailSendOptions {
  /** Request/correlation key forwarded to providers that support idempotency. */
  idempotencyKey?: string;
}

export interface NewLoginDetails {
  ip?: string | null;
  userAgent?: string | null;
}

export interface EmailAdapter {
  sendEmailVerification(email: string, rawToken: string, options?: EmailSendOptions): Promise<void>;
  /**
   * Sends a password-reset email containing the already-built reset URL. The
   * adapter must not move the token out of the URL fragment.
   */
  sendPasswordReset(email: string, resetUrl: string, options?: EmailSendOptions): Promise<void>;
  /** Optional security notification sent after an OAuth identity is linked. */
  sendOAuthAccountLinked?(email: string, provider: 'google' | 'github'): Promise<void>;
  /** Optional security notification sent after a password change. */
  sendPasswordChanged?(email: string, options?: EmailSendOptions): Promise<void>;
  /** Optional security notification sent after a password reset completes. */
  sendPasswordResetCompleted?(email: string, options?: EmailSendOptions): Promise<void>;
  /** Optional security notification sent after account deletion. */
  sendAccountDeleted?(email: string, options?: EmailSendOptions): Promise<void>;
  /** Optional security notification sent on a first or new-IP login. */
  sendNewLogin?(email: string, details: NewLoginDetails, options?: EmailSendOptions): Promise<void>;
  /** Optional neutral notice sent when registration targets an existing account. */
  sendAccountExists?(email: string, options?: EmailSendOptions): Promise<void>;
  /** Optional security notification sent when an account is locked after failed logins. */
  sendAccountLocked?(
    email: string,
    details: { lockoutUntil: Date },
    options?: EmailSendOptions
  ): Promise<void>;
  /** Optional security notification sent after refresh-token reuse revokes a family. */
  sendSessionRevoked?(email: string, options?: EmailSendOptions): Promise<void>;
}

export interface AuditLogFilter {
  user?: string | null;
}

export interface AuditDatabaseAdapter {
  create(audit: Partial<AuditLogInterface>): Promise<AuditLogInterface>;
  /**
   * Returns the logs matching `filter`, newest first.
   */
  find(
    filter: AuditLogFilter,
    options: { skip: number; limit: number } & AdapterReadOptions
  ): Promise<AuditLogInterface[]>;
  /**
   * Returns the number of logs matching `filter`.
   */
  count(filter: AuditLogFilter, options?: AdapterReadOptions): Promise<number>;
  /**
   * Deletes every log matching `filter`, used when an account is deleted so
   * personal data is not retained for the full audit retention window.
   */
  deleteMany(filter: AuditLogFilter, options?: AdapterReadOptions): Promise<void>;
}

/**
 * Optional sink for audit-write failures. Audit logging is fire-and-forget and
 * must never change the result of the authentication operation that triggered
 * it, so a missing logger simply drops the error.
 */
export interface AuditErrorLogger {
  error(...args: unknown[]): void;
}

/** Request metadata forwarded from the HTTP boundary to services/audits. */
export interface RequestAuditContext {
  ip?: string;
  userAgent?: string;
  requestId?: string;
}
