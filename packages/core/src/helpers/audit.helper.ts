import crypto from 'node:crypto';
import type { AuditAction, AuditLogInterface, AuditLogParams } from '../types/audit.types.js';
import type { AuditDatabaseAdapter, AuditErrorLogger } from '../types/deps.types.js';
import { redactLogMessage, sanitizeErrorForLog } from './log.helper.js';

/** Maximum number of pending audit events buffered per adapter. */
export const MAX_AUDIT_QUEUE_SIZE = 1000;

const MAX_IP_LENGTH = 64;
const MAX_USER_AGENT_LENGTH = 256;
const MAX_REQUEST_ID_LENGTH = 128;
const MAX_METADATA_STRING_LENGTH = 256;
const MAX_METADATA_DEPTH = 5;
const MAX_METADATA_KEYS = 50;
const MAX_METADATA_KEY_LENGTH = 100;
const MAX_METADATA_ARRAY_ITEMS = 20;
const MAX_IDENTIFIER_HASH_LENGTH = 32;

const SENSITIVE_METADATA_KEY =
  /pass(?:word|wd)?|token|secret|authorization|cookie|session|api[_-]?key|credential/i;

export interface AuditQueueStats {
  /** Events waiting to be written. */
  pending: number;
  /** Total events accepted into the queue. */
  enqueued: number;
  /** Total events successfully written. */
  written: number;
  /** Total events dropped because the queue was full or storage failed. */
  dropped: number;
  /** Total write attempts that failed (event dropped). */
  failed: number;
}

interface QueuedAuditEntry {
  entry: Partial<AuditLogInterface>;
  action: AuditAction;
  status: 'success' | 'failure';
  requestId?: string;
  logger?: AuditErrorLogger;
}

interface AuditQueueState extends AuditQueueStats {
  queue: QueuedAuditEntry[];
  draining: boolean;
}

const queueStates = new WeakMap<AuditDatabaseAdapter, AuditQueueState>();
const allStates = new Set<AuditQueueState>();

const getQueueState = (adapter: AuditDatabaseAdapter): AuditQueueState => {
  let state = queueStates.get(adapter);
  if (!state) {
    state = {
      queue: [],
      draining: false,
      pending: 0,
      enqueued: 0,
      written: 0,
      dropped: 0,
      failed: 0
    };
    queueStates.set(adapter, state);
    allStates.add(state);
  }
  return state;
};

/**
 * Deterministic, non-reversible identifier used to correlate attempts for the
 * same email/username without retaining the raw value in audit storage.
 */
export const hashAuditIdentifier = (value: string): string => {
  const normalized = value.normalize('NFKC').trim().toLowerCase();
  return crypto
    .createHash('sha256')
    .update(`cred-kit:audit-identifier:v1:${normalized}`, 'utf8')
    .digest('hex')
    .slice(0, MAX_IDENTIFIER_HASH_LENGTH);
};

const truncateString = (value: string, maxLength: number): string => value.slice(0, maxLength);

const sanitizeMetadataValue = (value: unknown, depth: number, seen: WeakSet<object>): unknown => {
  if (value === null || value === undefined) return null;

  if (typeof value === 'string') {
    return truncateString(redactLogMessage(value), MAX_METADATA_STRING_LENGTH);
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? value : null;
  }
  if (typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return value.toString().slice(0, MAX_METADATA_STRING_LENGTH);

  if (depth >= MAX_METADATA_DEPTH) return '[truncated]';
  if (typeof value !== 'object') return String(value).slice(0, MAX_METADATA_STRING_LENGTH);
  if (seen.has(value)) return '[circular]';

  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }

  seen.add(value);
  try {
    if (Array.isArray(value)) {
      return value
        .slice(0, MAX_METADATA_ARRAY_ITEMS)
        .map((item) => sanitizeMetadataValue(item, depth + 1, seen));
    }

    const result: Record<string, unknown> = {};
    let count = 0;
    for (const [rawKey, nested] of Object.entries(value as Record<string, unknown>)) {
      if (count >= MAX_METADATA_KEYS) break;
      if (
        rawKey === '__proto__' ||
        rawKey === 'constructor' ||
        rawKey === 'prototype' ||
        SENSITIVE_METADATA_KEY.test(rawKey)
      ) {
        continue;
      }
      const key = truncateString(redactLogMessage(rawKey), MAX_METADATA_KEY_LENGTH);
      result[key] = sanitizeMetadataValue(nested, depth + 1, seen);
      count += 1;
    }
    return result;
  } finally {
    seen.delete(value);
  }
};

export const sanitizeAuditMetadata = (
  metadata: Record<string, unknown> | null | undefined
): Record<string, unknown> | null => {
  if (metadata === null || metadata === undefined) return null;
  if (typeof metadata !== 'object' || Array.isArray(metadata)) return null;
  return sanitizeMetadataValue(metadata, 0, new WeakSet()) as Record<string, unknown>;
};

const drainAuditQueue = async (
  adapter: AuditDatabaseAdapter,
  state: AuditQueueState
): Promise<void> => {
  if (state.draining) return;
  state.draining = true;

  try {
    while (state.queue.length > 0) {
      const item = state.queue.shift()!;
      state.pending = state.queue.length;

      try {
        await adapter.create(item.entry);
        state.written += 1;
      } catch (error) {
        state.failed += 1;
        state.dropped += 1;
        item.logger?.error(
          'Audit log error:',
          item.action,
          item.status,
          sanitizeErrorForLog(error, { requestId: item.requestId })
        );
      }
    }
  } finally {
    state.draining = false;
    // A write can resolve between the loop check and this block only through
    // microtasks, but re-checking keeps the queue moving even if that changes.
    if (state.queue.length > 0) {
      void drainAuditQueue(adapter, state);
    }
  }
};

/** Returns queue counters for one adapter, or aggregate counters across adapters. */
export const getAuditQueueStats = (adapter?: AuditDatabaseAdapter): AuditQueueStats => {
  if (adapter) {
    const state = queueStates.get(adapter);
    if (!state) return { pending: 0, enqueued: 0, written: 0, dropped: 0, failed: 0 };
    return {
      pending: state.pending,
      enqueued: state.enqueued,
      written: state.written,
      dropped: state.dropped,
      failed: state.failed
    };
  }

  const totals: AuditQueueStats = { pending: 0, enqueued: 0, written: 0, dropped: 0, failed: 0 };
  for (const state of allStates) {
    totals.pending += state.pending;
    totals.enqueued += state.enqueued;
    totals.written += state.written;
    totals.dropped += state.dropped;
    totals.failed += state.failed;
  }
  return totals;
};

/**
 * Queues an audit event and returns immediately. Writes are drained
 * sequentially per adapter; a full queue drops the event and increments the
 * exported `getAuditQueueStats()` counters instead of applying backpressure to
 * authentication requests.
 */
export const logAuditEvent = async (
  params: AuditLogParams,
  deps: { auditDatabase?: AuditDatabaseAdapter; logger?: AuditErrorLogger }
): Promise<void> => {
  if (!deps.auditDatabase) return;

  const state = getQueueState(deps.auditDatabase);
  const requestId = params.requestId
    ? truncateString(redactLogMessage(params.requestId), MAX_REQUEST_ID_LENGTH)
    : undefined;

  const entry: Partial<AuditLogInterface> = {
    user: params.user || null,
    action: params.action,
    status: params.status,
    ip: params.ip ? truncateString(redactLogMessage(params.ip), MAX_IP_LENGTH) : null,
    userAgent: params.userAgent
      ? truncateString(redactLogMessage(params.userAgent), MAX_USER_AGENT_LENGTH)
      : null,
    provider: params.provider || null,
    metadata: sanitizeAuditMetadata(params.metadata),
    requestId: requestId ?? null
  };

  if (state.queue.length >= MAX_AUDIT_QUEUE_SIZE) {
    state.dropped += 1;
    deps.logger?.error('Audit queue full; dropping event:', params.action, params.status, {
      requestId
    });
    return;
  }

  state.queue.push({
    entry,
    action: params.action,
    status: params.status,
    requestId,
    logger: deps.logger
  });
  state.pending = state.queue.length;
  state.enqueued += 1;

  void drainAuditQueue(deps.auditDatabase, state);
};

type AuditContext = { ip?: string; userAgent?: string; requestId?: string };
type AuditDeps = { auditDatabase?: AuditDatabaseAdapter; logger?: AuditErrorLogger };
type AuditEventParams = Omit<AuditLogParams, 'ip' | 'userAgent' | 'requestId'> & {
  ip?: string | null;
  userAgent?: string | null;
  requestId?: string | null;
};

/**
 * Builds a fire-and-forget audit emitter bound to one request's context and
 * the injected adapter/logger. Services never await audit writes.
 */
export const createAuditLogger = (context: AuditContext, deps: AuditDeps) => {
  return (params: AuditEventParams): void => {
    void logAuditEvent(
      {
        ...params,
        ip: params.ip ?? context.ip,
        userAgent: params.userAgent ?? context.userAgent,
        requestId: params.requestId ?? context.requestId
      },
      deps
    );
  };
};
