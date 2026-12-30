import type {
  AuditDatabaseAdapter,
  AuditErrorLogger,
  EmailAdapter,
  JWTPayload,
  RefreshTokenDatabaseAdapter,
  UserDatabaseAdapter
} from '@cred-kit/core';

/**
 * The dependency bundle every core service takes. The Express adapter builds
 * the official MongoDB and email adapters from its config, or accepts
 * prebuilt implementations for custom backends, and injects them into core.
 */
export interface CredCoreDeps {
  userDatabase: UserDatabaseAdapter;
  refreshTokenDatabase: RefreshTokenDatabaseAdapter;
  auditDatabase?: AuditDatabaseAdapter;
  /** Email adapter. Optional in email-less deployments. */
  email?: EmailAdapter;
  /** Host logger forwarded to core for best-effort audit/notification errors. */
  logger?: AuditErrorLogger;
}

/** Request metadata forwarded to core's audit logging. */
export interface CredRequestContext {
  ip?: string;
  userAgent?: string;
  requestId?: string;
}

/**
 * Per-request state populated by the auth middleware. `req.user` is also
 * augmented globally for host routes; `res.locals.credUser` remains the
 * router's internal channel so controllers do not depend on the global type.
 */
export interface CredLocals {
  credUser?: JWTPayload;
  credCsrfToken?: string;
  credRequestId?: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /**
       * Verified access-token payload, set by the router's protected routes and
       * by `createAuthGuard`. Undefined on unauthenticated requests.
       */
      user?: JWTPayload;
      /** Correlation id assigned at the cred-kit router boundary. */
      credRequestId?: string;
    }
  }
}

/** OAuth providers supported by the adapter. */
export type CredOAuthProvider = 'google' | 'github';
