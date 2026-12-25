import type {
  AdapterCapabilities,
  RefreshTokenDatabaseAdapter,
  UserDatabaseAdapter
} from '../types/deps.types.js';

const assertCapabilities = (name: string, value: unknown): void => {
  if (value === null || typeof value !== 'object') {
    throw new Error(`cred-kit: "${name}" adapter must declare capabilities`);
  }

  const capabilities = value as Partial<AdapterCapabilities>;
  if (
    capabilities.contractVersion !== 1 ||
    capabilities.atomicCompareAndSet !== true ||
    capabilities.uniqueConstraints !== true ||
    capabilities.queryOperators !== true
  ) {
    throw new Error(
      `cred-kit: "${name}" adapter must declare contractVersion 1, atomicCompareAndSet, uniqueConstraints, and queryOperators`
    );
  }
};

const USER_METHODS = [
  'findOne',
  'create',
  'delete',
  'update',
  'findOneByTwoConditions',
  'incrementLoginAttempts',
  'findOneAndUpdate'
] as const;

const REFRESH_METHODS = [
  'findOne',
  'create',
  'delete',
  'update',
  'findOneAndUpdate',
  'deleteMany'
] as const;

export const assertUserAdapterContract = (adapter: UserDatabaseAdapter): void => {
  assertCapabilities('user', (adapter as Partial<UserDatabaseAdapter> | null)?.capabilities);
  for (const method of USER_METHODS) {
    if (typeof adapter?.[method] !== 'function') {
      throw new Error(`cred-kit: "user" adapter is missing required method "${method}"`);
    }
  }
};

export const assertRefreshTokenAdapterContract = (adapter: RefreshTokenDatabaseAdapter): void => {
  assertCapabilities(
    'refreshToken',
    (adapter as Partial<RefreshTokenDatabaseAdapter> | null)?.capabilities
  );
  for (const method of REFRESH_METHODS) {
    if (typeof adapter?.[method] !== 'function') {
      throw new Error(`cred-kit: "refreshToken" adapter is missing required method "${method}"`);
    }
  }
};
