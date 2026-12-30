import crypto from 'node:crypto';
import type { RequestHandler } from 'express';
import type { CredLocals } from '../types.js';

const MAX_REQUEST_ID_LENGTH = 128;
const SAFE_REQUEST_ID = /^[A-Za-z0-9._:-]{1,128}$/;

const normalizeIncomingRequestId = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_REQUEST_ID_LENGTH) return undefined;
  return SAFE_REQUEST_ID.test(trimmed) ? trimmed : undefined;
};

/**
 * Assigns a bounded correlation id to every request. A safe caller-supplied
 * `X-Request-Id` header is accepted so reverse proxies can propagate tracing
 * ids; otherwise a random UUID is generated. The same id is exposed on the
 * response header, response envelopes, audit events, logs, and email
 * idempotency keys.
 */
export const createRequestIdMiddleware = (): RequestHandler => {
  return (req, res, next) => {
    const requestId = normalizeIncomingRequestId(req.get('x-request-id')) ?? crypto.randomUUID();
    req.credRequestId = requestId;
    (res.locals as CredLocals).credRequestId = requestId;
    res.setHeader('X-Request-Id', requestId);
    next();
  };
};
