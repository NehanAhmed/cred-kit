import mongoose, { type ConnectOptions, type Connection } from 'mongoose';
import type {
  UserDatabaseAdapter,
  RefreshTokenDatabaseAdapter,
  AuditDatabaseAdapter
} from '@cred-kit/core';
import { getUserModel } from './models/user.model.js';
import { getRefreshModel } from './models/refresh-token.model.js';
import { DEFAULT_AUDIT_RETENTION_MS, getAuditModel } from './models/audit-log.model.js';
import { createUserAdapter } from './adapters/user.adapter.js';
import { createRefreshTokenAdapter } from './adapters/refreshToken.adapter.js';
import { createAuditAdapter } from './adapters/auditLog.adapter.js';

interface MongooseStorageBaseOptions {
  /**
   * Connection options applied when `mongooseStorage` owns the connection
   * (the `uri` form). Ignored for an existing `connection`. Production applies
   * fail-fast defaults that these values can override.
   */
  mongooseOptions?: ConnectOptions;
  /** How long audit logs are retained before Mongo's TTL index expires them. */
  auditRetentionMs?: number;
}

export type MongooseStorageOptions =
  | ({ uri: string; connection?: never } & MongooseStorageBaseOptions)
  | ({ connection: Connection; uri?: never } & MongooseStorageBaseOptions);

export interface MongooseStorage {
  user: UserDatabaseAdapter;
  refreshToken: RefreshTokenDatabaseAdapter;
  auditLogs: AuditDatabaseAdapter;
  ready: () => Promise<void>;
  /** Verifies the underlying MongoDB connection is alive. */
  ping: () => Promise<void>;
  close: () => Promise<void>;
}

const PRODUCTION_CONNECTION_DEFAULTS: ConnectOptions = {
  serverSelectionTimeoutMS: 10_000,
  connectTimeoutMS: 10_000,
  socketTimeoutMS: 45_000,
  maxPoolSize: 10,
  bufferCommands: false
};

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

const assertNoInsecureTlsOptions = (options: ConnectOptions): void => {
  const insecure = options as ConnectOptions & { sslValidate?: boolean };
  if (
    options.tlsAllowInvalidCertificates === true ||
    options.tlsAllowInvalidHostnames === true ||
    options.tlsInsecure === true ||
    insecure.sslValidate === false
  ) {
    throw new Error(
      'mongooseStorage: insecure TLS options (tlsAllowInvalidCertificates, tlsAllowInvalidHostnames, tlsInsecure, sslValidate: false) are not allowed'
    );
  }
};

const assertTlsForRemoteUri = (uri: string, options: ConnectOptions): void => {
  let parsed: URL;
  try {
    parsed = new URL(uri);
  } catch {
    throw new Error('mongooseStorage: "uri" must be a valid MongoDB connection string');
  }

  if (parsed.protocol === 'mongodb+srv:') {
    return;
  }

  if (parsed.protocol !== 'mongodb:') {
    throw new Error('mongooseStorage: "uri" must start with mongodb:// or mongodb+srv://');
  }

  const host = parsed.hostname.toLowerCase();
  if (LOOPBACK_HOSTS.has(host)) {
    return;
  }

  const query = parsed.searchParams;
  const tlsInUri =
    query.get('tls') === 'true' || query.get('ssl') === 'true' || options.tls === true;
  if (!tlsInUri) {
    throw new Error(
      'mongooseStorage: remote MongoDB connections must enable TLS (mongodb+srv://, ?tls=true, or mongooseOptions.tls: true)'
    );
  }
};

export function mongooseStorage(options: MongooseStorageOptions): MongooseStorage {
  const retentionMs = options.auditRetentionMs ?? DEFAULT_AUDIT_RETENTION_MS;
  if (!Number.isFinite(retentionMs) || retentionMs <= 0) {
    throw new Error('mongooseStorage: "auditRetentionMs" must be a positive number');
  }
  if (options.mongooseOptions) {
    assertNoInsecureTlsOptions(options.mongooseOptions);
  }

  let connection: Connection;
  let owned = false;

  if (options.connection) {
    connection = options.connection;
  } else {
    if (!options.uri || typeof options.uri !== 'string') {
      throw new Error('mongooseStorage: "uri" or "connection" is required');
    }
    const isProduction = process.env.NODE_ENV === 'production';
    const connectOptions: ConnectOptions = {
      ...(isProduction ? PRODUCTION_CONNECTION_DEFAULTS : {}),
      ...options.mongooseOptions
    };
    if (isProduction) {
      assertTlsForRemoteUri(options.uri, connectOptions);
    }
    connection = mongoose.createConnection(options.uri, connectOptions);
    owned = true;
  }

  const UserModel = getUserModel(connection);
  const RefreshTokenModel = getRefreshModel(connection);
  const AuditLogModel = getAuditModel(connection, undefined, undefined, retentionMs);

  return {
    user: createUserAdapter(UserModel),
    refreshToken: createRefreshTokenAdapter(RefreshTokenModel),
    auditLogs: createAuditAdapter(AuditLogModel),
    ready: async () => {
      await connection.asPromise();
      // Unique/partial/TTL indexes are part of the adapter's correctness and
      // security contract (for example unique lookup ids and unverified-account
      // expiry). Do not report ready before they exist.
      await Promise.all([UserModel.init(), RefreshTokenModel.init(), AuditLogModel.init()]);
    },
    ping: async () => {
      if (connection.readyState !== 1 || !connection.db) {
        throw new Error('mongooseStorage: MongoDB connection is not ready');
      }
      await connection.db.admin().ping();
    },
    close: async () => {
      if (owned) await connection.close();
    }
  };
}
