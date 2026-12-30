import { describe, expect, it } from 'vitest';
import { DuplicateKeyError } from '../errors/duplicate-key-error.js';
import { createInMemoryDatabase, createNoopEmailAdapter } from './memory.js';
import { REQUIRED_ADAPTER_CAPABILITIES, type CreateUserInput } from '../types/deps.types.js';
import type { RefreshToken } from '../types/auth.types.js';

const userInput = (overrides: Partial<CreateUserInput> = {}): CreateUserInput => ({
  username: `user-${Math.random().toString(36).slice(2, 10)}`,
  email: `user-${Math.random().toString(36).slice(2, 10)}@example.com`,
  password: 'hashed-password',
  ...overrides
});

const tokenInput = (overrides: Partial<RefreshToken> = {}): RefreshToken => ({
  lookupId: `lookup-${Math.random().toString(36).slice(2, 10)}`,
  user: 'user-1',
  family: 'family-1',
  token: `token-${Math.random().toString(36).slice(2, 10)}`,
  expiresAt: new Date(Date.now() + 60_000),
  consumed: false,
  ...overrides
});

describe('createInMemoryDatabase', () => {
  it('declares the required adapter capabilities and clears all stores', async () => {
    const db = createInMemoryDatabase();

    expect(db.user.capabilities).toEqual(REQUIRED_ADAPTER_CAPABILITIES);
    expect(db.refreshToken.capabilities).toEqual(REQUIRED_ADAPTER_CAPABILITIES);

    await db.user.create(userInput());
    await db.refreshToken.create(tokenInput());
    await db.audit.create({ action: 'login', status: 'success', user: 'user-1' });

    db.clear();

    await expect(db.user.findOne({}, { allowEmptyFilter: true })).resolves.toBeNull();
    await expect(db.refreshToken.findOne({}, { allowEmptyFilter: true })).resolves.toBeNull();
    await expect(db.audit.count({}, { allowEmptyFilter: true })).resolves.toBe(0);
  });

  describe('user adapter', () => {
    it('omits sensitive fields by default and returns them with includeSensitive', async () => {
      const db = createInMemoryDatabase();
      const input = userInput({
        verificationToken: 'verification-token',
        verificationTokenLookup: 'verification-lookup',
        resetPasswordToken: 'reset-token',
        resetPasswordTokenLookup: 'reset-lookup'
      });

      const created = await db.user.create(input);
      const createdRecord = created as unknown as Record<string, unknown>;
      expect(createdRecord).not.toHaveProperty('password');
      expect(createdRecord).not.toHaveProperty('verificationToken');
      expect(createdRecord).not.toHaveProperty('verificationTokenLookup');
      expect(createdRecord).not.toHaveProperty('resetPasswordToken');
      expect(createdRecord).not.toHaveProperty('resetPasswordTokenLookup');

      const found = await db.user.findOne({ id: created.id });
      expect(found).not.toBeNull();
      expect(found as unknown as Record<string, unknown>).not.toHaveProperty('password');
      expect(found?.verificationToken).toBeUndefined();

      const sensitive = await db.user.findOne({ id: created.id }, { includeSensitive: true });
      expect(sensitive).toMatchObject({
        password: 'hashed-password',
        verificationToken: 'verification-token',
        verificationTokenLookup: 'verification-lookup',
        resetPasswordToken: 'reset-token',
        resetPasswordTokenLookup: 'reset-lookup'
      });
    });

    it('enforces unique username and email constraints with DuplicateKeyError', async () => {
      const db = createInMemoryDatabase();
      const first = await db.user.create(
        userInput({ username: 'alice', email: 'alice@example.com' })
      );

      await expect(
        db.user.create(userInput({ username: 'ALICE', email: 'other@example.com' }))
      ).rejects.toBeInstanceOf(DuplicateKeyError);
      await expect(
        db.user.create(userInput({ username: 'other', email: 'alice@example.com' }))
      ).rejects.toBeInstanceOf(DuplicateKeyError);

      const updated = await db.user.update(first.id, { bio: 'updated' });
      expect(updated?.bio).toBe('updated');
      await expect(
        db.user.findOneAndUpdate({ id: first.id }, { email: 'alice@example.com' })
      ).resolves.toMatchObject({ bio: 'updated' });
    });

    it('fails closed on empty filters unless allowEmptyFilter is set', async () => {
      const db = createInMemoryDatabase();
      const created = await db.user.create(userInput());

      await expect(db.user.findOne({})).rejects.toThrow(/non-empty filter/);
      await expect(db.user.findOneAndUpdate({}, { bio: 'empty' })).rejects.toThrow(
        /non-empty filter/
      );

      await expect(db.user.findOne({}, { allowEmptyFilter: true })).resolves.toMatchObject({
        id: created.id
      });
      await expect(
        db.user.findOneAndUpdate({}, { bio: 'allowed' }, { allowEmptyFilter: true })
      ).resolves.toMatchObject({ bio: 'allowed' });
    });

    it('rejects unsafe filter fields and unsupported operators', async () => {
      const db = createInMemoryDatabase();
      await db.user.create(userInput());

      await expect(db.user.findOne({ $where: 'true' } as never)).rejects.toThrow(/unsafe/);
      await expect(db.user.findOne({ 'email.address': 'x' } as never)).rejects.toThrow(/unsafe/);
      await expect(db.user.findOne({ email: { $regex: '.*' } } as never)).rejects.toThrow(
        /operator objects are not allowed/
      );
      await expect(
        db.user.findOneAndUpdate({ email: { $regex: '.*' } } as never, { bio: 'x' })
      ).rejects.toThrow(/unsupported filter operator/);
    });

    it('supports comparison operators and increments login attempts', async () => {
      const db = createInMemoryDatabase();
      const created = await db.user.create(
        userInput({ username: 'operator-user', email: 'operator@example.com' })
      );

      const updated = await db.user.findOneAndUpdate(
        { id: created.id, tokenVersion: { $lt: 1 } },
        { tokenVersion: 0 }
      );
      expect(updated?.tokenVersion).toBe(0);
      await expect(
        db.user.findOneAndUpdate(
          { id: created.id, tokenVersion: { $gt: 1 } },
          { bio: 'should-not-match' }
        )
      ).resolves.toBeNull();

      await expect(db.user.incrementLoginAttempts(created.id)).resolves.toBe(1);
      await expect(db.user.incrementLoginAttempts(created.id)).resolves.toBe(2);
      await expect(db.user.incrementLoginAttempts('missing')).resolves.toBe(0);
    });

    it('finds the first user matching either of two conditions', async () => {
      const db = createInMemoryDatabase();
      const alice = await db.user.create(
        userInput({ username: 'alice-two', email: 'alice-two@example.com' })
      );

      const found = await db.user.findOneByTwoConditions(
        { email: 'missing@example.com' },
        { username: alice.username }
      );
      expect(found?.id).toBe(alice.id);

      await expect(db.user.findOneByTwoConditions({}, {})).resolves.toBeNull();
    });
  });

  describe('refresh-token adapter', () => {
    it('omits token hashes by default and returns them with includeSensitive', async () => {
      const db = createInMemoryDatabase();
      const input = tokenInput({
        token: 'secret-token',
        successorToken: 'successor-secret'
      });
      const created = await db.refreshToken.create(input);

      expect(created as unknown as Record<string, unknown>).not.toHaveProperty('token');
      expect(created).not.toHaveProperty('successorToken');

      const found = await db.refreshToken.findOne({ lookupId: input.lookupId });
      expect(found).not.toBeNull();
      expect(found).not.toHaveProperty('token');
      expect(found?.lookupId).toBe(input.lookupId);

      const sensitive = await db.refreshToken.findOne(
        { lookupId: input.lookupId },
        { includeSensitive: true }
      );
      expect(sensitive).toMatchObject({
        token: 'secret-token',
        successorToken: 'successor-secret'
      });
    });

    it('fails closed on empty filters and validates constraints', async () => {
      const db = createInMemoryDatabase();
      const input = tokenInput();
      const created = await db.refreshToken.create(input);

      await expect(db.refreshToken.findOne({})).rejects.toThrow(/non-empty filter/);
      await expect(db.refreshToken.findOneAndUpdate({}, { consumed: true })).rejects.toThrow(
        /non-empty filter/
      );
      await expect(db.refreshToken.deleteMany({})).rejects.toThrow(/non-empty filter/);

      await expect(
        db.refreshToken.create(tokenInput({ token: input.token }))
      ).rejects.toBeInstanceOf(DuplicateKeyError);
      await expect(
        db.refreshToken.create(tokenInput({ lookupId: input.lookupId }))
      ).rejects.toBeInstanceOf(DuplicateKeyError);

      const claimed = await db.refreshToken.findOneAndUpdate(
        { lookupId: input.lookupId, consumed: false },
        { consumed: true },
        { includeSensitive: true }
      );
      expect(claimed).toMatchObject({
        lookupId: input.lookupId,
        token: input.token,
        consumed: true
      });
      await expect(
        db.refreshToken.findOneAndUpdate(
          { lookupId: input.lookupId, consumed: false },
          { consumed: true }
        )
      ).resolves.toBeNull();
      expect(created.consumed).toBe(false);
    });

    it('deletes tokens only with explicit filters or allowEmptyFilter', async () => {
      const db = createInMemoryDatabase();
      const first = tokenInput({ user: 'user-1', lookupId: 'lookup-1', token: 'token-1' });
      const second = tokenInput({ user: 'user-2', lookupId: 'lookup-2', token: 'token-2' });
      await db.refreshToken.create(first);
      await db.refreshToken.create(second);

      await db.refreshToken.deleteMany({ user: 'user-1' });
      await expect(db.refreshToken.findOne({ lookupId: 'lookup-1' })).resolves.toBeNull();
      await expect(db.refreshToken.findOne({ lookupId: 'lookup-2' })).resolves.not.toBeNull();

      await db.refreshToken.deleteMany({}, { allowEmptyFilter: true });
      await expect(db.refreshToken.findOne({}, { allowEmptyFilter: true })).resolves.toBeNull();
    });
  });

  describe('audit adapter', () => {
    it('creates, lists newest first with pagination, counts, and deletes logs', async () => {
      const db = createInMemoryDatabase();
      const first = await db.audit.create({
        action: 'login',
        status: 'success',
        user: 'user-1',
        ip: '127.0.0.1',
        metadata: { browser: 'test' }
      });
      await new Promise((resolve) => setTimeout(resolve, 2));
      const second = await db.audit.create({
        action: 'logout',
        status: 'success',
        user: 'user-2'
      });

      expect(first).not.toHaveProperty('createdAt');
      expect(second).toMatchObject({
        action: 'logout',
        status: 'success',
        user: 'user-2'
      });

      const all = await db.audit.find({}, { skip: 0, limit: 10, allowEmptyFilter: true });
      expect(all.map((log) => log.action)).toEqual(['logout', 'login']);

      const page = await db.audit.find({}, { skip: 1, limit: 1, allowEmptyFilter: true });
      expect(page.map((log) => log.action)).toEqual(['login']);

      const forUser = await db.audit.find({ user: 'user-1' }, { skip: 0, limit: 10 });
      expect(forUser).toHaveLength(1);
      expect(forUser[0].metadata).toEqual({ browser: 'test' });

      await expect(db.audit.count({ user: 'user-1' })).resolves.toBe(1);
      await expect(db.audit.count({}, { allowEmptyFilter: true })).resolves.toBe(2);

      await expect(db.audit.find({}, { skip: 0, limit: 10 })).rejects.toThrow(/non-empty filter/);
      await expect(db.audit.count({})).rejects.toThrow(/non-empty filter/);
      await expect(db.audit.deleteMany({})).rejects.toThrow(/non-empty filter/);

      await db.audit.deleteMany({ user: 'user-1' });
      await expect(db.audit.count({ user: 'user-1' })).resolves.toBe(0);
      await expect(db.audit.count({}, { allowEmptyFilter: true })).resolves.toBe(1);

      await db.audit.deleteMany({}, { allowEmptyFilter: true });
      await expect(db.audit.count({}, { allowEmptyFilter: true })).resolves.toBe(0);
    });

    it('rejects anything other than a user filter', async () => {
      const db = createInMemoryDatabase();

      await expect(
        db.audit.find({ action: 'login' } as never, { skip: 0, limit: 10 })
      ).rejects.toThrow(/unsupported audit filter field/);
      await expect(db.audit.count({ user: { $ne: null } } as never)).rejects.toThrow(
        /operator objects are not allowed/
      );
      await expect(db.audit.count({ user: 42 } as never)).rejects.toThrow(
        /must be a string or null/
      );
    });
  });
});

describe('createNoopEmailAdapter', () => {
  it('implements every email method as a resolved no-op', async () => {
    const email = createNoopEmailAdapter();

    await expect(email.sendEmailVerification('user@example.com', 'token')).resolves.toBeUndefined();
    await expect(
      email.sendPasswordReset('user@example.com', 'https://example.com/reset#token=abc')
    ).resolves.toBeUndefined();
    await expect(
      email.sendOAuthAccountLinked?.('user@example.com', 'google')
    ).resolves.toBeUndefined();
    await expect(email.sendPasswordChanged?.('user@example.com')).resolves.toBeUndefined();
    await expect(email.sendPasswordResetCompleted?.('user@example.com')).resolves.toBeUndefined();
    await expect(email.sendAccountDeleted?.('user@example.com')).resolves.toBeUndefined();
    await expect(
      email.sendNewLogin?.('user@example.com', { ip: '127.0.0.1' })
    ).resolves.toBeUndefined();
    await expect(email.sendAccountExists?.('user@example.com')).resolves.toBeUndefined();
    await expect(
      email.sendAccountLocked?.('user@example.com', { lockoutUntil: new Date() })
    ).resolves.toBeUndefined();
    await expect(email.sendSessionRevoked?.('user@example.com')).resolves.toBeUndefined();
  });
});
