import { randomUUID } from 'node:crypto';
import { DuplicateKeyError } from '../errors/duplicate-key-error.js';
import type { AuditLogInterface } from '../types/audit.types.js';
import type { RefreshToken, User } from '../types/auth.types.js';
import {
  REQUIRED_ADAPTER_CAPABILITIES,
  type AdapterReadOptions,
  type AuditDatabaseAdapter,
  type AuditLogFilter,
  type CreateUserInput,
  type EmailAdapter,
  type RefreshTokenDatabaseAdapter,
  type UserDatabaseAdapter,
  type UserQuery
} from '../types/deps.types.js';

const ALLOWED_FILTER_OPERATORS = new Set(['$gt', '$gte', '$lt', '$lte', '$ne']);

const SENSITIVE_USER_FIELDS = [
  'password',
  'verificationToken',
  'verificationTokenLookup',
  'resetPasswordToken',
  'resetPasswordTokenLookup'
] as const;

const SENSITIVE_TOKEN_FIELDS = ['token', 'successorToken'] as const;

const USER_WRITABLE_FIELDS = [
  'username',
  'email',
  'password',
  'bio',
  'phoneNumber',
  'gender',
  'isVerified',
  'tokenVersion',
  'verificationSentAt',
  'verificationSendCount',
  'verificationSendWindowAt',
  'unverifiedExpiresAt',
  'verificationToken',
  'verificationTokenExpires',
  'verificationTokenLookup',
  'resetPasswordToken',
  'resetPasswordExpires',
  'resetPasswordTokenLookup',
  'resetPasswordSentAt',
  'resetPasswordSendCount',
  'resetPasswordSendWindowAt',
  'googleId',
  'githubId',
  'provider',
  'avatar',
  'loginAttempts',
  'lockoutUntil',
  'lastLogin',
  'lastIp'
] as const;

const TOKEN_WRITABLE_FIELDS = [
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

const AUDIT_WRITABLE_FIELDS = [
  'user',
  'action',
  'status',
  'ip',
  'userAgent',
  'provider',
  'requestId',
  'metadata'
] as const;

type StoredUser = User;
type StoredRefreshToken = RefreshToken & { id: string };
type StoredAuditLog = AuditLogInterface & { createdAt: Date };

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const assertSafeKey = (key: string): void => {
  if (key.length === 0 || key.startsWith('$') || key.includes('.') || key.includes('\0')) {
    throw new Error(`in-memory adapter: unsafe filter field "${key}"`);
  }
};

const isScalar = (value: unknown): boolean =>
  value === null ||
  value instanceof Date ||
  typeof value === 'string' ||
  typeof value === 'number' ||
  typeof value === 'boolean';

const validateFilterValue = (field: string, value: unknown, allowOperators: boolean): unknown => {
  if (isScalar(value)) return value;

  if (!isRecord(value)) {
    throw new Error(`in-memory adapter: unsupported filter value for "${field}"`);
  }

  if (!allowOperators) {
    throw new Error(`in-memory adapter: operator objects are not allowed for "${field}"`);
  }

  const operators: Record<string, unknown> = {};
  for (const [operator, operand] of Object.entries(value)) {
    if (!ALLOWED_FILTER_OPERATORS.has(operator)) {
      throw new Error(`in-memory adapter: unsupported filter operator "${operator}"`);
    }
    if (!isScalar(operand)) {
      throw new Error(`in-memory adapter: invalid operand for "${operator}" on "${field}"`);
    }
    operators[operator] = operand;
  }

  if (Object.keys(operators).length === 0) {
    throw new Error(`in-memory adapter: empty operator object for "${field}"`);
  }

  return operators;
};

const normalizeFilter = (
  filter: unknown,
  options: { allowOperators?: boolean; allowEmpty?: boolean; operation?: string } = {}
): Record<string, unknown> => {
  if (!isRecord(filter)) {
    throw new Error('in-memory adapter: filter must be an object');
  }

  const clean: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(filter)) {
    assertSafeKey(field);
    if (value === undefined) continue;
    clean[field] = validateFilterValue(field, value, options.allowOperators === true);
  }

  if (Object.keys(clean).length === 0 && options.allowEmpty !== true) {
    throw new Error(
      `in-memory adapter: ${options.operation ?? 'query'} requires a non-empty filter`
    );
  }

  return clean;
};

const compareOperand = (current: unknown, operator: string, operand: unknown): boolean => {
  switch (operator) {
    case '$ne':
      return current !== operand;
    case '$gt':
    case '$gte':
    case '$lt':
    case '$lte': {
      if (
        (current instanceof Date && operand instanceof Date) ||
        (typeof current === 'number' && typeof operand === 'number') ||
        (typeof current === 'string' && typeof operand === 'string')
      ) {
        if (operator === '$gt') return current > operand;
        if (operator === '$gte') return current >= operand;
        if (operator === '$lt') return current < operand;
        return current <= operand;
      }
      return false;
    }
    default:
      return false;
  }
};

const matchesFilter = (record: unknown, filter: Record<string, unknown>): boolean => {
  const rec = record as Record<string, unknown>;
  return Object.entries(filter).every(([field, value]) => {
    const current = rec[field];
    if (value !== null && typeof value === 'object' && !(value instanceof Date)) {
      return Object.entries(value as Record<string, unknown>).every(([operator, operand]) =>
        compareOperand(current, operator, operand)
      );
    }
    return current === value;
  });
};

const pick = (input: unknown, fields: readonly string[]): Record<string, unknown> => {
  const picked: Record<string, unknown> = {};
  if (!isRecord(input)) return picked;
  for (const field of fields) {
    if (input[field] !== undefined) {
      picked[field] = input[field];
    }
  }
  return picked;
};

const cloneRecord = <T extends Record<string, unknown>>(value: T): T =>
  Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      item instanceof Date ? new Date(item.getTime()) : item
    ])
  ) as T;

const withoutFields = <T extends Record<string, unknown>>(
  value: T,
  fields: readonly string[]
): T => {
  for (const field of fields) {
    delete value[field];
  }
  return value;
};

const createUserRecord = (input: CreateUserInput, id: string): StoredUser => {
  const now = new Date();
  const writable = pick(input, USER_WRITABLE_FIELDS);

  return {
    ...writable,
    id,
    username: input.username,
    email: input.email,
    password: input.password ?? null,
    isVerified: input.isVerified ?? false,
    verificationToken: input.verificationToken ?? null,
    verificationTokenExpires: input.verificationTokenExpires ?? null,
    verificationTokenLookup: input.verificationTokenLookup ?? null,
    verificationSentAt: input.verificationSentAt ?? null,
    verificationSendCount: input.verificationSendCount ?? 0,
    verificationSendWindowAt: input.verificationSendWindowAt ?? null,
    unverifiedExpiresAt: input.unverifiedExpiresAt ?? null,
    tokenVersion: input.tokenVersion ?? 0,
    resetPasswordToken: input.resetPasswordToken ?? null,
    resetPasswordExpires: input.resetPasswordExpires ?? null,
    resetPasswordTokenLookup: input.resetPasswordTokenLookup ?? null,
    resetPasswordSentAt: input.resetPasswordSentAt ?? null,
    resetPasswordSendCount: input.resetPasswordSendCount ?? 0,
    resetPasswordSendWindowAt: input.resetPasswordSendWindowAt ?? null,
    provider: input.provider ?? 'local',
    avatar: input.avatar ?? null,
    loginAttempts: input.loginAttempts ?? 0,
    lockoutUntil: input.lockoutUntil ?? null,
    lastLogin: null,
    lastIp: null,
    createdAt: now,
    updatedAt: now
  } as StoredUser;
};

export interface InMemoryDatabaseAdapters {
  user: UserDatabaseAdapter;
  refreshToken: RefreshTokenDatabaseAdapter;
  audit: AuditDatabaseAdapter;
  /** Removes all stored users, refresh tokens, and audit logs. */
  clear(): void;
}

/**
 * Creates a development/test storage bundle that satisfies the full adapter
 * contract without an external database. Data lives in process memory and is
 * intentionally not durable or suitable for production concurrency.
 */
export const createInMemoryDatabase = (): InMemoryDatabaseAdapters => {
  const users = new Map<string, StoredUser>();
  const tokens = new Map<string, StoredRefreshToken>();
  const auditLogs: StoredAuditLog[] = [];

  const presentUser = (record: StoredUser, includeSensitive: boolean): User => {
    const copy = cloneRecord(record as unknown as Record<string, unknown>) as unknown as User;
    return includeSensitive
      ? copy
      : (withoutFields(
          copy as unknown as Record<string, unknown>,
          SENSITIVE_USER_FIELDS
        ) as unknown as User);
  };

  const presentToken = (
    record: StoredRefreshToken,
    includeSensitive: boolean
  ): StoredRefreshToken => {
    const copy = cloneRecord(
      record as unknown as Record<string, unknown>
    ) as unknown as StoredRefreshToken;
    return includeSensitive
      ? copy
      : (withoutFields(
          copy as unknown as Record<string, unknown>,
          SENSITIVE_TOKEN_FIELDS
        ) as unknown as StoredRefreshToken);
  };

  const assertUniqueUser = (input: Partial<User>, excludeId?: string): void => {
    if (typeof input.username === 'string') {
      const normalized = input.username.toLowerCase();
      for (const user of users.values()) {
        if (user.id !== excludeId && user.username.toLowerCase() === normalized) {
          throw new DuplicateKeyError('username');
        }
      }
    }
    if (typeof input.email === 'string') {
      for (const user of users.values()) {
        if (user.id !== excludeId && user.email === input.email) {
          throw new DuplicateKeyError('email');
        }
      }
    }
  };

  const applyUserUpdates = (target: StoredUser, updates: Partial<User>): void => {
    const writable = pick(updates, USER_WRITABLE_FIELDS);
    if (typeof writable.password === 'string' && writable.password.length === 0) {
      delete writable.password;
    }
    Object.assign(target, writable, { updatedAt: new Date() });
  };

  const user: UserDatabaseAdapter = {
    capabilities: REQUIRED_ADAPTER_CAPABILITIES,

    findOne: async (filter, options) => {
      const query = normalizeFilter(filter, {
        allowEmpty: options?.allowEmptyFilter === true,
        operation: 'user.findOne'
      });
      for (const candidate of users.values()) {
        if (matchesFilter(candidate, query)) {
          return presentUser(candidate, options?.includeSensitive === true);
        }
      }
      return null;
    },

    create: async (input) => {
      assertUniqueUser(input);
      const id = randomUUID();
      const stored = createUserRecord(input, id);
      users.set(id, stored);
      return presentUser(stored, false);
    },

    delete: async (id) => {
      users.delete(id);
    },

    update: async (id, updates) => {
      const existing = users.get(id);
      if (!existing) return null as unknown as User;
      assertUniqueUser(updates, id);
      applyUserUpdates(existing, updates);
      return presentUser(existing, false);
    },

    findOneByTwoConditions: async (filter1, filter2) => {
      const first = normalizeFilter(filter1, { allowEmpty: true });
      const second = normalizeFilter(filter2, { allowEmpty: true });
      const conditions = [first, second].filter((filter) => Object.keys(filter).length > 0);
      if (conditions.length === 0) return null;

      for (const candidate of users.values()) {
        if (conditions.some((condition) => matchesFilter(candidate, condition))) {
          return presentUser(candidate, false);
        }
      }
      return null;
    },

    incrementLoginAttempts: async (id) => {
      const existing = users.get(id);
      if (!existing) return 0;
      existing.loginAttempts = (existing.loginAttempts ?? 0) + 1;
      existing.updatedAt = new Date();
      return existing.loginAttempts;
    },

    findOneAndUpdate: async (condition: UserQuery, updates, options) => {
      const query = normalizeFilter(condition, {
        allowOperators: true,
        allowEmpty: options?.allowEmptyFilter === true,
        operation: 'user.findOneAndUpdate'
      });
      for (const candidate of users.values()) {
        if (!matchesFilter(candidate, query)) continue;
        assertUniqueUser(updates, candidate.id);
        applyUserUpdates(candidate, updates);
        return presentUser(candidate, options?.includeSensitive === true);
      }
      return null;
    }
  };

  const assertUniqueToken = (input: RefreshToken, excludeId?: string): void => {
    for (const [id, token] of tokens) {
      if (id === excludeId) continue;
      if (token.token === input.token) {
        throw new DuplicateKeyError('token');
      }
      if (input.lookupId !== undefined && token.lookupId === input.lookupId) {
        throw new DuplicateKeyError('lookupId');
      }
    }
  };

  const applyTokenUpdates = (target: StoredRefreshToken, updates: Partial<RefreshToken>): void => {
    const writable = pick(updates, TOKEN_WRITABLE_FIELDS);
    Object.assign(target, writable);
  };

  const refreshToken: RefreshTokenDatabaseAdapter = {
    capabilities: REQUIRED_ADAPTER_CAPABILITIES,

    findOne: async (filter, options) => {
      const query = normalizeFilter(filter, {
        allowEmpty: options?.allowEmptyFilter === true,
        operation: 'refreshToken.findOne'
      });
      for (const candidate of tokens.values()) {
        if (matchesFilter(candidate, query)) {
          return presentToken(candidate, options?.includeSensitive === true);
        }
      }
      return null;
    },

    create: async (input) => {
      assertUniqueToken(input);
      const stored: StoredRefreshToken = {
        ...(pick(input, TOKEN_WRITABLE_FIELDS) as unknown as RefreshToken),
        user: input.user,
        family: input.family,
        token: input.token,
        expiresAt: input.expiresAt,
        consumed: input.consumed ?? false,
        id: randomUUID()
      };
      tokens.set(stored.id, stored);
      return presentToken(stored, false);
    },

    delete: async (tokenValue) => {
      for (const [id, token] of tokens) {
        if (token.token === tokenValue) {
          tokens.delete(id);
        }
      }
    },

    update: async (id, updates) => {
      const existing = tokens.get(id);
      if (!existing) return null as unknown as StoredRefreshToken;
      assertUniqueToken({ ...existing, ...updates } as RefreshToken, id);
      applyTokenUpdates(existing, updates);
      return presentToken(existing, false);
    },

    findOneAndUpdate: async (condition, updation, options) => {
      const query = normalizeFilter(condition, {
        allowEmpty: options?.allowEmptyFilter === true,
        operation: 'refreshToken.findOneAndUpdate'
      });
      for (const [id, candidate] of tokens) {
        if (!matchesFilter(candidate, query)) continue;
        const next = { ...candidate, ...updation } as RefreshToken;
        assertUniqueToken(next, id);
        applyTokenUpdates(candidate, updation);
        return presentToken(candidate, options?.includeSensitive === true);
      }
      return null;
    },

    deleteMany: async (filter, options) => {
      const query = normalizeFilter(filter, {
        allowEmpty: options?.allowEmptyFilter === true,
        operation: 'refreshToken.deleteMany'
      });
      for (const [id, token] of tokens) {
        if (matchesFilter(token, query)) {
          tokens.delete(id);
        }
      }
    }
  };

  const auditFilter = (
    filter: AuditLogFilter,
    options: AdapterReadOptions | undefined,
    operation: string
  ): { matches: (log: StoredAuditLog) => boolean } => {
    const query = normalizeFilter(filter, {
      allowEmpty: options?.allowEmptyFilter === true,
      operation
    });
    for (const field of Object.keys(query)) {
      if (field !== 'user') {
        throw new Error(`in-memory adapter: unsupported audit filter field "${field}"`);
      }
    }
    if (query.user !== undefined && query.user !== null && typeof query.user !== 'string') {
      throw new Error('in-memory adapter: audit filter "user" must be a string or null');
    }
    return {
      matches: (log) => query.user === undefined || log.user === query.user
    };
  };

  const presentAudit = (log: StoredAuditLog): AuditLogInterface => {
    const { createdAt: _createdAt, ...rest } = log;
    return cloneRecord(rest as unknown as Record<string, unknown>) as unknown as AuditLogInterface;
  };

  const audit: AuditDatabaseAdapter = {
    create: async (input) => {
      const writable = pick(input, AUDIT_WRITABLE_FIELDS);
      const entry: StoredAuditLog = {
        user: null,
        action: input.action!,
        status: input.status!,
        ip: null,
        userAgent: null,
        provider: null,
        metadata: null,
        ...writable,
        createdAt: new Date()
      } as StoredAuditLog;
      auditLogs.push(entry);
      return presentAudit(entry);
    },

    find: async (filter, options) => {
      const matching = auditFilter(filter, options, 'audit.find');
      return auditLogs
        .filter(matching.matches)
        .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
        .slice(options.skip, options.skip + options.limit)
        .map(presentAudit);
    },

    count: async (filter, options) => {
      const matching = auditFilter(filter, options, 'audit.count');
      return auditLogs.filter(matching.matches).length;
    },

    deleteMany: async (filter, options) => {
      const matching = auditFilter(filter, options, 'audit.deleteMany');
      for (let index = auditLogs.length - 1; index >= 0; index -= 1) {
        if (matching.matches(auditLogs[index])) {
          auditLogs.splice(index, 1);
        }
      }
    }
  };

  return {
    user,
    refreshToken,
    audit,
    clear: () => {
      users.clear();
      tokens.clear();
      auditLogs.length = 0;
    }
  };
};

/**
 * Email adapter that discards every message. Useful for OAuth-only deployments
 * or local demos where no mail provider is configured. It never logs tokens.
 */
export const createNoopEmailAdapter = (): EmailAdapter => {
  const noop = async (): Promise<void> => {};
  return {
    sendEmailVerification: noop,
    sendPasswordReset: noop,
    sendOAuthAccountLinked: noop,
    sendPasswordChanged: noop,
    sendPasswordResetCompleted: noop,
    sendAccountDeleted: noop,
    sendNewLogin: noop,
    sendAccountExists: noop,
    sendAccountLocked: noop,
    sendSessionRevoked: noop
  };
};
