import { DuplicateKeyError } from '@cred-kit/core';
import crypto from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import {
  AdapterConformanceError,
  type AdapterConformanceKind
} from '../errors/adapter-conformance-error.js';

/** One reusable conformance check. */
export interface ConformanceCheck {
  readonly name: string;
  run(): Promise<void>;
}

export type ResetHook = () => void | Promise<void>;

class ConformanceAssertionError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ConformanceAssertionError';
  }
}

/** Generates a short, URL/username-safe unique fragment for test records. */
export const uniqueId = (): string => crypto.randomUUID().replaceAll('-', '').slice(0, 16);

/**
 * Generates a 24-character hex id. MongoDB ObjectIds are valid 24-character hex
 * strings, and any other adapter can treat it as an opaque missing id.
 */
export const randomOpaqueId = (): string => crypto.randomBytes(12).toString('hex');

export function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new ConformanceAssertionError(message);
}

const format = (value: unknown): string => {
  if (value instanceof Date) return `Date(${value.toISOString()})`;
  if (value instanceof Error) return `${value.name}: ${value.message}`;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
};

export const assertEqual = <T>(actual: T, expected: T, message: string): void => {
  if (!Object.is(actual, expected)) {
    throw new ConformanceAssertionError(
      `${message}: expected ${format(expected)}, received ${format(actual)}`
    );
  }
};

export const assertDeepEqual = (actual: unknown, expected: unknown, message: string): void => {
  if (!isDeepStrictEqual(actual, expected)) {
    throw new ConformanceAssertionError(
      `${message}: expected ${format(expected)}, received ${format(actual)}`
    );
  }
};

export const assertRejects = async (
  operation: () => Promise<unknown>,
  message: string
): Promise<unknown> => {
  try {
    await operation();
  } catch (error) {
    return error;
  }

  throw new ConformanceAssertionError(
    `${message}: expected the operation to reject, but it resolved`
  );
};

export const assertDuplicateKeyError = async (
  operation: () => Promise<unknown>,
  expectedField: string,
  message: string
): Promise<void> => {
  const error = await assertRejects(operation, message);

  if (!(error instanceof DuplicateKeyError)) {
    throw new ConformanceAssertionError(
      `${message}: expected DuplicateKeyError, received ${format(error)}`
    );
  }

  // `field` is optional in the contract, but when an adapter reports it, it
  // must identify the conflicting field so core can produce an accurate error.
  if (error.field !== undefined && error.field !== expectedField) {
    throw new ConformanceAssertionError(
      `${message}: expected DuplicateKeyError field "${expectedField}", received "${error.field}"`
    );
  }
};

export const createCheck = (
  adapter: AdapterConformanceKind,
  name: string,
  reset: ResetHook | undefined,
  run: () => Promise<void>
): ConformanceCheck => ({
  name,
  async run() {
    await reset?.();

    try {
      await run();
    } catch (error) {
      if (error instanceof AdapterConformanceError) throw error;

      const message = error instanceof Error ? error.message : String(error);
      throw new AdapterConformanceError(adapter, name, message, { cause: error });
    }
  }
});

export const runChecks = async (
  checks: readonly ConformanceCheck[],
  reset: ResetHook | undefined
): Promise<void> => {
  let failed = false;

  try {
    for (const check of checks) {
      await check.run();
    }
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    if (reset) {
      try {
        await reset();
      } catch (cleanupError) {
        // Do not mask an adapter conformance failure with a cleanup failure.
        if (!failed) throw cleanupError;
      }
    }
  }
};
