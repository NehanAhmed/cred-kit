import { createAuditLogger, type AuditAction } from '@cred-kit/core';
import type { Request } from 'express';
import { getRequestContext } from '../helpers/request.helper.js';
import type { CredCoreDeps } from '../types.js';

export type SecurityAuditDeps = Pick<CredCoreDeps, 'auditDatabase' | 'logger'>;

/**
 * Records a best-effort security-boundary event (CSRF, origin, rate-limit,
 * invalid token, OAuth state). Auditing is fire-and-forget and can never fail
 * or delay the request that triggered it.
 */
export const recordSecurityAudit = (
  req: Request,
  deps: SecurityAuditDeps | undefined,
  action: AuditAction,
  metadata?: Record<string, unknown>
): void => {
  if (!deps) return;

  createAuditLogger(
    getRequestContext(req),
    deps
  )({
    action,
    status: 'failure',
    metadata
  });
};
