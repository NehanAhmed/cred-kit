import type { CreateUserInput } from '@cred-kit/core';
import mongoose from 'mongoose';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startTestDatabase, type TestDatabase } from './__tests__/helpers/mongo.js';
import { mongooseStorage, type MongooseStorageOptions } from './index.js';

const userInput = (overrides: Partial<CreateUserInput> = {}): CreateUserInput => ({
  username: 'alice',
  email: 'alice@example.com',
  password: 'hashed-password',
  ...overrides
});

const refreshTokenInput = (userId: string, overrides: Record<string, unknown> = {}) => ({
  lookupId: 'lookup-1',
  token: 'hashed-refresh-token',
  user: userId,
  family: 'family-1',
  expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
  consumed: false,
  ...overrides
});

describe('mongooseStorage', () => {
  let database: TestDatabase;

  beforeAll(async () => {
    database = await startTestDatabase();
  }, 120_000);

  afterEach(async () => {
    vi.restoreAllMocks();
    await database.clear();
  });

  afterAll(async () => {
    await database.close();
  });

  const rawDatabase = () => {
    const raw = database.connection.db;
    if (!raw) {
      throw new Error('Test database connection is not ready');
    }
    return raw;
  };

  describe('options', () => {
    it('requires either a uri or an existing connection', () => {
      expect(() => mongooseStorage({} as MongooseStorageOptions)).toThrow(
        'mongooseStorage: "uri" or "connection" is required'
      );
      expect(() => mongooseStorage({ uri: '' })).toThrow(
        'mongooseStorage: "uri" or "connection" is required'
      );
      expect(() => mongooseStorage({ uri: 123 as unknown as string })).toThrow(
        'mongooseStorage: "uri" or "connection" is required'
      );
    });

    it('rejects an invalid audit retention window', () => {
      expect(() =>
        mongooseStorage({ connection: database.connection, auditRetentionMs: 0 })
      ).toThrow('"auditRetentionMs" must be a positive number');
      expect(() =>
        mongooseStorage({ connection: database.connection, auditRetentionMs: Number.NaN })
      ).toThrow('"auditRetentionMs" must be a positive number');
    });

    it('rejects insecure TLS options for any connection mode', () => {
      for (const mongooseOptions of [
        { tlsAllowInvalidCertificates: true },
        { tlsAllowInvalidHostnames: true },
        { tlsInsecure: true },
        { sslValidate: false }
      ]) {
        expect(() => mongooseStorage({ connection: database.connection, mongooseOptions })).toThrow(
          /insecure TLS options/
        );
      }
    });

    it('rejects remote non-TLS URIs in production', () => {
      const previous = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      const createSpy = vi.spyOn(mongoose, 'createConnection');
      try {
        expect(() => mongooseStorage({ uri: 'mongodb://db.example.com:27017/app' })).toThrow(
          /must enable TLS/
        );
        expect(() => mongooseStorage({ uri: 'http://db.example.com/app' })).toThrow(
          /mongodb:\/\/ or mongodb\+srv:\/\//
        );
        expect(createSpy).not.toHaveBeenCalled();
      } finally {
        process.env.NODE_ENV = previous ?? '';
        if (previous === undefined) delete process.env.NODE_ENV;
        createSpy.mockRestore();
      }
    });

    it('applies fail-fast production defaults that mongooseOptions can override', () => {
      const previous = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      const createSpy = vi
        .spyOn(mongoose, 'createConnection')
        .mockReturnValue(database.connection as never);
      try {
        mongooseStorage({
          uri: 'mongodb+srv://db.example.com/app',
          mongooseOptions: { maxPoolSize: 25, tls: true }
        });
        expect(createSpy).toHaveBeenCalledWith(
          'mongodb+srv://db.example.com/app',
          expect.objectContaining({
            serverSelectionTimeoutMS: 10_000,
            connectTimeoutMS: 10_000,
            socketTimeoutMS: 45_000,
            bufferCommands: false,
            maxPoolSize: 25,
            tls: true
          })
        );
      } finally {
        process.env.NODE_ENV = previous ?? '';
        if (previous === undefined) delete process.env.NODE_ENV;
        createSpy.mockRestore();
      }
    });

    it('rejects a TLS URI without a scheme or loopback in production', () => {
      const previous = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';
      const createSpy = vi
        .spyOn(mongoose, 'createConnection')
        .mockReturnValue(database.connection as never);
      try {
        expect(() => mongooseStorage({ uri: 'not a uri' })).toThrow(/valid MongoDB/);
        expect(mongooseStorage({ uri: 'mongodb://127.0.0.1:27017/app' }).ready).toBeTypeOf(
          'function'
        );
        expect(createSpy).toHaveBeenCalledTimes(1);
      } finally {
        process.env.NODE_ENV = previous ?? '';
        if (previous === undefined) delete process.env.NODE_ENV;
        createSpy.mockRestore();
      }
    });

    it('returns the complete storage surface', () => {
      const storage = mongooseStorage({ connection: database.connection });

      expect(storage.user.findOne).toBeTypeOf('function');
      expect(storage.user.create).toBeTypeOf('function');
      expect(storage.user.delete).toBeTypeOf('function');
      expect(storage.user.update).toBeTypeOf('function');
      expect(storage.user.findOneByTwoConditions).toBeTypeOf('function');
      expect(storage.user.incrementLoginAttempts).toBeTypeOf('function');
      expect(storage.user.findOneAndUpdate).toBeTypeOf('function');

      expect(storage.refreshToken.findOne).toBeTypeOf('function');
      expect(storage.refreshToken.create).toBeTypeOf('function');
      expect(storage.refreshToken.delete).toBeTypeOf('function');
      expect(storage.refreshToken.update).toBeTypeOf('function');
      expect(storage.refreshToken.findOneAndUpdate).toBeTypeOf('function');
      expect(storage.refreshToken.deleteMany).toBeTypeOf('function');

      expect(storage.auditLogs.create).toBeTypeOf('function');
      expect(storage.auditLogs.find).toBeTypeOf('function');
      expect(storage.auditLogs.count).toBeTypeOf('function');
      expect(storage.auditLogs.deleteMany).toBeTypeOf('function');

      expect(storage.ready).toBeTypeOf('function');
      expect(storage.close).toBeTypeOf('function');
    });
  });

  describe('with a supplied connection', () => {
    it('waits for the existing connection without replacing it', async () => {
      const storage = mongooseStorage({ connection: database.connection });

      await expect(storage.ready()).resolves.toBeUndefined();
      expect(database.connection.readyState).toBe(1);
    });

    it('waits for every model index initializer before becoming ready', async () => {
      const storage = mongooseStorage({ connection: database.connection });
      let release = (): void => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const spies = ['CredUser', 'CredRefreshToken', 'CredAuditLog'].map((name) => {
        const model = database.connection.models[name];
        if (!model) throw new Error(`Expected model ${name} to be registered`);
        return vi.spyOn(model, 'init').mockImplementation(async () => {
          await gate;
          return model;
        });
      });

      let settled = false;
      const ready = storage.ready().then(() => {
        settled = true;
      });

      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(settled).toBe(false);
      expect(spies.every((spy) => spy.mock.calls.length === 1)).toBe(true);

      release();
      await ready;

      expect(settled).toBe(true);
      for (const spy of spies) {
        expect(spy).toHaveBeenCalledTimes(1);
      }
    });

    it('does not close a connection it does not own', async () => {
      const storage = mongooseStorage({ connection: database.connection });
      const closeSpy = vi.spyOn(database.connection, 'close');

      await storage.close();

      expect(closeSpy).not.toHaveBeenCalled();
      expect(database.connection.readyState).toBe(1);
      await expect(storage.user.findOne({ email: 'nobody@example.com' })).resolves.toBeNull();
    });

    it('binds every adapter to its own collection', async () => {
      const storage = mongooseStorage({ connection: database.connection });
      const raw = rawDatabase();

      const user = await storage.user.create(userInput());
      expect(await raw.collection('User').countDocuments()).toBe(1);
      expect(await raw.collection('RefreshToken').countDocuments()).toBe(0);
      expect(await raw.collection('AuditLog').countDocuments()).toBe(0);

      await storage.refreshToken.create(refreshTokenInput(user.id));
      expect(await raw.collection('User').countDocuments()).toBe(1);
      expect(await raw.collection('RefreshToken').countDocuments()).toBe(1);
      expect(await raw.collection('AuditLog').countDocuments()).toBe(0);

      await storage.auditLogs.create({
        user: user.id,
        action: 'login',
        status: 'success'
      });
      expect(await raw.collection('User').countDocuments()).toBe(1);
      expect(await raw.collection('RefreshToken').countDocuments()).toBe(1);
      expect(await raw.collection('AuditLog').countDocuments()).toBe(1);
    });

    it('round-trips user, refresh-token and audit data through the adapters', async () => {
      const storage = mongooseStorage({ connection: database.connection });

      const user = await storage.user.create(
        userInput({ verificationTokenLookup: 'verification-lookup' })
      );
      await expect(
        storage.user.findOne({ verificationTokenLookup: 'verification-lookup' })
      ).resolves.toMatchObject({ id: user.id });

      await storage.refreshToken.create(refreshTokenInput(user.id));
      await expect(storage.refreshToken.findOne({ lookupId: 'lookup-1' })).resolves.toMatchObject({
        user: user.id,
        consumed: false
      });

      const claimed = await storage.refreshToken.findOneAndUpdate(
        { lookupId: 'lookup-1', consumed: false },
        { consumed: true }
      );
      expect(claimed).toMatchObject({ consumed: true });

      await storage.auditLogs.create({
        user: user.id,
        action: 'token_refresh',
        status: 'success'
      });
      await expect(storage.auditLogs.count({ user: user.id })).resolves.toBe(1);
    });
  });

  describe('with a uri', () => {
    it('creates, waits for and closes its own connection', async () => {
      const ownedConnection = mongoose.createConnection(database.uri);
      const closeSpy = vi.spyOn(ownedConnection, 'close');
      const createSpy = vi
        .spyOn(mongoose, 'createConnection')
        .mockReturnValue(ownedConnection as never);

      const storage = mongooseStorage({ uri: database.uri });

      await expect(storage.ready()).resolves.toBeUndefined();
      expect(ownedConnection.readyState).toBe(1);

      await storage.close();

      expect(closeSpy).toHaveBeenCalledTimes(1);
      expect(ownedConnection.readyState).toBe(0);

      createSpy.mockRestore();
    });

    it('persists data across storage instances', async () => {
      const first = mongooseStorage({ uri: database.uri });
      await first.ready();
      const created = await first.user.create(userInput());
      await first.close();

      const second = mongooseStorage({ uri: database.uri });
      await second.ready();
      await expect(second.user.findOne({ email: 'alice@example.com' })).resolves.toMatchObject({
        id: created.id
      });
      await second.close();
    });
  });
});
