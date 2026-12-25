import { assertAdapterConformance } from '@cred-kit/adapter-conformance';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { startTestDatabase, type TestDatabase } from '../__tests__/helpers/mongo.js';
import { mongooseStorage, type MongooseStorage } from '../index.js';

/**
 * The shipped Mongo adapters are the reference implementation of the storage
 * contract. Running the published conformance suite against them proves the
 * suite and the adapters agree on atomicity and error translation.
 */
describe('storage adapter conformance', () => {
  let database: TestDatabase;
  let storage: MongooseStorage;

  beforeAll(async () => {
    database = await startTestDatabase();
    storage = mongooseStorage({ connection: database.connection });
    await storage.ready();
  }, 120_000);

  afterEach(async () => {
    await database.clear();
  });

  afterAll(async () => {
    await storage.close();
    await database.close();
  });

  it('passes the user and refresh-token conformance suites', async () => {
    await expect(
      assertAdapterConformance(
        { user: storage.user, refreshToken: storage.refreshToken },
        {
          user: { reset: () => database.clear() },
          refreshToken: { reset: () => database.clear() }
        }
      )
    ).resolves.toBeUndefined();
  });
});
