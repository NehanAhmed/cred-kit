import { describe, it, expect, vi } from 'vitest';
import { redactLogMessage, sanitizeErrorForLog, sendBestEffort } from './log.helper.js';

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('redactLogMessage', () => {
  it('redacts email addresses and credential-like values', () => {
    const value = redactLogMessage(
      'user bob@example.com failed password=hunter2 token: abc Bearer: xyz api_key=re_123 cookie=abc'
    );

    expect(value).not.toContain('bob@example.com');
    expect(value).toContain('[redacted-email]');
    expect(value).not.toContain('hunter2');
    expect(value).not.toContain('abc');
    expect(value).not.toContain('xyz');
    expect(value).not.toContain('re_123');
    expect(value).toContain('password=[redacted]');
    expect(value).toContain('token: [redacted]');
    expect(value).toContain('Bearer: [redacted]');
    expect(value).toContain('api_key=[redacted]');
  });

  it('strips control characters that could inject log lines', () => {
    const value = redactLogMessage('line1\u0000\u0007\nline2\u001b[31m');
    expect(value).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/);
    expect(value).toBe('line1  \nline2 [31m');
  });

  it('leaves ordinary messages untouched', () => {
    expect(redactLogMessage('Audit log error: login')).toBe('Audit log error: login');
  });
});

describe('sanitizeErrorForLog', () => {
  it('reduces an Error to a bounded safe object with code', () => {
    const error = Object.assign(new Error('failed for user@example.com'), { code: 'E123' });
    error.name = 'DriverError';

    const result = sanitizeErrorForLog(error);

    expect(result).toEqual({
      name: 'DriverError',
      message: 'failed for [redacted-email]',
      code: 'E123'
    });
    expect(result).not.toHaveProperty('stack');
  });

  it('handles non-Error values and ignores non-scalar codes', () => {
    expect(sanitizeErrorForLog('boom')).toEqual({ name: 'string', message: 'boom' });
    const error = Object.assign(new Error('boom'), { code: { nested: true } });
    expect(sanitizeErrorForLog(error)).toEqual({ name: 'Error', message: 'boom' });
  });

  it('bounds message, name, requestId and opt-in stack lengths', () => {
    const error = new Error('m'.repeat(600));
    error.name = 'N'.repeat(150);
    const result = sanitizeErrorForLog(error, {
      requestId: 'r'.repeat(200),
      includeStack: true
    });

    expect(result.name).toHaveLength(100);
    expect(result.message).toHaveLength(500);
    expect(result.requestId).toHaveLength(128);
    expect(result.stack?.length).toBeLessThanOrEqual(2000);
  });
});

describe('sendBestEffort', () => {
  it('does nothing when no promise is supplied', () => {
    const logger = { error: vi.fn() };
    expect(() => sendBestEffort(undefined, logger)).not.toThrow();
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('swallows rejections and logs the sanitized error with requestId', async () => {
    const errors: unknown[][] = [];
    const logger = { error: (...args: unknown[]) => errors.push(args) };

    sendBestEffort(
      Promise.reject(new Error('mail failed for user@example.com')),
      logger,
      'Notification error:',
      'req-1'
    );
    await settle();

    expect(errors).toHaveLength(1);
    expect(errors[0]).toEqual([
      'Notification error:',
      {
        name: 'Error',
        message: 'mail failed for [redacted-email]',
        requestId: 'req-1'
      }
    ]);
  });

  it('does not log when the promise resolves', async () => {
    const logger = { error: vi.fn() };

    sendBestEffort(Promise.resolve(), logger);
    await settle();

    expect(logger.error).not.toHaveBeenCalled();
  });
});
