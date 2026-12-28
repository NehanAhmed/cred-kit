import type { RequestHandler } from 'express';
import type { ResolvedCredExpressConfig } from '../config.js';
import { sendError } from '../helpers/api.helper.js';
import { recordSecurityAudit, type SecurityAuditDeps } from '../helpers/security-audit.helper.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

const parseOrigin = (value: string | undefined): string | undefined => {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.origin;
  } catch {
    return undefined;
  }
};

const requestOrigin = (req: Parameters<RequestHandler>[0]): string | undefined => {
  const originHeader = req.get('origin');
  if (originHeader !== undefined) {
    return parseOrigin(originHeader.trim());
  }

  const referer = req.get('referer');
  if (!referer) return undefined;

  try {
    return new URL(referer).origin;
  } catch {
    return undefined;
  }
};

/**
 * Exact-origin protection for state-changing requests. Mismatched or malformed
 * `Origin`/`Referer` values are rejected before CSRF or any auth handler runs.
 * When the host opts into cross-site cookies (`sameSite: 'none'`), the request
 * must carry a verifiable Origin/Referer header; same-site mode keeps allowing
 * non-browser clients that send neither header.
 */
export const createOriginProtection = (
  config: ResolvedCredExpressConfig,
  deps?: SecurityAuditDeps
): RequestHandler => {
  const allowedOrigins = new Set(config.allowedOrigins);

  return (req, res, next) => {
    if (SAFE_METHODS.has(req.method)) {
      next();
      return;
    }

    const rawOrigin = req.get('origin');
    const hasOriginHeader = rawOrigin !== undefined;
    const origin = requestOrigin(req);

    if (origin === undefined) {
      const missing = !hasOriginHeader && !req.get('referer');
      if (config.cookies.sameSite === 'none' || !missing) {
        recordSecurityAudit(req, deps, 'authorization_failure', {
          reason: 'Missing or malformed Origin header',
          method: req.method,
          path: req.path
        });
        sendError(res, 'Invalid origin', 403);
        return;
      }

      next();
      return;
    }

    if (!allowedOrigins.has(origin)) {
      recordSecurityAudit(req, deps, 'authorization_failure', {
        reason: 'Request origin is not allowed',
        method: req.method,
        path: req.path
      });
      sendError(res, 'Invalid origin', 403);
      return;
    }

    next();
  };
};
