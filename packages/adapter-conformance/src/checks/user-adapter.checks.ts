import {
  assertUserAdapterContract,
  type CreateUserInput,
  type User,
  type UserDatabaseAdapter,
  type UserQuery
} from '@cred-kit/core';
import {
  assert,
  assertDeepEqual,
  assertDuplicateKeyError,
  assertEqual,
  assertRejects,
  createCheck,
  randomOpaqueId,
  runChecks,
  uniqueId,
  type ConformanceCheck
} from '../helpers/conformance.helper.js';

export interface UserAdapterConformanceOptions {
  /**
   * Invoked before every check and once after the suite completes. Database
   * adapters should clear their user collection here so checks start from a
   * clean state.
   */
  reset?: () => void | Promise<void>;
  /**
   * Builds the record passed to `create` for a given unique id. Hosts with
   * extra required columns or schema validators can supply a custom factory;
   * it must apply `overrides` on top of its defaults.
   */
  createUser?: (uniqueId: string, overrides?: Partial<CreateUserInput>) => CreateUserInput;
}

const defaultCreateUser = (
  uniqueId: string,
  overrides: Partial<CreateUserInput> = {}
): CreateUserInput => ({
  username: `conf_${uniqueId}`,
  email: `conf_${uniqueId}@example.com`,
  password: 'conformance-password-hash',
  ...overrides
});

/**
 * Builds the reusable check list for a user adapter. Each check isolates its
 * fixtures with unique identifiers and resets storage before running.
 */
export const createUserAdapterConformanceChecks = (
  adapter: UserDatabaseAdapter,
  options: UserAdapterConformanceOptions = {}
): ConformanceCheck[] => {
  const reset = options.reset;
  const createUser = options.createUser ?? defaultCreateUser;
  const input = (uniqueId: string, overrides: Partial<CreateUserInput> = {}) =>
    createUser(uniqueId, overrides);

  return [
    createCheck('user', 'declares the required capabilities and methods', reset, async () => {
      assertUserAdapterContract(adapter);
    }),

    createCheck('user', 'creates, reads, updates, and deletes users', reset, async () => {
      const id = uniqueId();
      const userInput = input(id);
      const created = await adapter.create(userInput);

      assert(
        typeof created.id === 'string' && created.id.length > 0,
        'create() must return a user with a non-empty string id'
      );
      assertEqual(created.username, userInput.username, 'create() must return the stored username');
      assertEqual(created.email, userInput.email, 'create() must return the stored email');
      assert(created.createdAt instanceof Date, 'create() must return a Date createdAt');
      assert(created.updatedAt instanceof Date, 'create() must return a Date updatedAt');

      const found = await adapter.findOne({ id: created.id });
      assert(found !== null, 'findOne() must find a created user by id');
      assertEqual(found.id, created.id, 'findOne() must return the matching user');
      assertEqual(found.username, userInput.username, 'findOne() must return the stored username');
      assertEqual(found.email, userInput.email, 'findOne() must return the stored email');

      assertEqual(
        await adapter.findOne({ email: `missing-${id}@example.com` }),
        null,
        'findOne() must return null when no user matches'
      );

      const bio = `bio-${id}`;
      const updated = await adapter.update(created.id, { bio });
      assertEqual(updated.id, created.id, 'update() must return the updated user');
      assertEqual(updated.bio, bio, 'update() must apply the requested change');
      assertEqual(
        (await adapter.findOne({ id: created.id }))?.bio,
        bio,
        'update() must persist the requested change'
      );

      const other = await adapter.create(input(uniqueId()));
      await adapter.delete(created.id);
      assertEqual(
        await adapter.findOne({ id: created.id }),
        null,
        'delete() must remove the requested user'
      );
      assert(
        (await adapter.findOne({ id: other.id })) !== null,
        'delete() must not remove other users'
      );
      await adapter.delete(created.id);
    }),

    createCheck(
      'user',
      'findOneByTwoConditions matches either condition and ignores empty filters',
      reset,
      async () => {
        const marker = uniqueId();
        const alice = await adapter.create(
          input(uniqueId(), {
            username: `alice_${marker}`,
            email: `alice_${marker}@example.com`
          })
        );
        const bob = await adapter.create(
          input(uniqueId(), {
            username: `bob_${marker}`,
            email: `bob_${marker}@example.com`
          })
        );

        const either = await adapter.findOneByTwoConditions(
          { username: alice.username },
          { email: bob.email }
        );
        assert(
          either !== null && [alice.id, bob.id].includes(either.id),
          'findOneByTwoConditions() must match when either condition matches'
        );

        const secondOnly = await adapter.findOneByTwoConditions(
          { username: `missing_${marker}` },
          { email: bob.email }
        );
        assertEqual(
          secondOnly?.id,
          bob.id,
          'findOneByTwoConditions() must match the second condition'
        );

        assertEqual(
          await adapter.findOneByTwoConditions(
            { username: `missing_${marker}` },
            { email: `missing_${marker}@example.com` }
          ),
          null,
          'findOneByTwoConditions() must return null when neither condition matches'
        );
        assertEqual(
          await adapter.findOneByTwoConditions({ username: `missing_${marker}` }, {}),
          null,
          'findOneByTwoConditions() must ignore an empty condition and return null when the other misses'
        );
        assertEqual(
          await adapter.findOneByTwoConditions({}, {}),
          null,
          'findOneByTwoConditions() must return null when both conditions are empty'
        );
      }
    ),

    createCheck('user', 'incrementLoginAttempts is atomic under concurrency', reset, async () => {
      const created = await adapter.create(input(uniqueId()));
      const start = created.loginAttempts;
      const count = 8;

      const results = await Promise.all(
        Array.from({ length: count }, () => adapter.incrementLoginAttempts(created.id))
      );
      const sorted = [...results].sort((left, right) => left - right);
      const expected = Array.from({ length: count }, (_, index) => start + index + 1);

      assertDeepEqual(
        sorted,
        expected,
        'concurrent incrementLoginAttempts() calls must each return a unique attempt count'
      );
      assertEqual(
        (await adapter.findOne({ id: created.id }))?.loginAttempts,
        start + count,
        'concurrent incrementLoginAttempts() calls must persist every increment'
      );
      assertEqual(
        await adapter.incrementLoginAttempts(randomOpaqueId()),
        0,
        'incrementLoginAttempts() must return 0 for a missing user'
      );
    }),

    createCheck(
      'user',
      'translates duplicate-key violations into DuplicateKeyError',
      reset,
      async () => {
        const marker = uniqueId();
        const alice = await adapter.create(
          input(uniqueId(), {
            username: `alice_${marker}`,
            email: `alice_${marker}@example.com`
          })
        );
        const bobInput = input(uniqueId(), {
          username: `bob_${marker}`,
          email: `bob_${marker}@example.com`
        });
        const bob = await adapter.create(bobInput);

        await assertDuplicateKeyError(
          () =>
            adapter.create(
              input(uniqueId(), {
                username: alice.username,
                email: `other_${marker}@example.com`
              })
            ),
          'username',
          'create() must translate duplicate usernames'
        );
        await assertDuplicateKeyError(
          () =>
            adapter.create(
              input(uniqueId(), {
                username: `other_${marker}`,
                email: alice.email
              })
            ),
          'email',
          'create() must translate duplicate emails'
        );
        await assertDuplicateKeyError(
          () => adapter.update(bob.id, { username: alice.username }),
          'username',
          'update() must translate duplicate usernames'
        );
        await assertDuplicateKeyError(
          () => adapter.update(bob.id, { email: alice.email }),
          'email',
          'update() must translate duplicate emails'
        );
        await assertDuplicateKeyError(
          () => adapter.findOneAndUpdate({ id: bob.id }, { username: alice.username }),
          'username',
          'findOneAndUpdate() must translate duplicate usernames'
        );

        const storedBob = await adapter.findOne({ id: bob.id });
        assertEqual(
          storedBob?.username,
          bobInput.username,
          'a failed duplicate update must not change the username'
        );
        assertEqual(
          storedBob?.email,
          bobInput.email,
          'a failed duplicate update must not change the email'
        );
      }
    ),

    createCheck('user', 'findOneAndUpdate is an atomic compare-and-set', reset, async () => {
      const token = `cas-token-${uniqueId()}`;
      const created = await adapter.create(
        input(uniqueId(), {
          verificationToken: token,
          verificationTokenExpires: new Date(Date.now() + 60_000)
        })
      );
      const attempts = Array.from({ length: 8 }, (_, index) =>
        adapter.findOneAndUpdate(
          { id: created.id, verificationToken: token },
          { verificationToken: null, bio: `claimed-${index}` },
          { includeSensitive: true }
        )
      );

      const results = await Promise.all(attempts);
      const winners = results.filter((result): result is User => result !== null);

      assertEqual(
        winners.length,
        1,
        'exactly one concurrent compare-and-set caller must update the user'
      );
      assertEqual(winners[0].verificationToken, null, 'the winning update must be returned');
      assertEqual(winners[0].id, created.id, 'the winner must be the matching user');

      const stored = await adapter.findOne({ id: created.id }, { includeSensitive: true });
      assertEqual(stored?.bio, winners[0].bio, 'the winning update must be persisted');
      assertEqual(stored?.verificationToken, null, 'the claimed condition field must be cleared');

      assertEqual(
        await adapter.findOneAndUpdate(
          { id: created.id, verificationToken: token },
          { bio: 'replayed' }
        ),
        null,
        'a stale condition must return null after the compare-and-set won'
      );
      assertEqual(
        (await adapter.findOne({ id: created.id }))?.bio,
        winners[0].bio,
        'a stale conditional update must not modify the user'
      );
    }),

    createCheck(
      'user',
      'findOneAndUpdate supports $gt, $gte, $lt, $lte, and $ne query operators',
      reset,
      async () => {
        const now = Date.now();
        const future = new Date(now + 60_000);
        const past = new Date(now - 60_000);
        const token = `operator-token-${uniqueId()}`;
        const created = await adapter.create(
          input(uniqueId(), {
            verificationToken: token,
            verificationTokenExpires: future,
            unverifiedExpiresAt: past
          })
        );
        const marker = `operators-${uniqueId()}`;

        const matching: Array<[string, UserQuery]> = [
          ['$gt', { id: created.id, verificationTokenExpires: { $gt: new Date(now) } }],
          ['$gte', { id: created.id, verificationTokenExpires: { $gte: future } }],
          ['$lt', { id: created.id, unverifiedExpiresAt: { $lt: new Date(now) } }],
          ['$lte', { id: created.id, unverifiedExpiresAt: { $lte: past } }],
          ['$ne', { id: created.id, verificationToken: { $ne: 'different-token' } }]
        ];

        for (const [operator, condition] of matching) {
          const updated = await adapter.findOneAndUpdate(condition, {
            bio: `${marker}-${operator}`
          });
          assertEqual(
            updated?.id,
            created.id,
            `findOneAndUpdate() with a matching ${operator} condition must update the user`
          );
        }

        const nonMatching: Array<[string, UserQuery]> = [
          [
            '$gt',
            {
              id: created.id,
              verificationTokenExpires: { $gt: new Date(future.getTime() + 60_000) }
            }
          ],
          [
            '$gte',
            {
              id: created.id,
              verificationTokenExpires: { $gte: new Date(future.getTime() + 1) }
            }
          ],
          [
            '$lt',
            {
              id: created.id,
              unverifiedExpiresAt: { $lt: new Date(past.getTime() - 60_000) }
            }
          ],
          [
            '$lte',
            {
              id: created.id,
              unverifiedExpiresAt: { $lte: new Date(past.getTime() - 1) }
            }
          ],
          ['$ne', { id: created.id, verificationToken: { $ne: token } }]
        ];

        for (const [operator, condition] of nonMatching) {
          const updated = await adapter.findOneAndUpdate(condition, {
            bio: `${marker}-miss-${operator}`
          });
          assertEqual(
            updated,
            null,
            `findOneAndUpdate() with a non-matching ${operator} condition must return null`
          );
        }

        const stored = await adapter.findOne({ id: created.id });
        assertEqual(
          stored?.bio,
          `${marker}-$ne`,
          'non-matching operator conditions must not modify the user'
        );
      }
    ),

    createCheck(
      'user',
      'omits sensitive fields by default and returns them with includeSensitive',
      reset,
      async () => {
        const id = uniqueId();
        const token = `sensitive-token-${id}`;
        const userInput = input(id, { verificationToken: token });
        const created = await adapter.create(userInput);
        const createdRecord = created as unknown as Record<string, unknown>;

        assert(!('password' in createdRecord), 'create() must omit password hashes by default');
        assert(
          !('verificationToken' in createdRecord),
          'create() must omit verification tokens by default'
        );

        const found = await adapter.findOne({ id: created.id });
        assert(found !== null, 'findOne() must find a created user');
        const foundRecord = found as unknown as Record<string, unknown>;
        assert(!('password' in foundRecord), 'findOne() must omit password hashes by default');
        assert(
          !('verificationToken' in foundRecord),
          'findOne() must omit verification tokens by default'
        );

        const sensitive = await adapter.findOne({ id: created.id }, { includeSensitive: true });
        assertEqual(
          sensitive?.password,
          userInput.password,
          'includeSensitive must return the stored password hash'
        );
        assertEqual(
          sensitive?.verificationToken,
          token,
          'includeSensitive must return the stored verification token'
        );
      }
    ),

    createCheck(
      'user',
      'fails closed on empty filters unless allowEmptyFilter is set',
      reset,
      async () => {
        const created = await adapter.create(input(uniqueId()));

        await assertRejects(() => adapter.findOne({}), 'findOne({}) must reject');
        await assertRejects(
          () => adapter.findOneAndUpdate({}, { bio: 'empty-update' }),
          'findOneAndUpdate({}) must reject'
        );

        const found = await adapter.findOne({}, { allowEmptyFilter: true });
        assertEqual(found?.id, created.id, 'findOne() must match when the empty filter is allowed');

        const updated = await adapter.findOneAndUpdate(
          {},
          { bio: 'allowed-update' },
          { allowEmptyFilter: true }
        );
        assertEqual(
          updated?.id,
          created.id,
          'findOneAndUpdate() must allow an opted-in empty filter'
        );
        assertEqual(updated?.bio, 'allowed-update', 'the opted-in update must be persisted');
      }
    )
  ];
};

/** Runs every user-adapter conformance check, throwing the first failure. */
export const assertUserAdapterConformance = async (
  adapter: UserDatabaseAdapter,
  options: UserAdapterConformanceOptions = {}
): Promise<void> => {
  await runChecks(createUserAdapterConformanceChecks(adapter, options), options.reset);
};
