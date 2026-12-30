import {
  DuplicateKeyError,
  REQUIRED_ADAPTER_CAPABILITIES,
  type AdapterReadOptions,
  type RefreshToken,
  type RefreshTokenDatabaseAdapter
} from '@cred-kit/core';
import type { Model } from 'mongoose';
import { assertNonEmptyFilter, toSafeMongoFilter } from '../helpers/database.helper.js';

/**
 * The concrete document type depends on the schema supplied by the host
 * application, while `RefreshToken` is the storage-neutral contract owned by
 * core.
 */
type MongooseModel = Model<any>;

interface MongoErrorLike {
  code?: number;
  keyPattern?: Record<string, unknown>;
  keyValue?: Record<string, unknown>;
}

const SENSITIVE_TOKEN_FIELDS = ['token', 'successorToken'] as const;
const sensitiveSelect = SENSITIVE_TOKEN_FIELDS.map((field) => `+${field}`).join(' ');

const toPlainObject = (value: unknown): Record<string, unknown> => {
  if (value === null || typeof value !== 'object') {
    throw new TypeError('Expected a Mongoose document or a plain object');
  }

  const document = value as { toObject?: () => Record<string, unknown> };
  return typeof document.toObject === 'function'
    ? document.toObject()
    : (value as Record<string, unknown>);
};

const toRefreshToken = (value: unknown, includeSensitive = false): RefreshToken => {
  // `_id` and `__v` are storage internals; the core contract exposes plain
  // objects without them (the random `lookupId` identifies the record).
  const { _id: _documentId, __v: _version, user, ...rest } = toPlainObject(value);

  if (!includeSensitive) {
    for (const field of SENSITIVE_TOKEN_FIELDS) {
      delete rest[field];
    }
  }

  return {
    ...rest,
    // `user` is stored as an ObjectId; the core contract exposes it as a
    // string, matching `User.id` and `AuditLogInterface.user`.
    user: user === null || user === undefined ? (user as unknown as string) : String(user)
  } as RefreshToken;
};

const toRefreshTokenOrNull = (value: unknown, includeSensitive = false): RefreshToken | null =>
  value === null || value === undefined ? null : toRefreshToken(value, includeSensitive);

const applyTokenSelect = <T extends { select: (fields: string) => T }>(
  query: T,
  options: AdapterReadOptions | undefined
): T => (options?.includeSensitive === true ? query.select(sensitiveSelect) : query);

/**
 * Fields a caller may write through the storage adapter. Copying only these
 * keys keeps writes strict even if a host schema is later relaxed.
 */
const REFRESH_TOKEN_WRITABLE_FIELDS = [
  'lookupId',
  'user',
  'family',
  'token',
  'expiresAt',
  'consumed',
  'tokenVersion',
  'rotatedAt',
  'successorToken'
] as const;

const pickTokenWritableFields = (input: Record<string, unknown>): Record<string, unknown> => {
  const picked: Record<string, unknown> = {};
  for (const field of REFRESH_TOKEN_WRITABLE_FIELDS) {
    if (input[field] !== undefined) {
      picked[field] = input[field];
    }
  }
  return picked;
};

const buildTokenFilter = (filter: Partial<RefreshToken>): Record<string, unknown> =>
  toSafeMongoFilter(filter);

const buildTokenUpdate = (updates: Partial<RefreshToken>): Record<string, unknown> =>
  pickTokenWritableFields(updates as unknown as Record<string, unknown>);

const isDuplicateKeyError = (error: unknown): error is MongoErrorLike =>
  typeof error === 'object' && error !== null && (error as MongoErrorLike).code === 11000;

const duplicateKeyField = (error: MongoErrorLike): string | undefined => {
  const source = error.keyPattern ?? error.keyValue;

  if (!source) {
    return undefined;
  }

  return Object.keys(source)[0];
};

export const createRefreshTokenAdapter = (
  RefreshTokenModel: MongooseModel
): RefreshTokenDatabaseAdapter => {
  return {
    capabilities: REQUIRED_ADAPTER_CAPABILITIES,
    findOne: async (filter, options) => {
      const query = buildTokenFilter(filter);
      assertNonEmptyFilter(query, options, 'refreshToken.findOne');

      const document = await applyTokenSelect(RefreshTokenModel.findOne(query), options)
        .lean()
        .exec();

      return toRefreshTokenOrNull(document, options?.includeSensitive === true);
    },

    create: async (token) => {
      try {
        const document = new RefreshTokenModel(
          pickTokenWritableFields(token as unknown as Record<string, unknown>)
        );
        const saved = await document.save();
        return toRefreshToken(saved);
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          throw new DuplicateKeyError(duplicateKeyField(error));
        }

        throw error;
      }
    },

    delete: async (token) => {
      await RefreshTokenModel.deleteOne({ token }).exec();
    },

    update: async (id, updates) => {
      try {
        const document = await RefreshTokenModel.findByIdAndUpdate(
          id,
          { $set: buildTokenUpdate(updates) },
          { returnDocument: 'after', runValidators: true }
        )
          .lean()
          .exec();

        // The core interface declares a non-null result; a missing token
        // here is a concurrent-deletion race, which the existing fake
        // adapters also surface as `null`.
        return toRefreshTokenOrNull(document) as RefreshToken;
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          throw new DuplicateKeyError(duplicateKeyField(error));
        }

        throw error;
      }
    },

    findOneAndUpdate: async (condition, updation, options) => {
      // Atomic compare-and-set: only the caller that matches the
      // condition receives the document, which is what makes refresh
      // token rotation and reuse detection race-free.
      const query = buildTokenFilter(condition);
      assertNonEmptyFilter(query, options, 'refreshToken.findOneAndUpdate');

      try {
        const document = await applyTokenSelect(
          RefreshTokenModel.findOneAndUpdate(
            query,
            { $set: buildTokenUpdate(updation) },
            { returnDocument: 'after', runValidators: true }
          ),
          options
        )
          .lean()
          .exec();

        return toRefreshTokenOrNull(document, options?.includeSensitive === true);
      } catch (error) {
        if (isDuplicateKeyError(error)) {
          throw new DuplicateKeyError(duplicateKeyField(error));
        }

        throw error;
      }
    },

    deleteMany: async (filter, options) => {
      const query = buildTokenFilter(filter);
      assertNonEmptyFilter(query, options, 'refreshToken.deleteMany');

      await RefreshTokenModel.deleteMany(query).exec();
    }
  };
};
