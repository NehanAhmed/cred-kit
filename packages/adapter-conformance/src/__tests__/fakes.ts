import {
  DuplicateKeyError,
  REQUIRED_ADAPTER_CAPABILITIES,
  type CreateUserInput,
  type RefreshToken,
  type RefreshTokenDatabaseAdapter,
  type User,
  type UserDatabaseAdapter,
  type UserQuery
} from '@cred-kit/core';

type FilterRecord = Record<string, unknown>;

const cleanedFilter = (filter: object): FilterRecord =>
  Object.fromEntries(Object.entries(filter).filter(([, value]) => value !== undefined));

const isOperatorObject = (value: unknown): value is Record<string, unknown> =>
  value !== null &&
  typeof value === 'object' &&
  !(value instanceof Date) &&
  Object.keys(value).some((key) => key.startsWith('$'));

const equalValue = (left: unknown, right: unknown): boolean => {
  if (left instanceof Date && right instanceof Date) {
    return left.getTime() === right.getTime();
  }

  return Object.is(left, right);
};

const orderedComparison = (
  current: unknown,
  operand: unknown,
  operator: '$gt' | '$gte' | '$lt' | '$lte'
): boolean => {
  if (current instanceof Date && operand instanceof Date) {
    const left = current.getTime();
    const right = operand.getTime();
    switch (operator) {
      case '$gt':
        return left > right;
      case '$gte':
        return left >= right;
      case '$lt':
        return left < right;
      case '$lte':
        return left <= right;
    }
  }

  if (typeof current === 'number' && typeof operand === 'number') {
    switch (operator) {
      case '$gt':
        return current > operand;
      case '$gte':
        return current >= operand;
      case '$lt':
        return current < operand;
      case '$lte':
        return current <= operand;
    }
  }

  return false;
};

export const matchesFilter = (record: unknown, filter: unknown): boolean => {
  const source = record as FilterRecord;

  return Object.entries(cleanedFilter(filter as object)).every(([key, value]) => {
    const current = source[key];

    if (isOperatorObject(value)) {
      return Object.entries(value).every(([operator, operand]) => {
        switch (operator) {
          case '$ne':
            return !equalValue(current, operand);
          case '$gt':
          case '$gte':
          case '$lt':
          case '$lte':
            return orderedComparison(current, operand, operator);
          default:
            return false;
        }
      });
    }

    return equalValue(current, value);
  });
};

const clone = <T>(value: T): T => ({ ...(value as object) }) as T;

const USER_SENSITIVE_FIELDS = [
  'password',
  'verificationToken',
  'verificationTokenLookup',
  'resetPasswordToken',
  'resetPasswordTokenLookup'
] as const;

const assertAllowedFilter = (
  filter: object,
  options: { allowEmptyFilter?: boolean } | undefined,
  operation: string
): void => {
  if (Object.keys(cleanedFilter(filter)).length === 0 && options?.allowEmptyFilter !== true) {
    throw new Error(`${operation} requires a non-empty filter`);
  }
};

const toPublicUser = (user: User, includeSensitive = false): User => {
  const result = clone(user) as unknown as Record<string, unknown>;
  if (!includeSensitive) {
    for (const field of USER_SENSITIVE_FIELDS) {
      delete result[field];
    }
  }
  return result as unknown as User;
};

export class ReferenceUserAdapter implements UserDatabaseAdapter {
  readonly capabilities = REQUIRED_ADAPTER_CAPABILITIES;
  readonly users: User[] = [];
  private sequence = 0;

  clear(): void {
    this.users.length = 0;
  }

  async findOne(
    filter: Partial<User>,
    options?: { includeSensitive?: boolean; allowEmptyFilter?: boolean }
  ): Promise<User | null> {
    assertAllowedFilter(filter, options, 'findOne');
    const found = this.users.find((user) => matchesFilter(user, filter)) ?? null;
    return found === null ? null : toPublicUser(found, options?.includeSensitive === true);
  }

  async create(input: CreateUserInput): Promise<User> {
    this.assertUnique(input);

    const now = new Date();
    const user: User = {
      username: input.username,
      email: input.email,
      password: input.password,
      bio: input.bio,
      phoneNumber: input.phoneNumber,
      gender: input.gender,
      id: `user-${++this.sequence}`,
      isVerified: input.isVerified ?? false,
      verificationToken: input.verificationToken ?? null,
      verificationTokenExpires: input.verificationTokenExpires ?? null,
      verificationTokenLookup: input.verificationTokenLookup ?? null,
      verificationSentAt: input.verificationSentAt ?? null,
      unverifiedExpiresAt: input.unverifiedExpiresAt ?? null,
      tokenVersion: input.tokenVersion ?? 0,
      resetPasswordToken: input.resetPasswordToken ?? null,
      resetPasswordExpires: input.resetPasswordExpires ?? null,
      resetPasswordTokenLookup: input.resetPasswordTokenLookup ?? null,
      provider: input.provider ?? 'local',
      avatar: input.avatar ?? null,
      loginAttempts: input.loginAttempts ?? 0,
      lockoutUntil: input.lockoutUntil ?? null,
      lastLogin: null,
      lastIp: null,
      createdAt: now,
      updatedAt: now
    };

    this.users.push(user);
    return toPublicUser(user);
  }

  async delete(id: string): Promise<void> {
    const index = this.users.findIndex((user) => user.id === id);
    if (index !== -1) this.users.splice(index, 1);
  }

  async update(id: string, updates: Partial<User>): Promise<User> {
    const user = this.users.find((candidate) => candidate.id === id);
    if (!user) return null as unknown as User;

    this.assertUnique(updates, id);
    Object.assign(user, updates, { updatedAt: new Date() });
    return toPublicUser(user);
  }

  async findOneByTwoConditions(
    filter1: Partial<User>,
    filter2: Partial<User>
  ): Promise<User | null> {
    const filters = [filter1, filter2]
      .map((filter) => cleanedFilter(filter))
      .filter((filter) => Object.keys(filter).length > 0);

    if (filters.length === 0) return null;

    const found =
      this.users.find((user) => filters.some((filter) => matchesFilter(user, filter))) ?? null;

    return found === null ? null : toPublicUser(found);
  }

  async incrementLoginAttempts(id: string): Promise<number> {
    const user = this.users.find((candidate) => candidate.id === id);
    if (!user) return 0;

    user.loginAttempts += 1;
    return user.loginAttempts;
  }

  async findOneAndUpdate(
    condition: UserQuery,
    updates: Partial<User>,
    options?: { includeSensitive?: boolean; allowEmptyFilter?: boolean }
  ): Promise<User | null> {
    assertAllowedFilter(condition, options, 'findOneAndUpdate');
    const user = this.users.find((candidate) => matchesFilter(candidate, condition));
    if (!user) return null;

    this.assertUnique(updates, user.id);
    Object.assign(user, updates, { updatedAt: new Date() });
    return toPublicUser(user, options?.includeSensitive === true);
  }

  protected assertUnique(input: Partial<User>, excludeId?: string): void {
    if (
      input.username !== undefined &&
      this.users.some((user) => user.id !== excludeId && user.username === input.username)
    ) {
      throw new DuplicateKeyError('username');
    }

    if (
      input.email !== undefined &&
      this.users.some((user) => user.id !== excludeId && user.email === input.email)
    ) {
      throw new DuplicateKeyError('email');
    }
  }
}

export type StoredRefreshToken = RefreshToken & { internalId: string };

const REFRESH_TOKEN_SENSITIVE_FIELDS = ['token', 'successorToken'] as const;

const toPublicToken = (stored: StoredRefreshToken, includeSensitive = false): RefreshToken => {
  const { internalId: _internalId, ...token } = stored;
  const result = clone(token) as unknown as Record<string, unknown>;
  if (!includeSensitive) {
    for (const field of REFRESH_TOKEN_SENSITIVE_FIELDS) {
      delete result[field];
    }
  }
  return result as unknown as RefreshToken;
};

export class ReferenceRefreshTokenAdapter implements RefreshTokenDatabaseAdapter {
  readonly capabilities = REQUIRED_ADAPTER_CAPABILITIES;
  readonly tokens: StoredRefreshToken[] = [];
  private sequence = 0;

  clear(): void {
    this.tokens.length = 0;
  }

  async findOne(
    filter: Partial<RefreshToken>,
    options?: { includeSensitive?: boolean; allowEmptyFilter?: boolean }
  ): Promise<RefreshToken | null> {
    assertAllowedFilter(filter, options, 'findOne');
    const found = this.tokens.find((token) => matchesFilter(token, filter)) ?? null;
    return found === null ? null : toPublicToken(found, options?.includeSensitive === true);
  }

  async create(token: RefreshToken): Promise<RefreshToken> {
    this.assertUnique(token);
    const stored: StoredRefreshToken = {
      ...token,
      consumed: token.consumed ?? false,
      internalId: `rt-${++this.sequence}`
    };
    this.tokens.push(stored);
    return toPublicToken(stored);
  }

  async delete(token: string): Promise<void> {
    const index = this.tokens.findIndex((candidate) => candidate.token === token);
    if (index !== -1) this.tokens.splice(index, 1);
  }

  async update(id: string, updates: Partial<RefreshToken>): Promise<RefreshToken> {
    const token = this.tokens.find((candidate) => candidate.internalId === id);
    if (!token) return null as unknown as RefreshToken;

    this.assertUnique(updates, id);
    Object.assign(token, updates);
    return toPublicToken(token);
  }

  async findOneAndUpdate(
    condition: Partial<RefreshToken>,
    updation: Partial<RefreshToken>,
    options?: { includeSensitive?: boolean; allowEmptyFilter?: boolean }
  ): Promise<RefreshToken | null> {
    assertAllowedFilter(condition, options, 'findOneAndUpdate');
    const token = this.tokens.find((candidate) => matchesFilter(candidate, condition));
    if (!token) return null;

    this.assertUnique(updation, token.internalId);
    Object.assign(token, updation);
    return toPublicToken(token, options?.includeSensitive === true);
  }

  async deleteMany(
    filter: Partial<RefreshToken>,
    options?: { includeSensitive?: boolean; allowEmptyFilter?: boolean }
  ): Promise<void> {
    const query = cleanedFilter(filter);
    if (Object.keys(query).length === 0 && options?.allowEmptyFilter !== true) {
      throw new Error('deleteMany requires at least one filter field');
    }

    for (let index = this.tokens.length - 1; index >= 0; index -= 1) {
      if (Object.keys(query).length === 0 || matchesFilter(this.tokens[index], query)) {
        this.tokens.splice(index, 1);
      }
    }
  }

  protected assertUnique(input: Partial<RefreshToken>, excludeId?: string): void {
    if (
      input.token !== undefined &&
      this.tokens.some((token) => token.internalId !== excludeId && token.token === input.token)
    ) {
      throw new DuplicateKeyError('token');
    }

    if (
      input.lookupId !== undefined &&
      this.tokens.some(
        (token) => token.internalId !== excludeId && token.lookupId === input.lookupId
      )
    ) {
      throw new DuplicateKeyError('lookupId');
    }
  }
}
