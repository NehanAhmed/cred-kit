import { describe, it, expect, vi } from 'vitest';
import {
  MAX_AUDIT_QUEUE_SIZE,
  createAuditLogger,
  getAuditQueueStats,
  hashAuditIdentifier,
  logAuditEvent,
  sanitizeAuditMetadata
} from './audit.helper.js';
import { makeDeps, type StoredAuditLog } from '../__tests__/fakes.js';

const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

describe('logAuditEvent', () => {
  it('reports failures through the injected logger without throwing', async () => {
    const deps = makeDeps();
    vi.spyOn(deps.audit, 'create').mockRejectedValue(new Error('audit store down'));
    const errors: unknown[][] = [];

    await expect(
      logAuditEvent(
        { action: 'login', status: 'success' },
        {
          auditDatabase: deps.audit,
          logger: { error: (...args: unknown[]) => errors.push(args) }
        }
      )
    ).resolves.toBeUndefined();

    await settle();
    expect(errors).toHaveLength(1);
    expect(errors[0]).toEqual(expect.arrayContaining(['Audit log error:', 'login', 'success']));
    expect(getAuditQueueStats(deps.audit)).toMatchObject({ failed: 1, dropped: 1, written: 0 });
  });

  it('keeps audit failures isolated when no logger is provided', async () => {
    const deps = makeDeps();
    vi.spyOn(deps.audit, 'create').mockRejectedValue(new Error('audit store down'));

    await expect(
      logAuditEvent({ action: 'login', status: 'success' }, { auditDatabase: deps.audit })
    ).resolves.toBeUndefined();

    await settle();
    expect(getAuditQueueStats(deps.audit)).toMatchObject({ failed: 1, dropped: 1 });
  });

  it('does nothing when no audit database is configured', async () => {
    await expect(
      logAuditEvent({ action: 'login', status: 'success' }, {})
    ).resolves.toBeUndefined();
  });

  it('returns before the storage write completes and drains asynchronously', async () => {
    const deps = makeDeps();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const createSpy = vi.spyOn(deps.audit, 'create').mockImplementation(async (entry) => {
      await gate;
      return { ...(entry as StoredAuditLog), createdAt: new Date() } as StoredAuditLog;
    });

    await logAuditEvent(
      { action: 'login', status: 'success', requestId: 'req-async' },
      { auditDatabase: deps.audit }
    );

    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(getAuditQueueStats(deps.audit)).toEqual({
      pending: 0,
      enqueued: 1,
      written: 0,
      dropped: 0,
      failed: 0
    });

    release();
    await settle();
    expect(getAuditQueueStats(deps.audit)).toEqual({
      pending: 0,
      enqueued: 1,
      written: 1,
      dropped: 0,
      failed: 0
    });
  });

  it('drops events with a logger message when the bounded queue is full', async () => {
    const deps = makeDeps();
    const gate = new Promise<void>(() => {});
    vi.spyOn(deps.audit, 'create').mockImplementation(async (entry) => {
      await gate;
      return { ...(entry as StoredAuditLog), createdAt: new Date() } as StoredAuditLog;
    });
    const errors: unknown[][] = [];
    const logger = { error: (...args: unknown[]) => errors.push(args) };

    await logAuditEvent({ action: 'login', status: 'success' }, { auditDatabase: deps.audit });
    for (let i = 0; i < MAX_AUDIT_QUEUE_SIZE; i += 1) {
      await logAuditEvent(
        { action: 'profile_update', status: 'success' },
        { auditDatabase: deps.audit, logger }
      );
    }
    await logAuditEvent(
      { action: 'logout', status: 'success', requestId: 'req-full' },
      { auditDatabase: deps.audit, logger }
    );

    expect(getAuditQueueStats(deps.audit)).toMatchObject({
      pending: MAX_AUDIT_QUEUE_SIZE,
      enqueued: MAX_AUDIT_QUEUE_SIZE + 1,
      dropped: 1
    });
    expect(errors).toEqual([
      [
        'Audit queue full; dropping event:',
        'logout',
        'success',
        expect.objectContaining({ requestId: 'req-full' })
      ]
    ]);
  });

  it('sanitizes metadata, redacts identifiers, truncates fields and preserves requestId', async () => {
    const deps = makeDeps();
    const circular: Record<string, unknown> = { safe: 'value' };
    circular.self = circular;
    const withProto = JSON.parse('{"__proto__":"x","safe":"ok"}');

    await logAuditEvent(
      {
        action: 'profile_update',
        status: 'success',
        ip: `1.2.3.4\u0000${'x'.repeat(100)}`,
        userAgent: `Agent ${'a'.repeat(400)}`,
        requestId: `req-${'z'.repeat(200)}`,
        metadata: {
          password: 'secret',
          passwordHash: 'hash',
          accessToken: 'token',
          cookie: 'cookie',
          api_key: 'key',
          credentials: 'credential',
          constructor: 'bad',
          prototype: 'bad',
          safeKey: 'user@example.com token=abc',
          long: 'a'.repeat(300),
          items: Array.from({ length: 25 }, (_, index) => index),
          when: new Date('2026-01-02T03:04:05.000Z'),
          big: BigInt(123),
          nan: Number.NaN,
          inf: Number.POSITIVE_INFINITY,
          nested: { a: { b: { c: { d: { e: { f: 'deep' } } } } } },
          circular,
          withProto
        }
      },
      { auditDatabase: deps.audit }
    );
    await settle();

    expect(deps.audit.logs).toHaveLength(1);
    const entry = deps.audit.logs[0];
    expect(entry.action).toBe('profile_update');
    expect(entry.ip).toHaveLength(64);
    expect(entry.ip).not.toMatch(/[\u0000-\u001f]/);
    expect(entry.userAgent).toHaveLength(256);
    expect(entry.requestId).toHaveLength(128);
    expect(entry.requestId?.startsWith('req-')).toBe(true);

    const metadata = entry.metadata as Record<string, unknown>;
    expect(metadata).not.toHaveProperty('password');
    expect(metadata).not.toHaveProperty('passwordHash');
    expect(metadata).not.toHaveProperty('accessToken');
    expect(metadata).not.toHaveProperty('cookie');
    expect(metadata).not.toHaveProperty('api_key');
    expect(metadata).not.toHaveProperty('credentials');
    expect(metadata).not.toHaveProperty('constructor');
    expect(metadata).not.toHaveProperty('prototype');
    expect(metadata.safeKey).toBe('[redacted-email] token=[redacted]');
    expect(metadata.long).toBe('a'.repeat(256));
    expect(metadata.items).toEqual(Array.from({ length: 20 }, (_, index) => index));
    expect(metadata.when).toBe('2026-01-02T03:04:05.000Z');
    expect(metadata.big).toBe('123');
    expect(metadata.nan).toBeNull();
    expect(metadata.inf).toBeNull();
    expect(metadata.nested).toEqual({
      a: { b: { c: { d: '[truncated]' } } }
    });
    expect(metadata.circular).toEqual({ safe: 'value', self: '[circular]' });
    expect(metadata.withProto).toEqual({ safe: 'ok' });
  });

  it('returns null metadata for non-object metadata values', () => {
    expect(sanitizeAuditMetadata(null)).toBeNull();
    expect(sanitizeAuditMetadata(undefined)).toBeNull();
    expect(sanitizeAuditMetadata([] as unknown as Record<string, unknown>)).toBeNull();
  });

  it('tracks aggregate queue stats across adapters', async () => {
    const first = makeDeps();
    const second = makeDeps();
    const before = getAuditQueueStats();

    await logAuditEvent({ action: 'login', status: 'success' }, { auditDatabase: first.audit });
    await logAuditEvent({ action: 'logout', status: 'success' }, { auditDatabase: second.audit });
    await settle();

    const after = getAuditQueueStats();
    expect(after.enqueued - before.enqueued).toBe(2);
    expect(after.written - before.written).toBe(2);
    expect(getAuditQueueStats()).toEqual(after);
  });
});

describe('hashAuditIdentifier', () => {
  it('normalizes case, whitespace and NFKC before hashing', () => {
    const canonical = hashAuditIdentifier('test@example.com');
    expect(hashAuditIdentifier('  TEST@Example.COM ')).toBe(canonical);
    expect(hashAuditIdentifier('\uff54\uff45\uff53\uff54@example.com')).toBe(canonical);
    expect(hashAuditIdentifier('other@example.com')).not.toBe(canonical);
  });

  it('produces a short deterministic hash that does not expose the input', () => {
    const value = 'secret-user@example.com';
    const hash = hashAuditIdentifier(value);
    expect(hash).toMatch(/^[a-f0-9]{32}$/);
    expect(hash).not.toContain('secret-user');
    expect(hash).not.toContain('example.com');
  });
});

describe('createAuditLogger', () => {
  it('binds request context to emitted events and allows per-event overrides', async () => {
    const deps = makeDeps();
    const audit = createAuditLogger(
      { ip: '10.0.0.1', userAgent: 'jest-agent', requestId: 'req-1' },
      { auditDatabase: deps.audit }
    );

    audit({ action: 'login', status: 'success' });
    audit({
      action: 'profile_update',
      status: 'failure',
      ip: '10.0.0.2',
      requestId: 'req-2',
      user: 'user-1'
    });
    await settle();

    expect(deps.audit.logs).toHaveLength(2);
    expect(deps.audit.logs[0]).toMatchObject({
      action: 'login',
      status: 'success',
      ip: '10.0.0.1',
      userAgent: 'jest-agent',
      requestId: 'req-1'
    });
    expect(deps.audit.logs[1]).toMatchObject({
      action: 'profile_update',
      status: 'failure',
      ip: '10.0.0.2',
      userAgent: 'jest-agent',
      requestId: 'req-2',
      user: 'user-1'
    });
  });
});
