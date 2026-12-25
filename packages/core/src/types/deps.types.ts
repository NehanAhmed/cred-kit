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

export type CreateUserInput = RegisterRequest & {
  verificationToken?: string;
  verificationTokenExpires?: Date;
  verificationTokenLookup?: string | null;
} & Partial<
    Pick<
      User,
      | 'verificationToken'
      | 'verificationTokenExpires'
      | 'verificationTokenLookup'
      | 'verificationSentAt'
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
 */
export interface UserDatabaseAdapter {
  readonly capabilities: AdapterCapabilities;
  findOne(filter: Partial<User>): Promise<User | null>;
  create(user: CreateUserInput): Promise<User>;
  delete(id: string): Promise<void>;
  update(id: string, updates: Partial<User>): Promise<User>;
  findOneByTwoConditions(filter1: Partial<User>, filter2: Partial<User>): Promise<User | null>;
  incrementLoginAttempts(id: string): Promise<number>;
  /**
   * Atomically updates the first user matching `condition`.
   * Returns `null` when no user matches; a no-match must not throw.
   */
  findOneAndUpdate(condition: UserQuery, updates: Partial<User>): Promise<User | null>;
}

export interface RefreshTokenDatabaseAdapter {
  readonly capabilities: AdapterCapabilities;
  findOne(filter: Partial<RefreshToken>): Promise<RefreshToken | null>;
  create(token: RefreshToken): Promise<RefreshToken>;
  delete(token: string): Promise<void>;
  update(id: string, updates: Partial<RefreshToken>): Promise<RefreshToken>;
  /**
   * Atomically updates the first token matching `condition`.
   * Returns `null` when no token matches; a no-match must not throw.
   */
  findOneAndUpdate(
    condition: Partial<RefreshToken>,
    updation: Partial<RefreshToken>
  ): Promise<RefreshToken | null>;
  deleteMany(filter: Partial<RefreshToken>): Promise<void>;
}

export interface EmailAdapter {
  sendEmailVerification(email: string, rawToken: string): Promise<void>;
  /**
   * Sends a password-reset email containing the already-built reset URL. The
   * adapter must not move the token out of the URL fragment.
   */
  sendPasswordReset(email: string, resetUrl: string): Promise<void>;
  /** Optional security notification sent after an OAuth identity is linked. */
  sendOAuthAccountLinked?(email: string, provider: 'google' | 'github'): Promise<void>;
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
    options: { skip: number; limit: number }
  ): Promise<AuditLogInterface[]>;
  /**
   * Returns the number of logs matching `filter`.
   */
  count(filter: AuditLogFilter): Promise<number>;
}

/**
 * Optional sink for audit-write failures. Audit logging is fire-and-forget and
 * must never change the result of the authentication operation that triggered
 * it, so a missing logger simply drops the error.
 */
export interface AuditErrorLogger {
  error(...args: unknown[]): void;
}
