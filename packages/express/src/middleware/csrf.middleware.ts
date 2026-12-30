import crypto from 'node:crypto';
import type { CookieOptions, NextFunction, Request, Response } from 'express';
import type { ResolvedCredExpressConfig } from '../config.js';
import { sendError } from '../helpers/api.helper.js';
import { readCookie } from '../helpers/request.helper.js';
import { recordSecurityAudit, type SecurityAuditDeps } from '../helpers/security-audit.helper.js';
import type { CredLocals } from '../types.js';

/** Cookie that carries the double-submit CSRF token (readable by browser JS). */
export const CSRF_COOKIE_NAME = 'csrfToken';
/** Header that must echo the token on state-changing requests. */
export const CSRF_HEADER_NAME = 'x-csrf-token';
/** HttpOnly cookie whose value binds the signed CSRF token to this browser session. */
export const CSRF_BINDING_COOKIE_NAME = 'credCsrfBinding';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const BINDING_BYTES = 24;
const CSRF_CONTEXT = 'cred-kit:csrf:v1';

/**
 * Requests that create or recover a session run before a CSRF token can be
 * expected. They are still rate-limited; once a session exists every unsafe
 * route requires the token.
 */
const CSRF_EXEMPT_PATHS = new Set([
  '/auth',
  '/auth/login',
  '/auth/forgot-password',
  '/auth/resend-verification',
  '/auth/reset-password'
]);

const bindingCookieName = (config: ResolvedCredExpressConfig): string =>
  config.cookies.csrfTokenName.startsWith('__Host-')
    ? `__Host-${CSRF_BINDING_COOKIE_NAME}`
    : CSRF_BINDING_COOKIE_NAME;

const normalizePath = (path: string): string => {
  if (path.length <= 1) return path;

  return path.replace(/\/+$/, '');
};

const isCsrfExempt = (path: string): boolean => {
  const normalized = normalizePath(path);

  return CSRF_EXEMPT_PATHS.has(normalized);
};

const tokensMatch = (submitted: unknown, expected: unknown): boolean => {
  if (typeof submitted !== 'string' || typeof expected !== 'string') return false;

  const submittedBuffer = Buffer.from(submitted);
  const expectedBuffer = Buffer.from(expected);

  return (
    submittedBuffer.length === expectedBuffer.length &&
    crypto.timingSafeEqual(submittedBuffer, expectedBuffer)
  );
};

const signToken = (
  config: ResolvedCredExpressConfig,
  bindingId: string,
  expiresAt: number
): string =>
  crypto
    .createHmac('sha256', config.jwtSecret)
    .update(`${CSRF_CONTEXT}:${bindingId}:${expiresAt}`)
    .digest('base64url');

const isValidToken = (
  token: string,
  bindingId: string,
  config: ResolvedCredExpressConfig
): boolean => {
  const parts = token.split('.');
  if (parts.length !== 3) return false;

  const [tokenBinding, expiresRaw, signature] = parts;
  if (tokenBinding !== bindingId) return false;
  if (!/^\d+$/.test(expiresRaw)) return false;

  const expiresAt = Number(expiresRaw);
  if (!Number.isSafeInteger(expiresAt) || expiresAt <= Date.now()) return false;

  const expected = signToken(config, tokenBinding, expiresAt);
  return tokensMatch(signature, expected);
};

const csrfCookieOptions = (config: ResolvedCredExpressConfig): CookieOptions => ({
  // Browser clients must read the token to echo it in the header.
  httpOnly: false,
  secure: config.cookies.secure,
  sameSite: config.cookies.sameSite,
  path: '/',
  maxAge: config.cookies.csrfTokenMaxAgeMs
});

const csrfBindingCookieOptions = (config: ResolvedCredExpressConfig): CookieOptions => ({
  httpOnly: true,
  secure: config.cookies.secure,
  sameSite: config.cookies.sameSite,
  path: '/',
  maxAge: config.cookies.csrfTokenMaxAgeMs
});

const issueCsrfToken = (res: Response, config: ResolvedCredExpressConfig): string => {
  const bindingId = crypto.randomBytes(BINDING_BYTES).toString('base64url');
  const expiresAt = Date.now() + config.cookies.csrfTokenMaxAgeMs;
  const token = `${bindingId}.${expiresAt}.${signToken(config, bindingId, expiresAt)}`;

  // Keep the literal cookie name dynamic so configured names (including
  // __Host- prefixes) are honored.
  res.cookie(config.cookies.csrfTokenName, token, csrfCookieOptions(config));
  res.cookie(bindingCookieName(config), bindingId, csrfBindingCookieOptions(config));
  (res.locals as CredLocals).credCsrfToken = token;
  return token;
};

/**
 * Issues a fresh signed CSRF token bound to a new HTTP-only browser binding.
 * Call after login, logout, refresh, or any privilege change so a token from
 * the previous session can never be replayed.
 */
export const rotateCsrfToken = (res: Response, config: ResolvedCredExpressConfig): string =>
  issueCsrfToken(res, config);

/** Clears both CSRF cookies (for example when a session is fully severed). */
export const clearCsrfCookies = (res: Response, config: ResolvedCredExpressConfig): void => {
  res.clearCookie(config.cookies.csrfTokenName, {
    secure: config.cookies.secure,
    sameSite: config.cookies.sameSite,
    path: '/'
  });
  res.clearCookie(bindingCookieName(config), {
    httpOnly: true,
    secure: config.cookies.secure,
    sameSite: config.cookies.sameSite,
    path: '/'
  });
  delete (res.locals as CredLocals).credCsrfToken;
};

/**
 * Signed, session-bound double-submit CSRF protection.
 *
 * The browser-readable cookie carries `<bindingId>.<expiresAt>.<hmac>` signed
 * with a server key, while the binding id itself lives in an HTTP-only cookie.
 * Unsafe requests must echo the token in `X-CSRF-Token`; validation checks the
 * signature, expiry, header match, and that the token is bound to the current
 * browser binding cookie.
 */
export const createCsrfProtection = (
  config: ResolvedCredExpressConfig,
  deps?: SecurityAuditDeps
) => {
  return (req: Request, res: Response, next: NextFunction): void => {
    const cookieToken = readCookie(req, config.cookies.csrfTokenName);
    const bindingId = readCookie(req, bindingCookieName(config));

    let token: string;
    if (
      cookieToken !== undefined &&
      bindingId !== undefined &&
      isValidToken(cookieToken, bindingId, config)
    ) {
      token = cookieToken;
      (res.locals as CredLocals).credCsrfToken = token;
    } else {
      token = issueCsrfToken(res, config);
    }

    if (SAFE_METHODS.has(req.method) || isCsrfExempt(req.path)) {
      next();
      return;
    }

    if (!tokensMatch(req.get(CSRF_HEADER_NAME), token)) {
      recordSecurityAudit(req, deps, 'csrf_failure', {
        reason: 'Missing or invalid CSRF token',
        method: req.method,
        path: req.path
      });
      sendError(res, 'Invalid CSRF token', 403);
      return;
    }

    next();
  };
};
