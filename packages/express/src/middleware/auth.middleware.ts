import {
  assertJwtSecret,
  assertUserAdapterContract,
  verifyAccessToken,
  type CredConfig,
  type JWTPayload,
  type UserDatabaseAdapter
} from '@cred-kit/core';
import type { RequestHandler } from 'express';
import type { ResolvedCredExpressConfig } from '../config.js';
import { sendError } from '../helpers/api.helper.js';
import { readCookie, setAuthenticatedUser } from '../helpers/request.helper.js';
import { recordSecurityAudit, type SecurityAuditDeps } from '../helpers/security-audit.helper.js';

/**
 * Returns whether the session represented by a verified access-token payload
 * is still valid. Hosts with a custom revocation store can use this instead of
 * supplying a `UserDatabaseAdapter`.
 */
export type CredSessionVerifier = (payload: JWTPayload) => Promise<boolean>;

/** Options for {@link createAuthGuard}. */
export interface CredAuthGuardOptions {
  /** HS256 signing secret used to verify the access token. Must meet core's strength policy. */
  jwtSecret: string;
  /** Access-token cookie name. Defaults to `token` (use the configured `cookies.accessTokenName`). */
  cookieName?: string;
  /** Expected token issuer (`iss`). Defaults to core's default `cred-kit`. */
  jwtIssuer?: string;
  /** Expected token audience (`aud`). Defaults to core's default `cred-kit`. */
  jwtAudience?: string;
  /**
   * User adapter used to check that the account still exists, is verified,
   * and has the same `tokenVersion` as the access token.
   */
  userDatabase?: UserDatabaseAdapter;
  /**
   * Custom session checker, for hosts that do not expose a user adapter.
   * Exactly one of `userDatabase` or `verifySession` is required.
   */
  verifySession?: CredSessionVerifier;
  /** Optional audit adapter for authentication-boundary events. */
  auditDatabase?: SecurityAuditDeps['auditDatabase'];
  /** Optional logger for best-effort audit write failures. */
  logger?: SecurityAuditDeps['logger'];
}

const createUserDatabaseVerifier =
  (userDatabase: UserDatabaseAdapter): CredSessionVerifier =>
  async (payload) => {
    const user = await userDatabase.findOne({ id: payload.id });

    return (
      user !== null &&
      user.isVerified &&
      Number.isInteger(user.tokenVersion) &&
      user.tokenVersion === payload.tokenVersion
    );
  };

const createAuthMiddleware = (
  jwtSecret: string,
  accessTokenCookieName: string,
  verifySession: CredSessionVerifier,
  verifyConfig: Partial<CredConfig>,
  auditDeps?: SecurityAuditDeps
): RequestHandler => {
  return async (req, res, next) => {
    const token = readCookie(req, accessTokenCookieName);

    if (!token) {
      recordSecurityAudit(req, auditDeps, 'invalid_token', {
        reason: 'Missing access token',
        method: req.method,
        path: req.path
      });
      sendError(res, 'Unauthorized', 401);
      return;
    }

    let payload: JWTPayload;
    try {
      payload = verifyAccessToken(token, jwtSecret, verifyConfig);
    } catch {
      recordSecurityAudit(req, auditDeps, 'invalid_token', {
        reason: 'Invalid or expired access token',
        method: req.method,
        path: req.path
      });
      sendError(res, 'Invalid token', 401);
      return;
    }

    let sessionValid = false;
    try {
      sessionValid = await verifySession(payload);
    } catch {
      // A storage failure must never turn into an authenticated request.
      sessionValid = false;
    }

    if (!sessionValid) {
      recordSecurityAudit(req, auditDeps, 'authorization_failure', {
        reason: 'Session is no longer valid',
        method: req.method,
        path: req.path
      });
      sendError(res, 'Invalid token', 401);
      return;
    }

    req.user = payload;
    setAuthenticatedUser(res, payload);
    next();
  };
};

/** Builds the auth middleware used by the router's protected routes. */
export const createRequireAuth = (
  config: ResolvedCredExpressConfig,
  userDatabase: UserDatabaseAdapter,
  auditDeps?: SecurityAuditDeps
): RequestHandler => {
  assertUserAdapterContract(userDatabase);

  return createAuthMiddleware(
    config.jwtSecret,
    config.cookies.accessTokenName,
    createUserDatabaseVerifier(userDatabase),
    { jwtIssuer: config.core.jwtIssuer, jwtAudience: config.core.jwtAudience },
    auditDeps
  );
};

/**
 * Exported auth guard for host routes outside the cred-kit router.
 *
 * ```ts
 * const guard = createAuthGuard({
 *   jwtSecret: process.env.JWT_SECRET!,
 *   userDatabase
 * });
 *
 * app.get('/dashboard', guard, (req, res) => {
 *   res.json({ user: req.user });
 * });
 * ```
 *
 * The guard reads the access-token cookie itself, so the host does not need to
 * mount `cookie-parser` first. Verifying the signature is not enough: the
 * account must still exist, be verified, and carry the same `tokenVersion`, so
 * password resets, password changes, provider changes, and account deletion
 * invalidate existing access tokens.
 */
export const createAuthGuard = (options: CredAuthGuardOptions): RequestHandler => {
  if (options === null || typeof options !== 'object') {
    throw new Error('@cred-kit/express: "createAuthGuard" options are required');
  }

  assertJwtSecret(options.jwtSecret);

  const cookieName = options.cookieName ?? 'token';

  if (typeof cookieName !== 'string' || cookieName.trim() === '') {
    throw new Error('@cred-kit/express: "cookieName" must be a non-empty string');
  }

  let verifySession: CredSessionVerifier;
  if (typeof options.verifySession === 'function') {
    verifySession = options.verifySession;
  } else if (options.userDatabase !== undefined) {
    assertUserAdapterContract(options.userDatabase);
    verifySession = createUserDatabaseVerifier(options.userDatabase);
  } else {
    throw new Error(
      '@cred-kit/express: "createAuthGuard" requires a "userDatabase" adapter or a "verifySession" function'
    );
  }

  const verifyConfig: Partial<CredConfig> = {};
  if (options.jwtIssuer !== undefined) verifyConfig.jwtIssuer = options.jwtIssuer;
  if (options.jwtAudience !== undefined) verifyConfig.jwtAudience = options.jwtAudience;

  return createAuthMiddleware(options.jwtSecret, cookieName, verifySession, verifyConfig, {
    auditDatabase: options.auditDatabase,
    logger: options.logger
  });
};
