import { sanitizeErrorForLog, type EmailAdapter } from '@cred-kit/core';
import type { MongooseStorage } from '@cred-kit/mongo-storage';
import type { EmailService } from '@cred-kit/smtp';
import type { CredDatabaseConfig, ResolvedCredExpressConfig } from './config.js';
import type { CredCoreDeps } from './types.js';

const PREFIX = '@cred-kit/express';
const HEALTH_CHECK_TIMEOUT_MS = 3_000;
const HEALTH_CACHE_MS = 5_000;

/** Resources the adapter created itself and is therefore responsible for closing. */
interface ClosableResource {
  close(): void | Promise<void>;
}

/**
 * Releases every resource even when one of them fails, then reports the
 * failures together. Shutdown must not stop at the first broken transport.
 */
const closeResources = async (resources: readonly ClosableResource[]): Promise<void> => {
  const errors: unknown[] = [];

  for (const resource of resources) {
    try {
      await resource.close();
    } catch (error) {
      errors.push(error);
    }
  }

  if (errors.length === 1) throw errors[0];

  if (errors.length > 1) {
    throw new AggregateError(errors, `${PREFIX}: failed to release adapter resources`);
  }
};

const withTimeout = async <T>(promise: Promise<T>, timeoutMs: number): Promise<T> => {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${PREFIX}: health check timed out after ${timeoutMs}ms`));
    }, timeoutMs);
    timer.unref?.();
  });

  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
};

interface HealthCheckResources {
  storage?: Pick<MongooseStorage, 'ping'>;
  mail?: Pick<EmailService, 'verify'>;
}

/**
 * Builds the default readiness check: a bounded storage ping plus an optional
 * mail transport verification. Results (including failures) are cached briefly
 * so health probes cannot stampede the backing services.
 */
const createDefaultHealthCheck = (resources: HealthCheckResources): (() => Promise<void>) => {
  let cached: { expiresAt: number; error?: unknown } | undefined;
  let inflight: Promise<void> | undefined;

  const run = async (): Promise<void> => {
    const checks: Promise<unknown>[] = [];
    if (resources.storage) checks.push(resources.storage.ping());
    if (resources.mail) checks.push(resources.mail.verify());

    await withTimeout(
      Promise.all(checks).then(() => undefined),
      HEALTH_CHECK_TIMEOUT_MS
    );
  };

  return async () => {
    if (cached !== undefined && cached.expiresAt > Date.now()) {
      if (cached.error !== undefined) throw cached.error;
      return;
    }

    if (inflight === undefined) {
      inflight = run()
        .then(
          () => {
            cached = { expiresAt: Date.now() + HEALTH_CACHE_MS };
          },
          (error: unknown) => {
            cached = { expiresAt: Date.now() + HEALTH_CACHE_MS, error };
            throw error;
          }
        )
        .finally(() => {
          inflight = undefined;
        });
    }

    await inflight;
  };
};

export interface CredCoreRuntime {
  /** Adapters and config ready to be passed to core services. */
  deps: CredCoreDeps;
  /**
   * Default readiness check for the configured storage and mail transports.
   * Bounded by a short timeout and cached briefly.
   */
  healthCheck(): Promise<void>;
  /**
   * Closes the MongoDB connection and mail transport created for this router.
   * Prebuilt adapters supplied by the host are never closed. Idempotent.
   */
  close(): Promise<void>;
}

/**
 * Builds the concrete adapters requested by the resolved configuration and
 * shapes them into the dependency bundle core expects.
 *
 * `@cred-kit/core` only knows the adapter interfaces; this package owns the
 * concrete `@cred-kit/mongo-storage` / `@cred-kit/smtp` construction. Those
 * packages are loaded dynamically only when selected, so hosts using custom
 * adapters do not need MongoDB or Nodemailer installed. When a host supplies
 * prebuilt adapters they are passed through untouched.
 *
 * If construction fails part-way through, resources already created are
 * released before the error is rethrown so a retry does not leak connections.
 */
export const createCoreRuntime = async (
  config: ResolvedCredExpressConfig
): Promise<CredCoreRuntime> => {
  let storage: MongooseStorage | undefined;
  let mail: EmailService | undefined;

  try {
    let database: CredDatabaseConfig;
    if (config.database.kind === 'mongoose') {
      const { mongooseStorage } = await import('@cred-kit/mongo-storage');
      storage = mongooseStorage(config.database.options);
      await storage.ready();

      database = {
        user: storage.user,
        refreshToken: storage.refreshToken,
        audit: storage.auditLogs
      };
    } else {
      database = config.database.adapters;
    }

    let email: EmailAdapter | undefined;
    if (config.email.kind === 'email-service') {
      const { emailService } = await import('@cred-kit/smtp');
      mail = await emailService(config.email.options);
      email = mail.EMAIL;
    } else if (config.email.kind === 'custom') {
      email = config.email.adapter;
    }

    const deps: CredCoreDeps = {
      userDatabase: database.user,
      refreshTokenDatabase: database.refreshToken,
      auditDatabase: database.audit,
      ...(email === undefined ? {} : { email }),
      logger: config.logger
    };

    const healthCheck = createDefaultHealthCheck({
      ...(storage === undefined ? {} : { storage }),
      ...(mail === undefined ? {} : { mail })
    });

    let closed = false;

    return {
      deps,
      healthCheck,
      close: async () => {
        if (closed) return;
        closed = true;

        const resources: ClosableResource[] = [];
        if (mail) resources.push(mail);
        if (storage) resources.push(storage);

        await closeResources(resources);
      }
    };
  } catch (error) {
    const resources: ClosableResource[] = [];
    if (mail) resources.push(mail);
    if (storage) resources.push(storage);

    try {
      await closeResources(resources);
    } catch (closeError) {
      config.logger.error(
        `${PREFIX}: failed to release adapters after setup failure`,
        sanitizeErrorForLog(closeError)
      );
    }

    throw error;
  }
};
