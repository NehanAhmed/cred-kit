import type { AdapterReadOptions, User } from '@cred-kit/core';

const ALLOWED_FILTER_OPERATORS = new Set(['$gt', '$gte', '$lt', '$lte', '$ne']);

const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  if (value === null || typeof value !== 'object') {
    return false;
  }

  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
};

const assertSafeFieldName = (field: string): void => {
  if (field.length === 0 || field.startsWith('$') || field.includes('.') || field.includes('\0')) {
    throw new Error(`mongo-storage: unsafe filter field "${field}"`);
  }
};

const isScalarFilterValue = (value: unknown): boolean =>
  value === null ||
  value instanceof Date ||
  typeof value === 'string' ||
  typeof value === 'number' ||
  typeof value === 'boolean';

const sanitizeFilterValue = (field: string, value: unknown, allowOperators: boolean): unknown => {
  if (isScalarFilterValue(value)) {
    return value;
  }

  if (!isPlainObject(value)) {
    throw new Error(`mongo-storage: unsupported filter value for "${field}"`);
  }

  if (!allowOperators) {
    throw new Error(`mongo-storage: operator objects are not allowed for "${field}"`);
  }

  const operators: Record<string, unknown> = {};
  for (const [operator, operand] of Object.entries(value)) {
    if (!ALLOWED_FILTER_OPERATORS.has(operator)) {
      throw new Error(`mongo-storage: unsupported filter operator "${operator}"`);
    }

    if (!isScalarFilterValue(operand)) {
      throw new Error(`mongo-storage: invalid operand for "${operator}" on "${field}"`);
    }

    operators[operator] = operand;
  }

  if (Object.keys(operators).length === 0) {
    throw new Error(`mongo-storage: empty operator object for "${field}"`);
  }

  return operators;
};

/**
 * Validates a storage-neutral filter object and returns a Mongo-safe copy.
 * Top-level keys starting with `$` or containing `.` are rejected, and values
 * are restricted to scalars/Dates unless `allowOperators` is enabled for a
 * query that explicitly supports `$gt`, `$gte`, `$lt`, `$lte`, and `$ne`.
 */
export function toSafeMongoFilter(
  filter: unknown,
  options: { allowOperators?: boolean } = {}
): Record<string, unknown> {
  if (!isPlainObject(filter)) {
    throw new Error('mongo-storage: filter must be an object');
  }

  const clean: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(filter)) {
    assertSafeFieldName(field);
    if (value === undefined) {
      continue;
    }
    clean[field] = sanitizeFilterValue(field, value, options.allowOperators === true);
  }

  return clean;
}

/**
 * Enforces fail-closed reads/writes: an empty filter is only accepted when the
 * caller explicitly opts in with `allowEmptyFilter`.
 */
export function assertNonEmptyFilter(
  query: Record<string, unknown>,
  options: AdapterReadOptions | undefined,
  operation: string
): void {
  if (Object.keys(query).length === 0 && options?.allowEmptyFilter !== true) {
    throw new Error(
      `mongo-storage: ${operation} requires a non-empty filter (pass allowEmptyFilter to opt in)`
    );
  }
}

/**
 * Translate a storage-neutral user filter into a Mongo query.
 *
 * `id` maps onto `_id`; all other fields must pass the safe-filter checks.
 */
export function toMongoFilter(
  filter: Partial<User>,
  options: { allowOperators?: boolean } = {}
): Record<string, unknown> {
  const clean = toSafeMongoFilter(filter, options);
  if (Object.prototype.hasOwnProperty.call(clean, 'id')) {
    clean._id = clean.id;
    delete clean.id;
  }
  return clean;
}
