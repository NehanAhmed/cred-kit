const PREFIX = '@cred-kit/smtp';

export interface EmailCircuitBreakerOptions {
  /** Consecutive provider failures required to open the circuit. Defaults to 5. */
  failureThreshold?: number;
  /** How long the circuit stays open before a probe is allowed. Defaults to 30s. */
  cooldownMs?: number;
}

export interface EmailSendGuardOptions {
  /** Maximum sends in flight at once. Defaults to 5. */
  maxConcurrentSends?: number;
  /** Maximum sends waiting for a concurrency slot. Defaults to 50. */
  maxQueuedSends?: number;
  circuitBreaker?: EmailCircuitBreakerOptions;
}

export interface EmailSendGuard {
  run<T>(task: () => Promise<T>): Promise<T>;
}

const GUARD_DEFAULTS = {
  maxConcurrentSends: 5,
  maxQueuedSends: 50,
  failureThreshold: 5,
  cooldownMs: 30_000
} as const;

const readInteger = (name: string, value: unknown, fallback: number, max: number): number => {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1 || value > max) {
    throw new Error(
      `${PREFIX}: "${name}" must be an integer between 1 and ${max}, received "${String(value)}"`
    );
  }
  return value;
};

/**
 * Creates a process-local guard that bounds concurrent sends and fails fast
 * during provider outages. It sits above individual transports so SMTP and
 * Resend share the same protection and configuration contract.
 */
export const createEmailSendGuard = (options: EmailSendGuardOptions = {}): EmailSendGuard => {
  if (options === null || typeof options !== 'object') {
    throw new Error(`${PREFIX}: send guard options must be an object`);
  }

  const maxConcurrentSends = readInteger(
    'maxConcurrentSends',
    options.maxConcurrentSends,
    GUARD_DEFAULTS.maxConcurrentSends,
    1000
  );
  const maxQueuedSends = readInteger(
    'maxQueuedSends',
    options.maxQueuedSends,
    GUARD_DEFAULTS.maxQueuedSends,
    10_000
  );
  const failureThreshold = readInteger(
    'circuitBreaker.failureThreshold',
    options.circuitBreaker?.failureThreshold,
    GUARD_DEFAULTS.failureThreshold,
    1000
  );
  const cooldownMs = readInteger(
    'circuitBreaker.cooldownMs',
    options.circuitBreaker?.cooldownMs,
    GUARD_DEFAULTS.cooldownMs,
    3_600_000
  );

  let active = 0;
  const waiters: Array<() => void> = [];

  let state: 'closed' | 'open' | 'half-open' = 'closed';
  let consecutiveFailures = 0;
  let openUntil = 0;

  const circuitError = (message: string): Error => new Error(`${PREFIX}: ${message}`);

  const assertAvailable = (): void => {
    if (state === 'open' && Date.now() < openUntil) {
      throw circuitError('email delivery temporarily paused after repeated provider failures');
    }
    if (state === 'half-open') {
      throw circuitError('email delivery probe already in progress');
    }
  };

  const beginAttempt = (): void => {
    if (state === 'open' && Date.now() >= openUntil) {
      state = 'half-open';
    }
  };

  const recordSuccess = (): void => {
    state = 'closed';
    consecutiveFailures = 0;
    openUntil = 0;
  };

  const recordFailure = (): void => {
    if (state === 'half-open') {
      state = 'open';
      openUntil = Date.now() + cooldownMs;
      consecutiveFailures = 0;
      return;
    }

    consecutiveFailures += 1;
    if (consecutiveFailures >= failureThreshold) {
      state = 'open';
      openUntil = Date.now() + cooldownMs;
      consecutiveFailures = 0;
    }
  };

  const acquire = async (): Promise<void> => {
    if (active < maxConcurrentSends) {
      active += 1;
      return;
    }

    if (waiters.length >= maxQueuedSends) {
      throw circuitError('email send queue is full');
    }

    await new Promise<void>((resolve) => {
      waiters.push(resolve);
    });
  };

  const release = (): void => {
    const next = waiters.shift();
    if (next) {
      next();
    } else {
      active -= 1;
    }
  };

  return {
    run: async <T>(task: () => Promise<T>): Promise<T> => {
      assertAvailable();
      await acquire();
      try {
        // The circuit may have opened while this send waited for a slot.
        assertAvailable();
        beginAttempt();
        try {
          const result = await task();
          recordSuccess();
          return result;
        } catch (error) {
          recordFailure();
          throw error;
        }
      } finally {
        release();
      }
    }
  };
};
