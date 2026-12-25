import type { RefreshTokenDatabaseAdapter, UserDatabaseAdapter } from '@cred-kit/core';
import {
  assertRefreshTokenAdapterConformance,
  type RefreshTokenAdapterConformanceOptions
} from './checks/refresh-token-adapter.checks.js';
import {
  assertUserAdapterConformance,
  type UserAdapterConformanceOptions
} from './checks/user-adapter.checks.js';

export {
  AdapterConformanceError,
  type AdapterConformanceKind
} from './errors/adapter-conformance-error.js';
export {
  createUserAdapterConformanceChecks,
  assertUserAdapterConformance,
  type UserAdapterConformanceOptions
} from './checks/user-adapter.checks.js';
export {
  createRefreshTokenAdapterConformanceChecks,
  assertRefreshTokenAdapterConformance,
  type RefreshTokenAdapterConformanceOptions
} from './checks/refresh-token-adapter.checks.js';
export type { ConformanceCheck } from './helpers/conformance.helper.js';

/** The storage adapters required by `@cred-kit/express` and `@cred-kit/core`. */
export interface AdapterConformanceTargets {
  user?: UserDatabaseAdapter;
  refreshToken?: RefreshTokenDatabaseAdapter;
}

export interface AdapterConformanceOptions {
  user?: UserAdapterConformanceOptions;
  refreshToken?: RefreshTokenAdapterConformanceOptions;
}

/**
 * Runs the conformance suites for the supplied storage adapters. At least one
 * adapter is required; both are checked when supplied.
 */
export const assertAdapterConformance = async (
  adapters: AdapterConformanceTargets,
  options: AdapterConformanceOptions = {}
): Promise<void> => {
  if (!adapters.user && !adapters.refreshToken) {
    throw new Error(
      '@cred-kit/adapter-conformance: supply at least one adapter to a conformance target'
    );
  }

  if (adapters.user) {
    await assertUserAdapterConformance(adapters.user, options.user);
  }

  if (adapters.refreshToken) {
    await assertRefreshTokenAdapterConformance(adapters.refreshToken, options.refreshToken);
  }
};
