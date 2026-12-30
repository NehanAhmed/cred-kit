import {
  deleteAccountSchema,
  loginSchema,
  passwordChangeSchema,
  passwordForgotSchema,
  passwordResetSchema,
  profileSchema,
  registerSchema,
  resendVerificationSchema,
  sanitizeErrorForLog
} from '@cred-kit/core';
import express, { type Router } from 'express';
import type { ResolvedCredExpressConfig } from './config.js';
import { createAuthController } from './controllers/auth.controller.js';
import { createOAuthController } from './controllers/oauth.controller.js';
import { createProfileController } from './controllers/profile.controller.js';
import { applyNoStoreHeaders, sendError, sendSuccess } from './helpers/api.helper.js';
import { createRequireAuth } from './middleware/auth.middleware.js';
import { createStrictCookieParser } from './middleware/cookie.middleware.js';
import { createCsrfProtection } from './middleware/csrf.middleware.js';
import { createErrorHandler } from './middleware/error.middleware.js';
import { createOriginProtection } from './middleware/origin.middleware.js';
import { createHealthLimiter, createRateLimiters } from './middleware/rate-limit.middleware.js';
import { createRequestIdMiddleware } from './middleware/request-id.middleware.js';
import { validate } from './middleware/validate.middleware.js';
import type { CredCoreDeps, CredLocals } from './types.js';

/**
 * Builds the complete cred-kit router. The router owns JSON/cookie parsing so the
 * host does not need to mount those globally, and so parsing stays scoped to
 * cred-kit's own routes.
 */
export const createRouter = (config: ResolvedCredExpressConfig, deps: CredCoreDeps): Router => {
  const auth = createAuthController(config, deps);
  const profile = createProfileController(config, deps);
  const oauth = createOAuthController(config, deps);

  const auditDeps = {
    auditDatabase: deps.auditDatabase,
    logger: deps.logger ?? config.logger
  };
  const limiters = createRateLimiters(config.rateLimits, config.rateLimitStoreFactory, auditDeps);
  const requireAuth = createRequireAuth(config, deps.userDatabase, auditDeps);
  const parseCookies = createStrictCookieParser();
  const parseJson = express.json({ limit: config.jsonBodyLimit });
  const hasEmail = deps.email !== undefined;

  const authRouter = express.Router();

  // Every auth route (including OAuth) passes through the broad limiter first,
  // before any cookie or body parsing.
  authRouter.use(limiters.auth, parseCookies);

  authRouter.get('/csrf-token', (_req, res) => {
    sendSuccess(res, { csrfToken: (res.locals as CredLocals).credCsrfToken });
  });

  authRouter.post('/', limiters.register, parseJson, validate(registerSchema), auth.register);
  authRouter.post('/login', limiters.login, parseJson, validate(loginSchema), auth.login);
  authRouter.post('/logout', limiters.logout, auth.logout);
  authRouter.post('/refresh', limiters.refresh, auth.refresh);
  if (hasEmail) {
    authRouter.get('/verify-email/:token', limiters.verifyEmail, auth.verifyEmail);
    authRouter.post(
      '/resend-verification',
      limiters.resendVerification,
      parseJson,
      validate(resendVerificationSchema),
      auth.resendVerification
    );
    authRouter.post(
      '/forgot-password',
      limiters.forgotPassword,
      parseJson,
      validate(passwordForgotSchema),
      auth.forgotPassword
    );
    authRouter.post(
      '/reset-password',
      limiters.resetPassword,
      parseJson,
      validate(passwordResetSchema),
      auth.resetPassword
    );
  }

  authRouter.get('/google', limiters.oauth, oauth.startGoogle);
  authRouter.get('/google/link', limiters.oauth, requireAuth, oauth.startGoogleLink);
  authRouter.get('/google/callback', limiters.oauth, oauth.callbackGoogle);
  authRouter.get('/github', limiters.oauth, oauth.startGitHub);
  authRouter.get('/github/link', limiters.oauth, requireAuth, oauth.startGitHubLink);
  authRouter.get('/github/callback', limiters.oauth, oauth.callbackGitHub);

  const profileRouter = express.Router();

  profileRouter.use(limiters.profile, parseCookies, requireAuth);
  profileRouter.get('/me', profile.getProfile);
  profileRouter.put(
    '/me',
    limiters.profileUpdate,
    parseJson,
    validate(profileSchema),
    profile.updateProfile
  );
  profileRouter.delete(
    '/me',
    limiters.profileUpdate,
    parseJson,
    validate(deleteAccountSchema),
    profile.deleteAccount
  );
  profileRouter.post(
    '/me/change-password',
    limiters.profileUpdate,
    parseJson,
    validate(passwordChangeSchema),
    profile.updatePassword
  );
  profileRouter.get('/me/audit-logs', profile.getAuditLogs);

  const router = express.Router();

  router.use(createRequestIdMiddleware());
  router.use((req, res, next) => {
    applyNoStoreHeaders(res);
    if (config.trustProxy !== undefined) {
      req.app.set('trust proxy', config.trustProxy);
    }
    next();
  });

  router.use(createOriginProtection(config, auditDeps));

  // Health is mounted before CSRF/cookie handling so probes do not mint CSRF
  // cookies and remain reachable when a browser has stale auth state.
  if (config.health.enabled) {
    const healthLimiter = createHealthLimiter(
      config.health,
      config.rateLimitStoreFactory,
      auditDeps
    );
    router.get('/health', healthLimiter, async (req, res) => {
      try {
        await config.health.check();
        sendSuccess(res, { status: 'ok' }, 'Service is healthy');
      } catch (error) {
        config.logger.error(
          '@cred-kit/express: health check failed',
          sanitizeErrorForLog(error, { requestId: req.credRequestId })
        );
        sendError(res, 'Service Unavailable', 503, { status: 'unavailable' });
      }
    });
  }

  router.use(createCsrfProtection(config, auditDeps));
  router.use('/auth', authRouter);
  router.use('/profile', profileRouter);
  router.use(createErrorHandler(config));

  return router;
};
