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

export const sendSuccess = <T>(res: Response, data: T, message = 'Success', status = 200): void => {
  const requestId = requestIdFor(res);
  res.status(status).json({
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
  res.status(status).json({
    success: false,
    message,
    error: message,
    ...(data === undefined ? {} : { data }),
    ...(requestId === undefined ? {} : { requestId })
  } satisfies ApiResponse<T>);
};
