# @cred-kit/mongo-storage

MongoDB/Mongoose implementation of the storage contracts defined by
[`@cred-kit/core`](../core). It provides three adapters — users, refresh tokens, and
audit logs — that implement those contracts against MongoDB.

- **ESM-only**, typed, and built with `tsdown`.
- **One runtime dependency**, `@cred-kit/core`, plus `mongoose` as a peer dependency
  supplied by the host application.
- **Fail-closed filters and safe writes by default.** Filters reject unsafe fields,
  unsupported values, and empty filters unless a caller explicitly opts in; writes
  copy only allowlisted fields. Sensitive fields (`password`, verification/reset
  tokens, refresh-token hashes) are `select: false` and omitted unless requested
  with `includeSensitive: true`.
- Models are registered on a connection, not globally, so multiple connections
  (application, tests, workers) can coexist in one process. Existing host models
  with a colliding name are rejected unless they carry the cred-kit schema marker.
- `ready()` waits for the connection **and** for every model's indexes, so unique
  token lookups, expiry indexes, the unverified-account TTL, and the audit TTL
  exist before traffic.
- URI connections apply fail-fast production defaults, require TLS for remote
  hosts in production, and reject insecure TLS options. Audit retention is
  configurable per storage instance.

## Contents

- [Requirements](#requirements)
- [Installation](#installation)
- [Quick start](#quick-start)
- [API](#api)
  - [`mongooseStorage(options)`](#mongoosestorageoptions)
  - [`MongooseStorage`](#mongoosestorage)
- [Adapters](#adapters)
  - [`storage.user`](#storageuser)
  - [`storage.refreshToken`](#storagerefreshtoken)
  - [`storage.auditLogs`](#storageauditlogs)
- [Data model](#data-model)
- [Behavior and guarantees](#behavior-and-guarantees)
- [Caveats and edge cases](#caveats-and-edge-cases)
- [Error reference](#error-reference)
- [TypeScript and module format](#typescript-and-module-format)
- [Project structure](#project-structure)
- [Development](#development)
- [Design boundaries](#design-boundaries)
- [License](#license)

## Requirements

| Requirement | Version / note |
|---|---|
| Node.js | `>=22` (declared in `engines`) |
| Mongoose | `^9.11.4` (peer dependency) |
| `@cred-kit/core` | Runtime dependency; installed automatically |
| Module system | ESM only — there is no CommonJS build |

`@cred-kit/core` is a regular dependency, so installing the adapter pulls the matching core
version. The adapters import runtime values from it (`DuplicateKeyError` for error translation,
`REQUIRED_ADAPTER_CAPABILITIES` for the capability descriptor, and `AUDIT_ACTIONS` for the
audit-log schema enum through the local `src/types/audit.types.ts` re-export). `mongoose` is a
peer so the host supplies a single copy; two copies of Mongoose in one process break `instanceof`
checks and plugin behavior. The package also has a development-only dependency on
`@cred-kit/adapter-conformance` to run the shared storage contract suite against these adapters.

## Installation

```bash
pnpm add @cred-kit/mongo-storage mongoose
```

```bash
npm install @cred-kit/mongo-storage mongoose
```

## Quick start

### Option A — the adapter owns the connection

Pass a MongoDB connection string. The adapter creates and owns the connection.

```ts
import { mongooseStorage } from '@cred-kit/mongo-storage';

const storage = mongooseStorage({
  uri: process.env.MONGO_URI!,
  // Optional Mongoose ConnectOptions for the ownership case (uri form):
  mongooseOptions: { maxPoolSize: 10 },
  // Optional audit-log TTL in milliseconds (defaults to 90 days):
  auditRetentionMs: 90 * 24 * 60 * 60 * 1000
});

// Wait for the connection and for the model indexes to be ready before serving traffic.
await storage.ready();

// Use storage.user, storage.refreshToken, and storage.auditLogs wherever
// @cred-kit/core expects its storage adapters.

// On shutdown, close the connection created by the adapter.
await storage.close();
```

### Option B — reuse an existing connection

Pass an existing Mongoose `Connection`. The adapter registers its models on that
connection and never closes it.

```ts
import mongoose from 'mongoose';
import { mongooseStorage } from '@cred-kit/mongo-storage';

await mongoose.connect(process.env.MONGO_URI!);

const storage = mongooseStorage({ connection: mongoose.connection });

// Resolves once the supplied connection and its model indexes are ready.
await storage.ready();

// No-op here: the adapter does not own this connection.
await storage.close();
```

`uri` and `connection` are mutually exclusive in the type system. If both are
passed at runtime (for example from untyped JavaScript), `connection` wins and
`uri` is ignored.

## API

### `mongooseStorage(options)`

Creates the three adapters and returns the storage object.

```ts
import type { ConnectOptions, Connection } from 'mongoose';

interface MongooseStorageBaseOptions {
  mongooseOptions?: ConnectOptions;
  auditRetentionMs?: number;
}

type MongooseStorageOptions =
  | ({ uri: string; connection?: never } & MongooseStorageBaseOptions)
  | ({ connection: Connection; uri?: never } & MongooseStorageBaseOptions);
```

| Input | Result |
|---|---|
| `{ uri: string }` | Creates a dedicated connection with `mongoose.createConnection(uri, connectOptions)`. In production, fail-fast defaults are applied (`serverSelectionTimeoutMS`/`connectTimeoutMS` 10s, `socketTimeoutMS` 45s, `maxPoolSize` 10, `bufferCommands: false`), then overridden by `mongooseOptions`. Remote hosts must enable TLS in production (`mongodb+srv://`, `?tls=true`, `?ssl=true`, or `mongooseOptions.tls: true`); loopback hosts are exempt. |
| `{ connection: Connection }` | Uses the supplied connection as-is. `mongooseOptions` is ignored (though insecure TLS options are still rejected if supplied). |
| Neither, or a non-string/empty `uri` | Throws `Error('mongooseStorage: "uri" or "connection" is required')`. |
| `auditRetentionMs` | Positive number of milliseconds for the audit-log TTL index; defaults to 90 days (`7776000000` ms). Throws if not finite or `<= 0`. |
| Insecure TLS options | `tlsAllowInvalidCertificates`, `tlsAllowInvalidHostnames`, `tlsInsecure`, or `sslValidate: false` throw regardless of environment. |
| Existing colliding model | If the connection already has a model named `CredUser`, `CredRefreshToken`, `CredAuditLog` (or the custom name) whose schema does not carry the matching `credKitModel` marker, `mongooseStorage` throws instead of reusing an incompatible host model. |

### `MongooseStorage`

```ts
interface MongooseStorage {
  user: UserDatabaseAdapter;
  refreshToken: RefreshTokenDatabaseAdapter;
  auditLogs: AuditDatabaseAdapter;
  ready: () => Promise<void>;
  ping: () => Promise<void>;
  close: () => Promise<void>;
}
```

| Member | Description |
|---|---|
| `user` | User storage adapter. |
| `refreshToken` | Refresh-token storage adapter. |
| `auditLogs` | Audit-log storage adapter. Note the plural name. |
| `ready()` | Awaits `connection.asPromise()` and then `Promise.all([UserModel.init(), RefreshTokenModel.init(), AuditLogModel.init()])`. Resolves only after the connection and every model's indexes exist; rejects if the connection or index initialization fails. |
| `ping()` | Runs MongoDB's `admin().ping()` against the underlying connection. Rejects with `mongooseStorage: MongoDB connection is not ready` when the connection is not open. Used by the Express health check. |
| `close()` | Closes the connection **only** when it was created from `uri`. With a supplied `connection`, it does nothing. |

The package root exports only `mongooseStorage`, the `MongooseStorage`
interface, and the `MongooseStorageOptions` type. The schema/model factories in
`src/models` are not re-exported from the package entry point.

## Adapters

All adapters live in `src/adapters` and return plain objects. They use the
schemas in `src/models`, which are registered on the connection passed to
`mongooseStorage`.

Both storage adapters declare `capabilities: REQUIRED_ADAPTER_CAPABILITIES` from
`@cred-kit/core`, which includes atomic compare-and-set updates and the supported
query operators. Core and Express validate that descriptor at startup; the
conformance suite in `@cred-kit/adapter-conformance` verifies the runtime behavior
behind it.

### `storage.user`

Implements `UserDatabaseAdapter`.

| Method | Behavior |
|---|---|
| `findOne(filter, options?)` | Finds one user. Drops `undefined` values, maps `id` to `_id`, queries with `strictQuery: false`, and applies the `en` strength-2 collation so username lookups are case-insensitive. Rejects empty/all-`undefined` filters unless `options.allowEmptyFilter` is `true`. Rejects unsafe filter fields (`$` prefix, `.`, NUL) and non-scalar values (including operator objects). Sensitive fields are omitted unless `options.includeSensitive` is `true`. |
| `create(input)` | Copies only the adapter's writable user-field allowlist into a new user document and saves it. The schema's pre-save hook applies. Duplicate unique keys become `DuplicateKeyError`. Sensitive fields are omitted from the returned user. |
| `delete(id)` | Deletes the document whose `_id` matches `id`. Missing documents are not an error; a malformed id rejects with Mongoose's cast error. |
| `update(id, updates)` | Partial `$set` update by `_id` with `runValidators: true`. Copies only the writable-field allowlist, strips `id`, `createdAt`, and `updatedAt`, and writes `password` only when it is a non-empty string. Duplicate unique keys become `DuplicateKeyError`. Sensitive fields are omitted from the returned user. |
| `findOneByTwoConditions(filter1, filter2)` | Returns the first user matching either non-empty filter (`$or`), with `id` mapped to `_id` in each and filters validated the same way as `findOne`. If both filters are empty after dropping `undefined`, returns `null`. Sensitive fields are omitted. |
| `incrementLoginAttempts(id)` | Atomically increments `loginAttempts` (`$inc`) and returns the new value. Returns `0` when the user does not exist. |
| `findOneAndUpdate(condition, updates, options?)` | Atomic conditional update. Maps `id` to `_id`, drops `undefined` values, allows only the whitelisted comparison operators (`$gt`, `$gte`, `$lt`, `$lte`, `$ne`) with scalar/Date operands, uses the writable-field allowlist, and runs validators. Rejects empty conditions unless `options.allowEmptyFilter` is `true`. The schema also rejects empty/null password updates in its `findOneAndUpdate`/`updateOne`/`updateMany` pre-hook. Returns `null` when nothing matches. Duplicate unique keys become `DuplicateKeyError`. Sensitive fields are omitted unless `options.includeSensitive` is `true`. |

### `storage.refreshToken`

Implements `RefreshTokenDatabaseAdapter`.

| Method | Behavior |
|---|---|
| `findOne(filter, options?)` | Finds one token. Drops `undefined` values and queries with `strictQuery: false`. Rejects empty/all-`undefined` filters unless `options.allowEmptyFilter` is `true`, and rejects unsafe fields or non-scalar values. `token` and `successorToken` are omitted unless `options.includeSensitive` is `true`. |
| `create(token)` | Inserts a token using the writable-field allowlist. Duplicate unique keys (`token`, `lookupId`) become `DuplicateKeyError`. Sensitive fields are omitted from the returned token. |
| `delete(token)` | Deletes one document matching `{ token }` — the token hash value, not the document id. Missing documents are not an error. |
| `update(id, updates)` | Partial `$set` update by `_id` with `runValidators: true` and `strict: false`. Copies only writable fields, strips `id`, `createdAt`, and `updatedAt`, and omits sensitive fields from the returned token. Duplicate unique keys become `DuplicateKeyError`. |
| `findOneAndUpdate(condition, updates, options?)` | Atomic compare-and-set: only the caller whose condition matches receives the document. Both the condition and the update are sanitized; operator objects are not accepted in the condition. Rejects an empty condition unless `options.allowEmptyFilter` is `true`; returns `null` when nothing matches. Duplicate unique keys become `DuplicateKeyError`. Sensitive fields are omitted unless `options.includeSensitive` is `true`. |
| `deleteMany(filter, options?)` | Deletes every matching token after sanitizing the filter. Rejects an empty/all-`undefined` filter unless `options.allowEmptyFilter` is `true`, so it cannot be used to wipe the collection accidentally. |

### `storage.auditLogs`

Implements `AuditDatabaseAdapter`.

| Method | Behavior |
|---|---|
| `create(entry)` | Inserts an audit entry using the writable-field allowlist and returns it. No duplicate-key translation. |
| `find(filter, options)` | Returns entries newest first (`createdAt: -1`, then `_id: -1` as a tie-breaker), applying `options.skip` and `options.limit`. Only `filter.user` (string or `null`) is accepted; an empty filter or missing `user` requires `options.allowEmptyFilter: true`. |
| `count(filter, options?)` | Counts entries, accepting only `filter.user`; empty filters require `options.allowEmptyFilter: true`. |
| `deleteMany(filter, options?)` | Deletes entries matching `filter.user` (the only accepted filter field). Rejects empty filters unless `options.allowEmptyFilter: true`; `{ user: null }` deletes anonymous/system entries, and `{ user }` deletes a specific user's logs during account deletion. |

Pagination normalization in `find`:

- `skip`: non-finite → `0`; negative → `0`; decimals truncated.
- `limit`: non-finite → `20`; clamped to the range `1`–`1000`. A limit of `0` is
  emitted as `1` because MongoDB treats `0` as "unlimited".

## Data model

Schemas live in `src/models` and are compiled per connection. All schemas use
`{ timestamps: true }`, so documents carry `createdAt` and `updatedAt`.

### User

| Field | Type | Default / constraint |
|---|---|---|
| `username` | String | Required; 3–30 characters matching `/^[a-z0-9_.-]{3,30}$/` |
| `email` | String | Required, unique |
| `password` | String | Optional at the schema level; the pre-save hook requires it for `provider: 'local'`; `select: false` |
| `bio` | String | Optional |
| `phoneNumber` | String | Optional |
| `gender` | String | `male \| female \| other \| null`, default `null` |
| `isVerified` | Boolean | Default `false` |
| `tokenVersion` | Number | Default `0`, minimum `0`; bumped to revoke issued sessions |
| `verificationSentAt` | Date | Default `null`; drives the resend-verification cooldown |
| `verificationSendCount` | Number | Default `0`, minimum `0`; hourly resend cap counter |
| `verificationSendWindowAt` | Date | Default `null`; start of the hourly resend window |
| `unverifiedExpiresAt` | Date | Default `null`; TTL expiration for unverified accounts |
| `verificationToken` | String | Default `null`; `select: false` |
| `verificationTokenExpires` | Date | Default `null` |
| `verificationTokenLookup` | String | Default `null`; `select: false` |
| `resetPasswordToken` | String | Default `null`; `select: false` |
| `resetPasswordExpires` | Date | Default `null` |
| `resetPasswordTokenLookup` | String | Default `null`; `select: false` |
| `resetPasswordSentAt` | Date | Default `null`; drives the password-reset cooldown |
| `resetPasswordSendCount` | Number | Default `0`, minimum `0`; hourly reset cap counter |
| `resetPasswordSendWindowAt` | Date | Default `null`; start of the hourly reset window |
| `googleId` | String | Optional; sparse unique index |
| `githubId` | String | Optional; sparse unique index |
| `provider` | String | `local \| github \| google`, default `local` |
| `avatar` | String | Default `null` |
| `loginAttempts` | Number | Default `0` |
| `lockoutUntil` | Date | Default `null` |
| `lastLogin` | Date | Default `null` |
| `lastIp` | String | Default `null` |

Indexes:

- Unique index on `email`.
- Unique index on `username` with collation `{ locale: 'en', strength: 2 }`, so case-insensitive duplicates are rejected; `user.findOne` applies the same collation.
- Compound non-unique indexes on `{ verificationToken, verificationTokenExpires }`
  and `{ resetPasswordToken, resetPasswordExpires }`.
- Unique **partial** indexes on `verificationTokenLookup` and
  `resetPasswordTokenLookup`, restricted to string values. A partial index is
  used because these fields are `null` for most users and a sparse index would
  still collide on explicit `null`.
- Unique **sparse** indexes on `googleId` and `githubId`.
- TTL index on `unverifiedExpiresAt` with `expireAfterSeconds: 0`, restricted by
  `partialFilterExpression: { isVerified: false }`. Only unverified accounts age
  out; verifying an account (`isVerified: true`) removes it from the index and
  stops it from expiring even if a stale `unverifiedExpiresAt` remains on the
  document.

Pre-save hook: a user with `provider === 'local'` must have a password, otherwise
`save()` throws `Error('Password is required for local accounts')`. Update paths do
not run `pre('save')`; the schema registers a `pre('findOneAndUpdate')` /
`pre('updateOne')` / `pre('updateMany')` guard that throws the same error if an
update sets `password` to a non-string or empty value, and the user adapter also
drops empty passwords and copies only its writable-field allowlist on update.
Legacy documents without `tokenVersion` are mapped to version `0` when read.

### RefreshToken

| Field | Type | Default / constraint |
|---|---|---|
| `token` | String | Required, unique (stored hash); `select: false` |
| `lookupId` | String | Default `null`; unique partial index for string values |
| `user` | ObjectId | Required, `ref: 'User'` |
| `family` | String | Required |
| `expiresAt` | Date | Required |
| `consumed` | Boolean | Default `false` |
| `tokenVersion` | Number | Default `null`; user token version bound to the session |
| `rotatedAt` | Date | Default `null`; when the token was claimed during rotation |
| `successorToken` | String | Default `null`; encrypted successor written during rotation; `select: false` |

Indexes:

- Unique index on `token`.
- Unique **partial** index on `lookupId`, restricted to string values so many
  tokens can omit it.
- Non-unique compound index on `{ user, family }` for family/user revocation.
- TTL index on `expiresAt` with `expireAfterSeconds: 0`, so MongoDB removes the
  document once `expiresAt` passes.

### AuditLog

| Field | Type | Default / constraint |
|---|---|---|
| `user` | ObjectId | Default `null`, `ref: 'User'` |
| `action` | String | Required, enum values from `AUDIT_ACTIONS` in `@cred-kit/core` |
| `status` | String | Required, `success \| failure` |
| `ip` | String | Default `null`, max length 64 |
| `userAgent` | String | Default `null`, max length 256 |
| `provider` | String | `local \| google \| github \| null`, default `null` |
| `requestId` | String | Default `null`, max length 128 |
| `metadata` | Mixed | Default `null` (arbitrary shape, not schema-validated) |

Indexes:

- `{ user: 1, createdAt: -1 }` for per-user history queries.
- TTL index on `createdAt` with `expireAfterSeconds` derived from the configured
  retention (`Math.floor(auditRetentionMs / 1000)`; default `7776000`, 90 days).

### Model registration

| Model name | Collection | Schema factory (internal) |
|---|---|---|
| `CredUser` | `User` | `getUserModel` |
| `CredRefreshToken` | `RefreshToken` | `getRefreshModel` |
| `CredAuditLog` | `AuditLog` | `getAuditModel` |

Each factory calls `resolveCredKitModel`, which reuses `connection.models[name]`
only when that existing model's schema carries the matching `credKitModel`
marker (`user`, `refreshToken`, or `auditLog`) stored in schema options.
Otherwise it compiles and registers the schema with that marker. This keeps
model names per connection, avoiding collisions between an application
connection and a test connection in the same process, and prevents the adapter
from silently binding to an unrelated host model that happens to use one of the
same names — a host collision throws an error with a message naming the model.
Use a different connection if you need to keep such a host model.

`mongooseStorage` applies production connection defaults and TLS validation only
when it owns a connection created from `uri`; an injected `connection` is used
as-is. Insecure TLS options are rejected whenever `mongooseOptions` is supplied,
even for an injected connection.

Index creation follows Mongoose's normal `autoIndex` behavior for the host
connection. `ready()` explicitly waits for each model's `init()`, so with the
default `autoIndex` settings the indexes above exist before `ready()` resolves.
In production, applications that disable `autoIndex` must create the indexes
themselves; `ready()` then only waits for any initialization work Mongoose does.

## Behavior and guarantees

### Plain objects in and out

- Documents are read with `.lean()` or converted with `.toObject()`, so callers
  receive plain objects, not Mongoose documents.
- `_id` and `__v` are always stripped.
- User objects expose the document id as a string in `id`. A user document
  without `tokenVersion` (written before the field existed) maps to `tokenVersion: 0`.
- Refresh-token and audit-log objects expose `user` as a string (`null` for
  audit entries without a user). The refresh-token mapper does not add an `id`
  field.
- `Date` fields stay `Date` objects; no JSON serialization happens inside the
  adapters.

### Atomic operations

The adapters expose single-document atomic operations:

- `refreshToken.findOneAndUpdate` is an atomic compare-and-set, so only one
  caller can consume a given token state.
- `refreshToken.findOneAndUpdate` and `user.findOneAndUpdate` sanitize input,
  reject unsafe/empty conditions unless `allowEmptyFilter` is passed, and send
  the operation to MongoDB atomically.
- `user.incrementLoginAttempts` uses `$inc` and returns the resulting counter.
- There are no cross-collection transactions: refresh-token rotation claims one
  token atomically and creates the successor as a separate write; callers are
  responsible for the documented best-effort cleanup semantics around failures.

### Duplicate-key translation

Writes that can hit a unique index translate MongoDB error code `11000` into
`DuplicateKeyError` from `@cred-kit/core`, with the conflicting field name taken from
`keyPattern` (or `keyValue` as a fallback) when available. This applies to:

- `user.create`
- `user.update`
- `user.findOneAndUpdate`
- `refreshToken.create`
- `refreshToken.update`
- `refreshToken.findOneAndUpdate`

`auditLogs.create` does not translate duplicate-key errors; the audit schema
declares no unique indexes.

### Protected fields

- `id`, `createdAt`, and `updatedAt` cannot be reassigned through user or
  refresh-token updates.
- `user.create`, `user.update`, and `user.findOneAndUpdate` copy only the
  adapter's writable user-field allowlist, so unexpected input (including
  prototype-polluting or schema-extension keys) cannot reach the database.
- Filter fields starting with `$`, containing `.`, or containing NUL are
  rejected. Filter values must be scalars or `Date`s; the five comparison
  operators (`$gt`, `$gte`, `$lt`, `$lte`, `$ne`) are accepted only on
  `user.findOneAndUpdate` conditions. Empty filters fail closed unless the
  adapter read option `allowEmptyFilter: true` is passed.
- Sensitive fields use Mongoose `select: false`: user `password`,
  `verificationToken`, `verificationTokenLookup`, `resetPasswordToken`, and
  `resetPasswordTokenLookup`; refresh-token `token` and `successorToken`.
  Adapter reads strip them unless the caller opts in with
  `{ includeSensitive: true }` (core does this only where a secret or credential
  must be verified).
- A user's `password` is written only when the update contains a non-empty
  string. Empty strings, `null`, and `undefined` are dropped, and the schema's
  update pre-hooks also reject empty/null password updates, so an update cannot
  clear a password and bypass the local-account rule.
- `user.delete` and `refreshToken.delete` do not throw when no document
  matches.

### Schema tolerance

The adapters are written against `@cred-kit/core` types, not against a fixed
Mongoose schema:

- `user.create` and user update paths copy only the writable-field allowlist
  (`username`, `email`, `password`, profile fields, verification/reset token
  and send-window counters, provider ids, lockout/login fields) and use schema
  validation; host-added custom fields are not persisted through this adapter.
- `refreshToken.create`, `refreshToken.update`, and
  `refreshToken.findOneAndUpdate` use `strict: false` so contract fields missing
  from an older schema revision (for example token lookup ids) are still
  persisted.
- User and refresh-token reads use `strictQuery: false` so filters on those
  fields are not silently stripped.
- `Model<any>` is used intentionally: the concrete document type belongs to the
  host application's schema.
- Listing the user fields explicitly means new core user fields are only
  writable after they are added to the adapter allowlist and schema.

## Caveats and edge cases

These behaviors follow from the current implementation and are worth knowing
before relying on the adapters:

- Empty user/refresh-token/audit filters fail closed: `findOne`,
  `findOneAndUpdate`, `deleteMany`, `auditLogs.find`, `auditLogs.count`, and
  `auditLogs.deleteMany` throw unless the caller passes
  `{ allowEmptyFilter: true }`. `user.findOneByTwoConditions` still returns
  `null` when both conditions are empty.
- `user.update` and `refreshToken.update` are typed as returning a document, but
  can resolve to `null` in a concurrent-deletion race.
- `refreshToken.delete` matches on the `token` hash value, not on `id`.
- Sensitive fields are absent from returns unless `{ includeSensitive: true }`
  is passed on `findOne`/`findOneAndUpdate`. `create`/`update` do not return
  sensitive fields.
- `auditLogs.find`, `auditLogs.count`, and `auditLogs.deleteMany` accept only the
  `user` filter field (a string or `null`) and ignore/reject other fields. An
  empty filter requires `allowEmptyFilter: true`; `{ user: null }` targets
  anonymous entries and `{ user: id }` targets one user's logs (used during
  account deletion).
- `auditLogs.find` treats a limit of `0` as `1`, not as "all".
- `user` write validators and the update password pre-hook run on
  `create`/`update`/`findOneAndUpdate`; raw host model writes can still bypass
  adapter allowlists.
- Production TLS enforcement and fail-fast connection defaults apply only when
  `mongooseStorage` owns the connection via `uri`. Passing an existing
  `connection` skips them because the host already configured that connection.
- Existing host models under the `CredUser`/`CredRefreshToken`/`CredAuditLog`
  names cause `mongooseStorage` to throw unless they were registered by
  cred-kit (schema marker `credKitModel`) on that connection.
- `auditLogs.find` does not expose a document id; use `createdAt` and
  pagination offsets. The `_id` tie-breaker keeps ordering deterministic.
- Mongoose casts schema-typed paths (such as `user` ObjectIds) during queries;
  the adapters pass filter values through without their own casting layer.
  Malformed ObjectIds reject with Mongoose's cast error (except
  `auditLogs.find` filters, which are applied by Mongoose as well).
- `verificationTokenLookup`, `resetPasswordTokenLookup`, and the refresh-token
  `lookupId` are unique only for string values. Multiple documents may hold
  `null`.
- The `unverifiedExpiresAt` TTL index is partial on `isVerified: false`. A TTL
  monitor runs roughly every 60 seconds, so expiry is eventual, not exact.

## Error reference

| Error | Thrown when |
|---|---|
| `Error('mongooseStorage: "uri" or "connection" is required')` | Neither option is provided, or `uri` is empty/not a string. |
| `Error('mongooseStorage: "auditRetentionMs" must be a positive number')` | `auditRetentionMs` is non-finite or `<= 0`. |
| `Error('mongooseStorage: "uri" must be a valid MongoDB connection string')` | `uri` cannot be parsed as a URL. |
| `Error('mongooseStorage: "uri" must start with mongodb:// or mongodb+srv://')` | `uri` uses another scheme. |
| `Error('mongooseStorage: remote MongoDB connections must enable TLS ...')` | Production `mongodb://` URI targets a non-loopback host without TLS. |
| `Error('mongooseStorage: insecure TLS options ... are not allowed')` | `mongooseOptions` sets `tlsAllowInvalidCertificates`, `tlsAllowInvalidHostnames`, `tlsInsecure`, or `sslValidate: false`. |
| `Error('cred-kit: model "<name>" already exists on this connection with an incompatible schema; ...')` | A colliding host model lacks the matching `credKitModel` marker. |
| `Error('mongo-storage: <operation> requires a non-empty filter (pass allowEmptyFilter to opt in)')` | `findOne`, `findOneAndUpdate`, `deleteMany`, `auditLogs.find`, `auditLogs.count`, or `auditLogs.deleteMany` receives an empty/all-`undefined` filter without `allowEmptyFilter: true`. |
| `Error('mongo-storage: unsafe filter field "<field>"')` | A filter key starts with `$`, contains `.`, or contains NUL. |
| `Error('mongo-storage: unsupported filter value for "<field>"')` / `operator objects are not allowed` / `unsupported filter operator` / `invalid operand` | A filter value is not a scalar/Date, uses an operator where none is allowed, uses an operator outside `$gt`/`$gte`/`$lt`/`$lte`/`$ne`, or has a non-scalar operand. |
| `Error('mongo-storage: unsupported audit filter field "<field>"')` / `audit filter "user" must be a string or null` | Audit listing/count/deletion receives a field other than `user` or invalid `user` value. |
| `Error('Password is required for local accounts')` | A local user is saved without a password (pre-save hook), or an update sets an empty/non-string password (pre-update hook). |
| `DuplicateKeyError` | A unique index rejects `user.create`, `user.update`, `user.findOneAndUpdate`, `refreshToken.create`, `refreshToken.update`, or `refreshToken.findOneAndUpdate`. |
| `ValidationError` | Mongoose schema validation rejects a create/update (for example an invalid enum, invalid username, missing required field, or failed `runValidators`). |
| `TypeError('Expected a Mongoose document or a plain object')` | A mapper receives a non-object value. |
| `Error('Cannot map a user document without an _id')` | A user document without `_id` reaches the mapper. |

Mongoose cast errors (`Cast to ObjectId failed`) propagate unchanged for
malformed ids or user references.

## TypeScript and module format

- The package is ESM only: `"type": "module"` with `dist/index.mjs` and
  `dist/index.d.mts`. There is no `require` export condition.
- Types are shipped alongside the bundle; no `@types/*` package is needed.
- Relative imports inside the package use explicit `.js` extensions, which is
  required by `NodeNext` resolution.
- `MongooseStorageOptions` prevents supplying both `uri` and `connection` at
  compile time.

## Project structure

```text
packages/mongo-storage/
├── src/
│   ├── index.ts                     public entry point: mongooseStorage()
│   ├── adapters/
│   │   ├── user.adapter.ts          UserDatabaseAdapter
│   │   ├── refreshToken.adapter.ts  RefreshTokenDatabaseAdapter
│   │   ├── auditLog.adapter.ts      AuditDatabaseAdapter
│   │   └── conformance.test.ts      runs @cred-kit/adapter-conformance against the adapters
│   ├── helpers/
│   │   └── database.helper.ts       filter translation (id -> _id, drop undefined)
│   ├── models/
│   │   ├── model-names.ts           registered model name constants
│   │   ├── model.helper.ts          schema-marker check/reuse for connection models
│   │   ├── user.model.ts            CredUser schema + factory
│   │   ├── refresh-token.model.ts   CredRefreshToken schema + factory
│   │   └── audit-log.model.ts       CredAuditLog schema + factory
│   ├── types/
│   │   └── audit.types.ts           re-export of core's AUDIT_ACTIONS
│   └── __tests__/                   MongoDB memory-server harness
├── tsdown.config.ts                 ESM bundle + .d.mts declarations
├── tsconfig.json                    NodeNext compiler options
├── eslint.config.js                 lint rules and import boundaries
└── package.json
```

## Development

Run these from `packages/mongo-storage`, or from the repository root with
`pnpm --filter @cred-kit/mongo-storage <script>`.

| Command | Description |
|---|---|
| `pnpm build` | Bundles `src/index.ts` to `dist/` with declarations (`tsdown`). |
| `pnpm dev` | Rebuilds on change (`tsdown --watch`). |
| `pnpm typecheck` | `tsc --noEmit`. |
| `pnpm lint` | ESLint over the package. |
| `pnpm lint:fix` | ESLint with `--fix`. |
| `pnpm test` | Runs the Vitest suite once (`vitest run`). |
| `pnpm test:watch` | Runs Vitest in watch mode. |

The suite currently contains **228 tests across 10 files**. It uses
`mongodb-memory-server`, so the first run downloads a MongoDB binary. Files run
serially. The suite also runs `@cred-kit/adapter-conformance` against the bundled
adapters to prove they satisfy core's storage contract, including atomic
compare-and-set, query operators, duplicate-key translation, safe deletion,
schema-marker collision handling, production connection/TLS validation, user
write allowlists, audit retention, and the send-window/password-guard behavior.
The `prepack` script runs the build before packing/publishing so `dist/` matches `src/`.

## Design boundaries

The package owns database models and adapters only. `eslint.config.js` rejects
imports of HTTP, authentication-token, mail, and OAuth libraries, including
`express`, `passport`, `nodemailer`, `express-rate-limit`, `helmet`, `cors`,
`cookie-parser`, `jsonwebtoken`, and `bcryptjs`. Those concerns belong to
`@cred-kit/core` or the application layer.

## License

MIT
