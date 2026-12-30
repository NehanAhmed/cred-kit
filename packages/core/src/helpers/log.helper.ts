import type { AuditErrorLogger } from '../types/deps.types.js';

const MAX_LOGGED_MESSAGE_LENGTH = 500;
const MAX_LOGGED_STACK_LENGTH = 2000;

const EMAIL_PATTERN = /[A-Za-z0-9._%+-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.){1,10}[A-Za-z]{2,63}/g;
const SECRET_PATTERN =
  /((?:password|passwd|token|secret|authorization|bearer|cookie|api[_-]?key)\s*[=:]\s*)\S+/gi;
const CONTROL_CHARACTERS = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g;

export interface SanitizedError {
  name: string;
  message: string;
  code?: string | number;
  requestId?: string;
  stack?: string;
}

/** Redacts likely credentials/PII from a string before it reaches a logger. */
export const redactLogMessage = (value: string): string => {
  return value
    .replace(CONTROL_CHARACTERS, ' ')
    .replace(EMAIL_PATTERN, '[redacted-email]')
    .replace(SECRET_PATTERN, '$1[redacted]');
};

/**
 * Reduces any thrown value to a structured, bounded object safe to hand to a
 * host logger. Raw driver error objects can embed filters, field values, or
 * connection details, so only name/code/redacted message are kept. Stacks are
 * opt-in for local debugging.
 */
export const sanitizeErrorForLog = (
  error: unknown,
  options: { requestId?: string; includeStack?: boolean } = {}
): SanitizedError => {
  const isError = error instanceof Error;
  const rawName = isError ? error.name : typeof error;
  const rawMessage = isError ? error.message : String(error);
  const codeValue = isError ? (error as { code?: unknown }).code : undefined;
  const code =
    typeof codeValue === 'string' || typeof codeValue === 'number' ? codeValue : undefined;

  const sanitized: SanitizedError = {
    name: redactLogMessage(rawName || 'Error').slice(0, 100),
    message: redactLogMessage(rawMessage || '').slice(0, MAX_LOGGED_MESSAGE_LENGTH)
  };

  if (code !== undefined) sanitized.code = code;
  if (options.requestId) sanitized.requestId = options.requestId.slice(0, 128);
  if (options.includeStack && isError && error.stack) {
    sanitized.stack = redactLogMessage(error.stack).slice(0, MAX_LOGGED_STACK_LENGTH);
  }

  return sanitized;
};

/**
 * Runs an optional best-effort side effect (security notification, etc.)
 * without blocking the auth operation or letting a rejection escape.
 */
export const sendBestEffort = (
  promise: Promise<void> | undefined,
  logger?: AuditErrorLogger,
  label = 'Security notification error:',
  requestId?: string
): void => {
  if (!promise) return;
  void promise.catch((error: unknown) => {
    logger?.error(label, sanitizeErrorForLog(error, { requestId }));
  });
};
