import type { CreateUserInput, RefreshToken, User, UserQuery } from '@cred-kit/core';
import { describe, expect, it } from 'vitest';
import {
  AdapterConformanceError,
  assertAdapterConformance,
  assertRefreshTokenAdapterConformance,
  assertUserAdapterConformance,
  createRefreshTokenAdapterConformanceChecks,
  createUserAdapterConformanceChecks
} from '../index.js';
import { ReferenceRefreshTokenAdapter, ReferenceUserAdapter, matchesFilter } from './fakes.js';

class UserAdapterWithoutCapabilities extends ReferenceUserAdapter {
  override readonly capabilities = undefined as unknown as ReferenceUserAdapter['capabilities'];
}

class NonAtomicUserAdapter extends ReferenceUserAdapter {
  override async findOneAndUpdate(
    condition: UserQuery,
    updates: Partial<User>
  ): Promise<User | null> {
    const match = this.users.find((user) => matchesFilter(user, condition)) ?? null;
    if (match) this.assertUnique(updates, match.id);
    await Promise.resolve();
    if (!match) return null;

    Object.assign(match, updates, { updatedAt: new Date() });
    return { ...match };
  }
}

class OperatorIgnoringUserAdapter extends ReferenceUserAdapter {
  override async findOneAndUpdate(
    condition: UserQuery,
    updates: Partial<User>
  ): Promise<User | null> {
    const entries = Object.entries(condition as Record<string, unknown>);
    const match =
      this.users.find((user) => {
        const record = user as unknown as Record<string, unknown>;
        return entries.every(([key, value]) => {
          if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
            return true;
          }
          return record[key] === value;
        });
      }) ?? null;
    if (!match) return null;

    this.assertUnique(updates, match.id);
    Object.assign(match, updates, { updatedAt: new Date() });
    return { ...match };
  }
}

class RawDuplicateUserAdapter extends ReferenceUserAdapter {
  override async create(input: CreateUserInput): Promise<User> {
    try {
      return await super.create(input);
    } catch (error) {
      if (error instanceof Error && error.name === 'DuplicateKeyError') {
        throw new Error(`native duplicate key: ${error.message}`);
      }
      throw error;
    }
  }
}

class NonAtomicRefreshTokenAdapter extends ReferenceRefreshTokenAdapter {
  override async findOneAndUpdate(
    condition: Partial<RefreshToken>,
    updation: Partial<RefreshToken>
  ): Promise<RefreshToken | null> {
    const match = this.tokens.find((token) => matchesFilter(token, condition)) ?? null;
    if (match) this.assertUnique(updation, match.internalId);
    await Promise.resolve();
    if (!match) return null;

    Object.assign(match, updation);
    const { internalId: _internalId, ...token } = match;
    return { ...token };
  }
}

class PermissiveDeleteManyAdapter extends ReferenceRefreshTokenAdapter {
  override async deleteMany(filter: Partial<RefreshToken>): Promise<void> {
    const entries = Object.entries(filter).filter(([, value]) => value !== undefined);
    if (entries.length === 0) {
      this.tokens.length = 0;
      return;
    }

    await super.deleteMany(filter);
  }
}

const captureFailure = async (promise: Promise<void>): Promise<AdapterConformanceError> => {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AdapterConformanceError);
    return error as AdapterConformanceError;
  }

  throw new Error('Expected adapter conformance to fail');
};

describe('@cred-kit/adapter-conformance', () => {
  it('passes reference adapters through the combined suite', async () => {
    const user = new ReferenceUserAdapter();
    const refreshToken = new ReferenceRefreshTokenAdapter();

    await expect(
      assertAdapterConformance(
        { user, refreshToken },
        {
          user: { reset: () => user.clear() },
          refreshToken: { reset: () => refreshToken.clear() }
        }
      )
    ).resolves.toBeUndefined();
  });

  it('supports custom record factories and user ids', async () => {
    const user = new ReferenceUserAdapter();
    await assertUserAdapterConformance(user, {
      reset: () => user.clear(),
      createUser: (id, overrides = {}) => ({
        username: `custom_${id}`,
        email: `custom_${id}@example.com`,
        password: 'conformance-password-hash',
        ...overrides
      })
    });

    const refreshToken = new ReferenceRefreshTokenAdapter();
    let userSequence = 0;
    await assertRefreshTokenAdapterConformance(refreshToken, {
      reset: () => refreshToken.clear(),
      createUserId: () => (++userSequence).toString(16).padStart(24, '0'),
      createToken: (_id, overrides) => ({ ...overrides }) as RefreshToken
    });
  });

  it('exposes individually runnable check lists', () => {
    const userChecks = createUserAdapterConformanceChecks(new ReferenceUserAdapter());
    const refreshChecks = createRefreshTokenAdapterConformanceChecks(
      new ReferenceRefreshTokenAdapter()
    );

    expect(userChecks.length).toBeGreaterThan(0);
    expect(refreshChecks.length).toBeGreaterThan(0);
    for (const check of [...userChecks, ...refreshChecks]) {
      expect(check.name).toBeTypeOf('string');
      expect(check.name.length).toBeGreaterThan(0);
      expect(check.run).toBeTypeOf('function');
    }
  });

  it('rejects an empty target set', async () => {
    await expect(assertAdapterConformance({})).rejects.toThrow(/at least one adapter/);
  });

  it('fails when an adapter does not declare the required capabilities', async () => {
    const error = await captureFailure(
      assertUserAdapterConformance(new UserAdapterWithoutCapabilities())
    );

    expect(error.adapter).toBe('user');
    expect(error.check).toMatch(/capabilities/);
    expect(error.message).toMatch(/capabilities/);
  });

  it('fails when user findOneAndUpdate is not an atomic compare-and-set', async () => {
    const error = await captureFailure(assertUserAdapterConformance(new NonAtomicUserAdapter()));

    expect(error.adapter).toBe('user');
    expect(error.check).toMatch(/atomic compare-and-set/);
    expect(error.message).toMatch(/exactly one concurrent/);
  });

  it('fails when user query operators are ignored', async () => {
    const error = await captureFailure(
      assertUserAdapterConformance(new OperatorIgnoringUserAdapter())
    );

    expect(error.adapter).toBe('user');
    expect(error.check).toMatch(/query operators/);
    expect(error.message).toMatch(/\$gt/);
  });

  it('fails when duplicate-key errors are not translated', async () => {
    const error = await captureFailure(assertUserAdapterConformance(new RawDuplicateUserAdapter()));

    expect(error.adapter).toBe('user');
    expect(error.check).toMatch(/duplicate-key/);
    expect(error.message).toMatch(/DuplicateKeyError/);
  });

  it('fails when refresh-token claims are not atomic under concurrency', async () => {
    const error = await captureFailure(
      assertRefreshTokenAdapterConformance(new NonAtomicRefreshTokenAdapter())
    );

    expect(error.adapter).toBe('refreshToken');
    expect(error.check).toMatch(/atomic compare-and-set/);
    expect(error.message).toMatch(/exactly one concurrent/);
  });

  it('fails when deleteMany accepts an empty filter', async () => {
    const error = await captureFailure(
      assertRefreshTokenAdapterConformance(new PermissiveDeleteManyAdapter())
    );

    expect(error.adapter).toBe('refreshToken');
    expect(error.check).toMatch(/deleteMany rejects empty/);
    expect(error.message).toMatch(/deleteMany\(\{\}\)/);
  });
});
