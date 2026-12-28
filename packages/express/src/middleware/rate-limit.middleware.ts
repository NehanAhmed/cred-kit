import rateLimit, { type RateLimitRequestHandler } from 'express-rate-limit';
import type { CredRateLimitRule, CredRateLimits, ResolvedCredHealthConfig } from '../config.js';
import type { CredRateLimitStoreFactory } from '../config.js';
import { recordSecurityAudit, type SecurityAuditDeps } from '../helpers/security-audit.helper.js';

export type CredRateLimiters = {
  [K in keyof CredRateLimits]: RateLimitRequestHandler;
};

const createLimiter = (
  rule: CredRateLimitRule,
  storeFactory?: CredRateLimitStoreFactory,
  keyPrefix?: string,
  auditDeps?: SecurityAuditDeps
): RateLimitRequestHandler =>
  rateLimit({
    windowMs: rule.windowMs,
    limit: rule.max,
    message: rule.message,
    standardHeaders: true,
    legacyHeaders: false,
    ...(storeFactory === undefined ? {} : { store: storeFactory(keyPrefix ?? rule.message) }),
    ...(auditDeps === undefined
      ? {}
      : {
          handler: (req, res, _next, options) => {
            recordSecurityAudit(req, auditDeps, 'rate_limit_blocked', {
              reason: rule.message,
              method: req.method,
              path: req.path
            });
            // The shipped API returns a plain-text 429 body, not the JSON
            // envelope, so preserve that contract while still auditing.
            res.status(options.statusCode).send(options.message);
          }
        })
  });

/**
 * Builds one limiter per route group. The table mirrors the shipped API: a
 * broad `auth`/`profile` limiter is mounted on the subtree and each sensitive
 * route adds a tighter rule on top, so the stricter budget always wins.
 *
 * `storeFactory` is called once per limiter; `express-rate-limit` rejects
 * sharing a single store instance between limiters. Each call receives a
 * unique `keyPrefix` so that a shared backend store can namespace counters by
 * limiter (for example `auth-login`, `profile-update`) rather than collapsing
 * all requests into the same bucket.
 */
export const createRateLimiters = (
  rules: CredRateLimits,
  storeFactory?: CredRateLimitStoreFactory,
  auditDeps?: SecurityAuditDeps
): CredRateLimiters => ({
  auth: createLimiter(rules.auth, storeFactory, 'auth', auditDeps),
  login: createLimiter(rules.login, storeFactory, 'login', auditDeps),
  register: createLimiter(rules.register, storeFactory, 'register', auditDeps),
  forgotPassword: createLimiter(rules.forgotPassword, storeFactory, 'forgot-password', auditDeps),
  refresh: createLimiter(rules.refresh, storeFactory, 'refresh', auditDeps),
  verifyEmail: createLimiter(rules.verifyEmail, storeFactory, 'verify-email', auditDeps),
  resendVerification: createLimiter(
    rules.resendVerification,
    storeFactory,
    'resend-verification',
    auditDeps
  ),
  resetPassword: createLimiter(rules.resetPassword, storeFactory, 'reset-password', auditDeps),
  logout: createLimiter(rules.logout, storeFactory, 'logout', auditDeps),
  oauth: createLimiter(rules.oauth, storeFactory, 'oauth', auditDeps),
  profile: createLimiter(rules.profile, storeFactory, 'profile', auditDeps),
  profileUpdate: createLimiter(rules.profileUpdate, storeFactory, 'profile-update', auditDeps)
});

/** Creates the dedicated health-check limiter. Defaults are 60 seconds / 30 requests. */
export const createHealthLimiter = (
  health: ResolvedCredHealthConfig,
  storeFactory?: CredRateLimitStoreFactory,
  auditDeps?: SecurityAuditDeps
): RateLimitRequestHandler => createLimiter(health.rateLimit, storeFactory, 'health', auditDeps);
