import {
  assertRefreshTokenAdapterContract,
  type RefreshToken,
  type RefreshTokenDatabaseAdapter
} from '@cred-kit/core';
import {
  assert,
  assertDuplicateKeyError,
  assertEqual,
  assertRejects,
  createCheck,
  randomOpaqueId,
  runChecks,
  uniqueId,
  type ConformanceCheck
} from '../helpers/conformance.helper.js';

export interface RefreshTokenAdapterConformanceOptions {
  /**
   * Invoked before every check and once after the suite completes. Database
   * adapters should clear their refresh-token collection here.
   */
  reset?: () => void | Promise<void>;
  /**
   * Produces the `user` reference for generated tokens. Each call should return
   * a distinct id that the storage backend accepts (for MongoDB that means a
   * 24-character hex ObjectId string). Defaults to a random 24-character hex id.
   */
  createUserId?: () => string;
  /**
   * Builds the record passed to `create`. `overrides` already contains a full
   * default token (lookupId, token, user, family, expiresAt, consumed); custom
   * factories can add required columns while preserving those values.
   */
  createToken?: (uniqueId: string, overrides: Partial<RefreshToken>) => RefreshToken;
}

const defaultCreateToken = (_uniqueId: string, overrides: Partial<RefreshToken>): RefreshToken => ({
  lookupId: `lookup-${_uniqueId}`,
  token: `token-${_uniqueId}`,
  user: randomOpaqueId(),
  family: `family-${_uniqueId}`,
  expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  consumed: false,
  ...overrides
});

/**
 * Builds the reusable check list for a refresh-token adapter. The concurrency
 * check proves that `findOneAndUpdate` is a real compare-and-set, which is what
 * makes refresh-token rotation and replay detection race-free.
 */
export const createRefreshTokenAdapterConformanceChecks = (
  adapter: RefreshTokenDatabaseAdapter,
  options: RefreshTokenAdapterConformanceOptions = {}
): ConformanceCheck[] => {
  const reset = options.reset;
  const createUserId = options.createUserId ?? randomOpaqueId;
  const createToken = options.createToken ?? defaultCreateToken;

  const baseToken = (overrides: Partial<RefreshToken> = {}): RefreshToken => {
    const id = uniqueId();

    return createToken(id, {
      lookupId: `lookup-${id}`,
      token: `token-${id}`,
      user: createUserId(),
      family: `family-${id}`,
      expiresAt: new Date(Date.now() + 60 * 60 * 1000),
      consumed: false,
      ...overrides
    });
  };

  return [
    createCheck(
      'refreshToken',
      'declares the required capabilities and methods',
      reset,
      async () => {
        assertRefreshTokenAdapterContract(adapter);
      }
    ),

    createCheck(
      'refreshToken',
      'creates, finds, and deletes refresh tokens by stored token',
      reset,
      async () => {
        const id = uniqueId();
        const tokenValue = `token-${id}`;
        const lookupId = `lookup-${id}`;
        const expiresAt = new Date(Date.now() + 60_000);
        const input = baseToken({ token: tokenValue, lookupId, expiresAt });
        const created = await adapter.create(input);
        const second = await adapter.create(baseToken());

        assertEqual(created.token, tokenValue, 'create() must return the stored token value');
        assertEqual(created.lookupId, lookupId, 'create() must persist lookupId');
        assertEqual(created.user, input.user, 'create() must preserve the string user reference');
        assertEqual(created.family, input.family, 'create() must return the stored family');
        assertEqual(created.consumed, false, 'create() must return consumed=false');
        assert(
          created.expiresAt instanceof Date && created.expiresAt.getTime() === expiresAt.getTime(),
          'create() must preserve expiresAt as a Date'
        );

        const foundByLookup = await adapter.findOne({ lookupId });
        assert(foundByLookup !== null, 'findOne() must find a token by lookupId');
        assertEqual(foundByLookup.token, tokenValue, 'findOne() must return the matching token');
        assertEqual(foundByLookup.family, input.family, 'findOne() must return the stored family');

        const foundByToken = await adapter.findOne({ token: tokenValue });
        assertEqual(
          foundByToken?.lookupId,
          lookupId,
          'findOne() must find a token by its stored token hash'
        );
        assertEqual(
          await adapter.findOne({ lookupId: `missing-${id}` }),
          null,
          'findOne() must return null when no token matches'
        );

        await adapter.delete(tokenValue);
        assertEqual(
          await adapter.findOne({ token: tokenValue }),
          null,
          'delete() must remove the token matching the stored token hash'
        );
        assert(
          (await adapter.findOne({ lookupId: second.lookupId })) !== null,
          'delete() must not remove other tokens'
        );
        await adapter.delete(tokenValue);
      }
    ),

    createCheck(
      'refreshToken',
      'translates duplicate token and lookupId violations into DuplicateKeyError',
      reset,
      async () => {
        const marker = uniqueId();
        const lookupA = `lookup-${marker}-a`;
        const lookupB = `lookup-${marker}-b`;
        const tokenA = `token-${marker}-a`;
        const tokenB = `token-${marker}-b`;

        await adapter.create(baseToken({ lookupId: lookupA, token: tokenA }));
        await assertDuplicateKeyError(
          () => adapter.create(baseToken({ lookupId: lookupB, token: tokenA })),
          'token',
          'create() must translate duplicate token hashes'
        );
        await assertDuplicateKeyError(
          () => adapter.create(baseToken({ lookupId: lookupA, token: tokenB })),
          'lookupId',
          'create() must translate duplicate lookupId values'
        );

        const second = await adapter.create(baseToken({ lookupId: lookupB, token: tokenB }));
        await assertDuplicateKeyError(
          () => adapter.findOneAndUpdate({ token: second.token }, { lookupId: lookupA }),
          'lookupId',
          'findOneAndUpdate() must translate duplicate lookupId values'
        );
        await assertDuplicateKeyError(
          () => adapter.findOneAndUpdate({ token: second.token }, { token: tokenA }),
          'token',
          'findOneAndUpdate() must translate duplicate token hashes'
        );

        const stored = await adapter.findOne({ token: tokenB });
        assertEqual(
          stored?.lookupId,
          lookupB,
          'a failed duplicate update must leave the token intact'
        );
      }
    ),

    createCheck(
      'refreshToken',
      'findOneAndUpdate is an atomic compare-and-set under concurrent replay',
      reset,
      async () => {
        const marker = uniqueId();
        const lookupId = `lookup-${marker}`;
        const input = baseToken({ lookupId, token: `token-${marker}` });
        const created = await adapter.create(input);

        const results = await Promise.all(
          Array.from({ length: 8 }, () =>
            adapter.findOneAndUpdate({ lookupId, consumed: false }, { consumed: true })
          )
        );
        const winners = results.filter((result): result is RefreshToken => result !== null);

        assertEqual(winners.length, 1, 'exactly one concurrent refresh-token claim may succeed');
        assertEqual(winners[0].token, created.token, 'the winning claim must return the token');
        assertEqual(winners[0].consumed, true, 'the winning claim must return consumed=true');
        assertEqual(
          await adapter.findOneAndUpdate({ lookupId, consumed: false }, { consumed: true }),
          null,
          'a consumed refresh token must not be claimable again'
        );
        assertEqual(
          (await adapter.findOne({ lookupId }))?.consumed,
          true,
          'the stored token must remain marked consumed'
        );
      }
    ),

    createCheck(
      'refreshToken',
      'deleteMany removes only tokens matching the supplied filter',
      reset,
      async () => {
        const marker = uniqueId();
        const userOne = createUserId();
        const userTwo = createUserId();
        assert(userOne !== userTwo, 'createUserId() must return distinct user ids for two calls');
        const familyOne = `family-${marker}-one`;
        const familyTwo = `family-${marker}-two`;

        const first = await adapter.create(baseToken({ family: familyOne, user: userOne }));
        const second = await adapter.create(baseToken({ family: familyOne, user: userOne }));
        const third = await adapter.create(baseToken({ family: familyOne, user: userTwo }));
        const fourth = await adapter.create(baseToken({ family: familyTwo, user: userOne }));

        await adapter.deleteMany({ family: familyOne, user: userOne });
        assertEqual(
          await adapter.findOne({ token: first.token }),
          null,
          'family+user delete must remove matching tokens'
        );
        assertEqual(
          await adapter.findOne({ token: second.token }),
          null,
          'family+user delete must remove all matching tokens'
        );
        assert(
          (await adapter.findOne({ token: third.token })) !== null,
          'family+user delete must keep another user in the same family'
        );
        assert(
          (await adapter.findOne({ token: fourth.token })) !== null,
          'family+user delete must keep another family for the same user'
        );

        await adapter.deleteMany({ user: userOne });
        assertEqual(
          await adapter.findOne({ token: fourth.token }),
          null,
          'user delete must remove every token for that user'
        );
        assert(
          (await adapter.findOne({ token: third.token })) !== null,
          'user delete must keep another user’s tokens'
        );

        await adapter.deleteMany({ family: familyOne });
        assertEqual(
          await adapter.findOne({ token: third.token }),
          null,
          'family delete must remove every token in the family'
        );
      }
    ),

    createCheck(
      'refreshToken',
      'deleteMany rejects empty or all-undefined filters without deleting data',
      reset,
      async () => {
        const sentinel = await adapter.create(baseToken());

        await assertRejects(() => adapter.deleteMany({}), 'deleteMany({}) must reject');
        assert(
          (await adapter.findOne({ token: sentinel.token })) !== null,
          'deleteMany({}) must not delete tokens before rejecting'
        );

        await assertRejects(
          () => adapter.deleteMany({ family: undefined }),
          'deleteMany() with only undefined filter values must reject'
        );
        assert(
          (await adapter.findOne({ token: sentinel.token })) !== null,
          'deleteMany() with only undefined filter values must not delete tokens'
        );
      }
    )
  ];
};

/** Runs every refresh-token adapter conformance check, throwing the first failure. */
export const assertRefreshTokenAdapterConformance = async (
  adapter: RefreshTokenDatabaseAdapter,
  options: RefreshTokenAdapterConformanceOptions = {}
): Promise<void> => {
  await runChecks(createRefreshTokenAdapterConformanceChecks(adapter, options), options.reset);
};
