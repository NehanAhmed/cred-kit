import type { Response } from 'express';
import type { CredLocals } from '../types.js';

/** Response envelope shared by every JSON endpoint. */
export interface ApiResponse<T = null> {
  success: boolean;
  message: string;
  data?: T;
  error?: string;
  requestId?: string;
}

const requestIdFor = (res: Response): string | undefined => {
  const requestId = (res.locals as CredLocals).credRequestId;
  return typeof requestId === 'string' && requestId !== '' ? requestId : undefined;
};

/**
 * Applies the no-cache/no-referrer policy required for token-bearing auth and
 * profile responses. Safe to call repeatedly on the same response.
 */
export const applyNoStoreHeaders = (res: Response): void => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Vary', 'Cookie');
  res.setHeader('Referrer-Policy', 'no-referrer');
};

/**
 * Writes a JSON response without Express's `res.json`, so ETag generation is
 * skipped for token-bearing responses.
 */
export const sendJson = (res: Response, status: number, body: unknown): void => {
  applyNoStoreHeaders(res);
  const payload = JSON.stringify(body);
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Content-Length', Buffer.byteLength(payload));
  res.end(payload);
};

export const sendSuccess = <T>(res: Response, data: T, message = 'Success', status = 200): void => {
  const requestId = requestIdFor(res);
  sendJson(res, status, {
    success: true,
    message,
    data,
    ...(requestId === undefined ? {} : { requestId })
  } satisfies ApiResponse<T>);
};

export const sendError = <T = null>(
  res: Response,
  message = 'Something went wrong',
  status = 500,
  data?: T
): void => {
  const requestId = requestIdFor(res);
  sendJson(res, status, {
    success: false,
    message,
    error: message,
    ...(data === undefined ? {} : { data }),
    ...(requestId === undefined ? {} : { requestId })
  } satisfies ApiResponse<T>);
};
