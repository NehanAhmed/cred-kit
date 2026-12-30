import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEmailSendGuard } from './reliability.js';

afterEach(() => {
  vi.useRealTimers();
});

const deferred = () => {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
};

describe('createEmailSendGuard', () => {
  it('bounds concurrent sends and rejects work once the queue is full', async () => {
    const guard = createEmailSendGuard({ maxConcurrentSends: 1, maxQueuedSends: 1 });
    const order: string[] = [];
    const first = deferred();

    const firstRun = guard.run(async () => {
      order.push('first:start');
      await first.promise;
      order.push('first:end');
    });
    const secondRun = guard.run(async () => {
      order.push('second');
    });

    await expect(guard.run(async () => {})).rejects.toThrow(/queue is full/);

    first.resolve();
    await Promise.all([firstRun, secondRun]);
    expect(order).toEqual(['first:start', 'first:end', 'second']);
  });

  it('releases a slot when a send fails', async () => {
    const guard = createEmailSendGuard({ maxConcurrentSends: 1 });

    await expect(guard.run(async () => Promise.reject(new Error('boom')))).rejects.toThrow('boom');
    await expect(guard.run(async () => 'ok')).resolves.toBe('ok');
  });

  it('opens the circuit after consecutive failures and probes again after the cooldown', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const guard = createEmailSendGuard({
      maxConcurrentSends: 1,
      circuitBreaker: { failureThreshold: 2, cooldownMs: 1_000 }
    });

    await expect(guard.run(async () => Promise.reject(new Error('down')))).rejects.toThrow('down');
    await expect(guard.run(async () => Promise.reject(new Error('down')))).rejects.toThrow('down');
    await expect(guard.run(async () => Promise.reject(new Error('down')))).rejects.toThrow(
      /temporarily paused/
    );

    vi.advanceTimersByTime(1_000);
    await expect(guard.run(async () => 'recovered')).resolves.toBe('recovered');
    await expect(guard.run(async () => 'done')).resolves.toBe('done');
  });

  it('re-opens the circuit when the half-open probe fails', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
    const guard = createEmailSendGuard({
      maxConcurrentSends: 1,
      circuitBreaker: { failureThreshold: 1, cooldownMs: 500 }
    });

    await expect(guard.run(async () => Promise.reject(new Error('down')))).rejects.toThrow('down');
    await expect(guard.run(async () => 'nope')).rejects.toThrow(/temporarily paused/);

    vi.advanceTimersByTime(500);
    await expect(guard.run(async () => Promise.reject(new Error('still down')))).rejects.toThrow(
      'still down'
    );
    await expect(guard.run(async () => 'nope')).rejects.toThrow(/temporarily paused/);
  });

  it.each([
    ['maxConcurrentSends', { maxConcurrentSends: 0 }],
    ['maxQueuedSends', { maxQueuedSends: -1 }],
    ['circuitBreaker.failureThreshold', { circuitBreaker: { failureThreshold: 0 } }],
    ['circuitBreaker.cooldownMs', { circuitBreaker: { cooldownMs: 1.5 } }]
  ])('rejects an invalid option: %s', (name, options) => {
    expect(() => createEmailSendGuard(options)).toThrow(name);
  });
});
