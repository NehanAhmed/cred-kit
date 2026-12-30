<div align="center">

# @cred-kit/core

**Framework-agnostic, storage-agnostic authentication primitives for Node.js.**

Registration · email verification · password login · rotating refresh tokens · OAuth account linking · profiles · audit logs.

[![License: MIT](https://img.shields.io/badge/license-MIT-green)](https://github.com/NehanAhmed/cred-kit/blob/main/packages/core/package.json)
[![ESM only](https://img.shields.io/badge/modules-ESM%20only-f9a03c)](https://github.com/NehanAhmed/cred-kit/blob/main/packages/core/package.json)
[![Node.js](https://img.shields.io/badge/node-%3E%3D22-339933?logo=node.js&logoColor=white)](https://github.com/NehanAhmed/cred-kit/blob/main/packages/core/package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-6.x-3178C6?logo=typescript&logoColor=white)](https://github.com/NehanAhmed/cred-kit/blob/main/packages/core/package.json)
[![Tested with Vitest](https://img.shields.io/badge/tested%20with-Vitest-6E9F18?logo=vitest&logoColor=white)](https://github.com/NehanAhmed/cred-kit/blob/main/packages/core/vitest.config.ts)

</div>

`@cred-kit/core` contains cred-kit's authentication domain logic as plain TypeScript functions. It hands you the hard parts of authentication — password hashing, verified email flows, single-use tokens, refresh-token rotation with reuse detection, account lockout, OAuth account linking, profile mutations, and audit events — while leaving the HTTP layer, database, mail transport, and OAuth strategy entirely to you.

The package ships **no HTTP server, no database driver, no mailer, and no Passport strategy**. You implement two required storage adapter interfaces plus optional email and audit adapters and pass them into each service call. Core also ships in-memory and no-op adapter helpers for tests and local flows. There are no classes, singletons, or module-level mutable state, and core never reads `process.env`.

Runtime dependencies are only `bcryptjs`, `jsonwebtoken`, and `zod`.

---

## Contents

- [Features](#features)
- [Requirements](#requirements)
- [Installation](#installation)
- [How it works](#how-it-works)
- [Quick start](#quick-start)
- [Design principles](#design-principles)
- [Configuration](#configuration)
- [Adapter contracts](#adapter-contracts)
- [API reference](#api-reference)
  - [Auth services](#auth-services)
  - [OAuth services](#oauth-services)
  - [Profile services](#profile-services)
  - [Audit services](#audit-services)
  - [Helpers](#helpers)
  - [Email templates](#email-templates)
  - [Validators](#validators)
- [Error handling](#error-handling)
- [Security model](#security-model)
- [Limitations](#limitations)
- [Production checklist](#production-checklist)
- [Testing](#testing)
- [Project layout](#project-layout)
- [License](#license)

---

## Features

- **Registration and email verification** — bcrypt-hashed passwords, shared username/password policy enforcement, single-use verification tokens, resend with a per-account cooldown and hourly cap, and expiration/reclaim of unverified accounts. Registration gives a neutral outcome for existing active/verified accounts (no account enumeration, optional `sendAccountExists` notice), verification delivery runs off the request path and never throws `EMAIL_SEND_FAILED`, and replaying the same valid verification token is idempotent. `requireEmailVerification: false` creates accounts verified, and `localAuthEnabled: false` disables local register/login (`LOCAL_AUTH_DISABLED`, 403).
- **Password login** — login by email or username (both must resolve to the same account when supplied), password compared before revealing account state with a dummy hash for unknown, locked, expired-unverified, oversized, or mismatched accounts, generic `Invalid Credentials`, identifier hashes in audit logs, a best-effort new-login notification on first login/new IP, a best-effort lockout notification, and a 5-attempt / 15-minute account lockout.
- **Rotating refresh tokens** — opaque `lookupId.secret` tokens, bcrypt-hashed at rest, grouped into families, bound to `tokenVersion`, with atomic compare-and-set claim rotation, a short idempotent grace window for just-rotated tokens (`refreshRotationGraceMs`), and replay detection that revokes the whole family and sends a best-effort `sendSessionRevoked` notice.
- **Access tokens and session revocation** — HS256 JWTs with `tokenType: 'access'` and `tokenVersion` claims plus `iss`, `aud`, and random `jti` claims; password reset/change and explicit OAuth linking advance `tokenVersion`, revoking access and refresh tokens.
- **Password reset** — one canonical anti-enumeration response, 1-hour single-use tokens, direct client links with the token in the URL fragment, send cooldown and hourly cap, token material generated for every request, asynchronous best-effort delivery with rollback, atomic consumption, and revocation of every refresh token before the password changes.
- **Explicit OAuth account linking** — Google and GitHub identities are linked only by an authenticated user through `linkOAuthAccount`; no implicit email linking, local `provider` preserved, and the owner is notified. New OAuth accounts require a provider-verified, non-synthetic email. `oauthCallback` reloads the stored identity and returns `PublicUser`.
- **Profile management** — read, partial update (with username policy enforcement), password change (with policy and notifications), and re-authenticated account deletion (current password for local accounts, explicit `confirm: true` for social accounts), with password and token material always stripped from returned `PublicUser` values. Deletion deletes audit logs best-effort, writes an anonymized tombstone, and sends an optional notification.
- **Storage adapter contract** — user/refresh adapters declare required `capabilities` and core validates their shape at entry; adapters fail closed on empty filters, restrict query operators, omit sensitive fields unless `includeSensitive: true` is requested, and expose `AdapterReadOptions` (`includeSensitive`, `allowEmptyFilter`). `@cred-kit/adapter-conformance` provides executable semantics checks. Audit adapters implement `deleteMany` for account deletion.
- **Built-in test adapters** — `createInMemoryDatabase()` returns contract-conforming in-memory `{ user, refreshToken, audit, clear() }` adapters, and `createNoopEmailAdapter()` implements every email method as a no-op.
- **Audit logging** — structured events for every auth and security action, written fire-and-forget through a bounded per-adapter queue with redacted/capped metadata, configurable retention, and request-id attribution.
- **Security notifications** — optional best-effort email hooks for new login, password change, password-reset completion, OAuth linking, account deletion, existing-account registration attempts, lockouts, and refresh-token reuse revocation.
- **Validators plus service policy** — Zod 4 schemas exported for your HTTP layer (including `deleteAccountSchema`); services also enforce username and password policy directly.
- **Typed boundaries** — storage records use `User`; every public service returns `PublicUser` (password/token secrets never cross the boundary).
- **Fully injectable** — every dependency arrives as an argument, so the entire package is testable with in-memory fakes.
- **Hardened configuration** — every tunable is validated strictly (unknown keys, explicit `undefined`, out-of-range bounds, duration format) at service entry.

---

## Requirements

| Requirement | Details |
|---|---|
| Node.js | **22 or newer** (`engines.node: ">=22"`) |
| Module system | **ESM only** — `dist/index.mjs` with `dist/index.d.mts` types. There is no CommonJS build. |
| TypeScript | Built with TypeScript 6. Declarations (`.d.mts`) are bundled; use `NodeNext` or `bundler` module resolution. |
| Runtime peers | None. `bcryptjs`, `jsonwebtoken`, and `zod` are regular dependencies. |

CommonJS applications can load the package with dynamic `import()`.

---

## Installation

```bash
npm install @cred-kit/core
# or
pnpm add @cred-kit/core
# or
yarn add @cred-kit/core
```

Then implement the [adapter contracts](#adapter-contracts) for your storage, mail provider, and (optionally) audit store.

---

## How it works

Core owns the *rules*; your application owns the *edges*.

```text
┌─────────────────────────────────────────────┐
│ Your HTTP layer                             │
│ Express / Fastify / Hono / serverless       │
│                                             │
│ • parses and validates the request body     │
│ • authenticates the caller for profile APIs │
│ • maps AuthError to a response              │
│ • sets cookies / headers if it wants to     │
└──────────────────────┬──────────────────────┘
                       │ calls
                       ▼
┌─────────────────────────────────────────────┐
│ @cred-kit/core                                  │
│                                             │
│ register        verifyEmail    resend      │
│ login           logout         refresh     │
│ forgot/reset    findOrCreateOAuthUser       │
│ linkOAuthAccount               oauthCallback│
│ get/updateProfile  updatePassword           │
│ deleteAccount      getAuditLogs             │
└───────┬──────────────────────┬──────────────┘
        │                      │
        ▼                      ▼
  UserDatabaseAdapter     EmailAdapter
  RefreshTokenDatabase    AuditDatabaseAdapter
  Adapter                 (optional)
```

Every call follows the same idea: **input**, **dependencies**, sometimes **config**, sometimes **request context**. The service performs the domain operation and either returns a typed result or throws an `AuthError` with a stable code and an HTTP-friendly status.

Core does not:

- read environment variables,
- open database connections,
- send network requests directly,
- set cookies or headers,
- apply rate limits,
- run your HTTP schema validation automatically (though services enforce username/password policy),
- know which framework you use.

---

## Quick start

The example below is Express-style pseudocode; the adapter objects are your implementations.

```ts
import {
  AuthError,
  login,
  loginSchema,
  logout,
  refresh,
  register,
  registerSchema,
} from '@cred-kit/core';
import {
  auditDatabase,
  email,
  refreshTokenDatabase,
  userDatabase,
} from './adapters.js';

const JWT_SECRET = process.env.JWT_SECRET;

if (!JWT_SECRET || JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET must be at least 32 characters');
}

// POST /auth/register
app.post('/auth/register', async (req, res, next) => {
  try {
    const input = registerSchema.parse(req.body);

    await register(
      input,
      { userDatabase, email, auditDatabase },
      {
        ip: req.ip,
        userAgent: req.get('user-agent') ?? undefined,
        requestId: req.get('x-request-id') ?? undefined,
      },
    );

    res.status(201).json({
      success: true,
      message: 'If the details are valid, a verification email has been sent.'
    });
  } catch (error) {
    next(error);
  }
});

// POST /auth/login
app.post('/auth/login', async (req, res, next) => {
  try {
    const input = loginSchema.parse(req.body);

    const result = await login(
      input,
      { userDatabase, refreshTokenDatabase, auditDatabase },
      { jwtSecret: JWT_SECRET },
      {
        ip: req.ip,
        userAgent: req.get('user-agent') ?? undefined,
        requestId: req.get('x-request-id') ?? undefined,
      },
    );

    // result: { accessToken, refreshToken, user }
    // Cookie placement is a transport decision that core intentionally leaves to you.
    res.json(result);
  } catch (error) {
    next(error);
  }
});

// POST /auth/refresh — read the refresh token from wherever you stored it.
app.post('/auth/refresh', async (req, res, next) => {
  try {
    const result = await refresh(
      { rawToken: req.cookies?.refreshToken ?? '' },
      { userDatabase, refreshTokenDatabase, auditDatabase },
      { jwtSecret: JWT_SECRET },
    );

    res.json(result);
  } catch (error) {
    next(error);
  }
});

// POST /auth/logout
app.post('/auth/logout', async (req, res, next) => {
  try {
    await logout(
      {
        rawToken: req.cookies?.refreshToken ?? '',
        ip: req.ip,
        userAgent: req.get('user-agent') ?? undefined,
        requestId: req.get('x-request-id') ?? undefined,
      },
      { refreshTokenDatabase, auditDatabase },
    );

    res.status(204).end();
  } catch (error) {
    next(error);
  }
});
```

Map errors once, at the edge:

```ts
app.use((error, _req, res, _next) => {
  if (error instanceof AuthError) {
    return res.status(error.statusCode).json({
      success: false,
      code: error.code,
      message: error.message,
      metadata: error.metadata,
    });
  }

  return res.status(500).json({ success: false, code: 'INTERNAL_ERROR' });
});
```

> `JWT_SECRET` is required by `login`, `refresh`, and `oauthCallback`. It must be a non-empty string of **at least 32 characters**; access-token signing throws before issuing a token if it is not. Every service's `email` dependency is optional: without an adapter, verification/reset mail is skipped and notifications are no-ops, while token issuance and state changes still proceed.

---

## Design principles

1. **Dependencies are explicit.** Every service receives `deps`; nothing is imported from a global container or configured at module load time.
2. **Storage stays behind the adapter boundary.** Core never inspects driver error codes. Adapters declare their `capabilities` and translate native uniqueness violations into `DuplicateKeyError`.
3. **The host owns policy and transport.** Cookies, CSRF, OAuth state, rate limiting, and request validation belong to your application.
4. **Token consumption is atomic.** Single-use guarantees depend on `findOneAndUpdate` being an atomic compare-and-set in your storage.
5. **Audit failures are isolated.** Audit writes are fire-and-forget and are swallowed on failure; they never change the result of the operation being audited.
6. **No hidden state.** There is no in-memory session store, cache, or configuration singleton.

---

## Configuration

All tunable constants live in `CredConfig`. Every service that accepts a config merges your partial overrides over `defaultConfig` with `resolveConfig`; you never need to supply the full object.

```ts
import { defaultConfig, resolveConfig, type CredConfig } from '@cred-kit/core';

defaultConfig;
// {
//   accessTokenExpiry: '15m',
//   refreshTokenTtlMs: 604800000,
//   tokenHashRounds: 10,
//   passwordHashRounds: 10,
//   lockoutThreshold: 5,
//   lockoutDurationMs: 900000,
//   verificationTokenTtlMs: 86400000,
//   resetTokenTtlMs: 3600000,
//   auditMaxLimit: 100,
//   auditDefaultLimit: 20,
//   auditMaxPage: 100,
//   auditRetentionMs: 7776000000,
//   verificationResendCooldownMs: 60000,
//   verificationMaxSendsPerHour: 5,
//   passwordResetCooldownMs: 60000,
//   passwordResetMaxSendsPerHour: 5,
//   unverifiedAccountTtlMs: 604800000,
//   passwordResetPageUrl: undefined,
//   jwtIssuer: 'cred-kit',
//   jwtAudience: 'cred-kit',
//   refreshRotationGraceMs: 10000,
//   requireEmailVerification: true,
//   localAuthEnabled: true,
// }

const config = resolveConfig({ lockoutThreshold: 8 });
```

Overrides are validated strictly: the value must be an object, unknown keys throw `cred-kit: unknown config option "<key>"`, explicit `undefined` values (including `passwordResetPageUrl: undefined`) throw `cred-kit: config override "<key>" cannot be undefined` (the `jwtSecret` key is ignored here and validated separately), and every field must be in bounds or the error is `cred-kit: invalid config "<field>": ...`.

| Key | Default | Description |
|---|---:|---|
| `accessTokenExpiry` | `'15m'` | `jsonwebtoken` `expiresIn` value for access tokens. |
| `refreshTokenTtlMs` | `604800000` | Refresh-token lifetime in milliseconds (7 days). |
| `tokenHashRounds` | `10` | bcrypt rounds for refresh, verification, and reset token secrets. |
| `passwordHashRounds` | `10` | bcrypt rounds for user passwords. |
| `lockoutThreshold` | `5` | Consecutive failed logins before the account locks. |
| `lockoutDurationMs` | `900000` | Lock duration in milliseconds (15 minutes). |
| `verificationTokenTtlMs` | `86400000` | Email-verification token lifetime (24 hours). |
| `resetTokenTtlMs` | `3600000` | Password-reset token lifetime (1 hour). |
| `auditMaxLimit` | `100` | Maximum accepted audit-log page size. |
| `auditDefaultLimit` | `20` | Default audit-log page size. |
| `auditMaxPage` | `100` | Maximum accepted 1-based audit-log page number (bounds skip). |
| `auditRetentionMs` | `7776000000` | Audit-log retention (90 days); forwarded to the Mongo audit TTL by Express. |
| `verificationResendCooldownMs` | `60000` | Minimum delay between verification emails for the same account (1 minute). |
| `verificationMaxSendsPerHour` | `5` | Maximum verification emails per rolling hour per account. |
| `passwordResetCooldownMs` | `60000` | Minimum delay between password-reset emails for the same account (1 minute). |
| `passwordResetMaxSendsPerHour` | `5` | Maximum password-reset emails per rolling hour per account. |
| `unverifiedAccountTtlMs` | `604800000` | How long an unverified account is retained before it becomes reclaimable (7 days). |
| `passwordResetPageUrl` | `undefined` | Absolute HTTP(S) client reset-page URL; required by `forgotPassword` (for example `https://app.example.com/reset-password`). Tokens are appended as `#token=...`. |
| `jwtIssuer` | `'cred-kit'` | Expected and issued `iss` claim on access tokens; non-empty, max 512 chars. |
| `jwtAudience` | `'cred-kit'` | Expected and issued `aud` claim on access tokens; non-empty, max 512 chars. |
| `refreshRotationGraceMs` | `10000` | Idempotency window for a just-rotated refresh token (`0`–300000 ms; `0` disables). |
| `requireEmailVerification` | `true` | Require email verification before local login; `false` creates verified accounts and skips the unverified gate. |
| `localAuthEnabled` | `true` | Allow local registration and login; `false` makes both throw `LOCAL_AUTH_DISABLED` (403). |

Validation bounds include: `accessTokenExpiry` as a duration such as `15m`/`1h`/`7d` (positive, ≤ 365 days); `refreshTokenTtlMs`, `verificationTokenTtlMs`, `unverifiedAccountTtlMs` in `1`–`365 days`; `resetTokenTtlMs` in `1`–`30 days`; `tokenHashRounds` `8`–`15`; `passwordHashRounds` `10`–`15`; `lockoutThreshold` `1`–`1000`; `lockoutDurationMs` `1000`–`30 days`; audit limits (`auditDefaultLimit ≤ auditMaxLimit`, max page `1`–`100000`, retention `1000`–`10 years`); cooldowns `0`–`1 day`; sends-per-hour `1`–`1000`.

Config parameter positions vary by service — see the exact signatures in the [API reference](#api-reference).

---

## Adapter contracts

Import the interfaces and error type from the package root. A complete reference implementation of all four adapters lives in [`src/__tests__/fakes.ts`](https://github.com/NehanAhmed/cred-kit/blob/main/packages/core/src/__tests__/fakes.ts).

Every user and refresh-token storage adapter must declare the required capability descriptor:

```ts
const capabilities = {
  contractVersion: 1,
  atomicCompareAndSet: true,
  uniqueConstraints: true,
  queryOperators: true,
} as const;
```

Core exports `REQUIRED_ADAPTER_CAPABILITIES`, `assertUserAdapterContract`, and `assertRefreshTokenAdapterContract`. Service calls assert the declared capabilities and required methods before doing work, so a malformed adapter fails fast. The declarations are promises; [`@cred-kit/adapter-conformance`](../adapter-conformance) supplies executable checks that prove the semantics against your backend.

### Shared read/filter semantics

Every user/refresh-token read method accepts optional `AdapterReadOptions`:

```ts
interface AdapterReadOptions {
  /** Return secret fields (password, verification/reset token hashes, refresh token/successor) omitted by default. */
  includeSensitive?: boolean;
  /** Allow an empty (no identity/equality fields) filter; adapters fail closed by default. */
  allowEmptyFilter?: boolean;
}
```

- Filters are validated: keys beginning with `$` or containing `.`/NUL are rejected; values must be scalars/`Date`s, or (only when `capabilities.queryOperators` is declared) the whitelisted comparison operators `$gt`, `$gte`, `$lt`, `$lte`, `$ne`.
- Empty filters fail closed (error) unless the caller passes `{ allowEmptyFilter: true }`.
- Reads omit sensitive fields (`password`, verification/reset token hashes and lookups, refresh-token `token`/`successorToken`) unless `{ includeSensitive: true }` is passed. Core passes it internally where verification/login/rotation needs the secret; never expose those fields from your own endpoints.

### `UserDatabaseAdapter`

```ts
interface UserDatabaseAdapter {
  readonly capabilities: AdapterCapabilities;
  findOne(filter: Partial<User>, options?: AdapterReadOptions): Promise<User | null>;
  create(user: CreateUserInput): Promise<User>;
  delete(id: string): Promise<void>;
  update(id: string, updates: Partial<User>): Promise<User>;
  findOneByTwoConditions(
    filter1: Partial<User>,
    filter2: Partial<User>,
  ): Promise<User | null>;
  incrementLoginAttempts(id: string): Promise<number>;
  findOneAndUpdate(
    condition: UserQuery,
    updates: Partial<User>,
    options?: AdapterReadOptions,
  ): Promise<User | null>;
}
```

Contract requirements:

- **Declare `capabilities`.** `contractVersion: 1`, `atomicCompareAndSet: true`, `uniqueConstraints: true`, and `queryOperators: true` are required.
- **`findOneAndUpdate` must be atomic.** It is the compare-and-set used to consume verification and reset tokens, reclaim expired unverified accounts, advance `tokenVersion`, and arm lockouts. It must return the updated user or `null` when nothing matches, and a no-match **must not throw**.
- **`UserQuery` supports comparison operators.** `$gt`, `$gte`, `$lt`, `$lte`, and `$ne` are valid on any `User` field, for example `{ verificationTokenExpires: { $gt: new Date() } }`.
- **`findOneByTwoConditions` is an OR lookup.** Login passes `{ username }` and `{ email }` and expects the first user matching *either* filter. Undefined filter values must be ignored rather than matched.
- **`incrementLoginAttempts` returns the new attempt count.**
- **Uniqueness violations must be translated.** Catch your driver's native duplicate-key error (e.g. MongoDB `11000`) on `create`, `update`, and `findOneAndUpdate` and throw `DuplicateKeyError` (optionally with the field name). Never let driver-specific errors escape into core.
- **`create` must return the stored user.** `register` uses the returned `id` for audit and resend handling.
- **Sensitive omission is required.** Returned `User` records must omit sensitive fields unless `options?.includeSensitive === true`; writes must apply an explicit writable-field allowlist so callers cannot patch arbitrary stored fields.

### `RefreshTokenDatabaseAdapter`

```ts
interface RefreshTokenDatabaseAdapter {
  readonly capabilities: AdapterCapabilities;
  findOne(
    filter: Partial<RefreshToken>,
    options?: AdapterReadOptions,
  ): Promise<RefreshToken | null>;
  create(token: RefreshToken): Promise<RefreshToken>;
  delete(token: string): Promise<void>;
  update(id: string, updates: Partial<RefreshToken>): Promise<RefreshToken>;
  findOneAndUpdate(
    condition: Partial<RefreshToken>,
    updation: Partial<RefreshToken>,
    options?: AdapterReadOptions,
  ): Promise<RefreshToken | null>;
  deleteMany(filter: Partial<RefreshToken>, options?: AdapterReadOptions): Promise<void>;
}
```

Contract requirements:

- **Declare the same required `capabilities` descriptor.**
- **`findOneAndUpdate` must be atomic.** Rotation claims a token with `{ lookupId, consumed: false } → { consumed: true }`; only one concurrent caller may win. A no-match must return `null`, not throw.
- **`findOne` is used with `{ lookupId }`.** Enforce a unique constraint on `lookupId` (partial where legacy records lack one) and on `token`.
- **`deleteMany` is used with `{ family, user }` and `{ user }`.** It revokes a whole family (`logout`, refresh replay detection) and every token for a user (`resetPassword`, `updatePassword`, `deleteAccount`, `linkOAuthAccount`). Empty filters fail closed unless `{ allowEmptyFilter: true }` is passed; it must never delete all tokens by accident.
- **Uniqueness violations on `create`/`update`/`findOneAndUpdate` must become `DuplicateKeyError`.**
- **`delete` receives the stored token hash**, not the raw token. This is the value held in the record's `token` field.
- Records include `tokenVersion`, matching the user's `tokenVersion` when issued; refresh rejects missing, non-integer, or mismatched versions and revokes the family. Rotation also writes a `rotatedAt` timestamp and an encrypted `successorToken` for the grace window; reads used by rotation request `{ includeSensitive: true }`.
- Records need an `id` if you implement the adapter's `update(id, …)` method; core's `RefreshToken` type describes the domain fields (`lookupId`, `token`, `user`, `family`, `expiresAt`, `consumed`, `rotatedAt`, `successorToken`, `tokenVersion`).

### `EmailAdapter`

```ts
interface EmailAdapter {
  sendEmailVerification(
    email: string,
    rawToken: string,
    options?: EmailSendOptions,
  ): Promise<void>;
  sendPasswordReset(
    email: string,
    resetUrl: string,
    options?: EmailSendOptions,
  ): Promise<void>;
  sendOAuthAccountLinked?(email: string, provider: 'google' | 'github'): Promise<void>;
  sendPasswordChanged?(email: string, options?: EmailSendOptions): Promise<void>;
  sendPasswordResetCompleted?(email: string, options?: EmailSendOptions): Promise<void>;
  sendAccountDeleted?(email: string, options?: EmailSendOptions): Promise<void>;
  sendNewLogin?(
    email: string,
    details: NewLoginDetails,
    options?: EmailSendOptions,
  ): Promise<void>;
  sendAccountExists?(email: string, options?: EmailSendOptions): Promise<void>;
  sendAccountLocked?(
    email: string,
    details: { lockoutUntil: Date },
    options?: EmailSendOptions,
  ): Promise<void>;
  sendSessionRevoked?(email: string, options?: EmailSendOptions): Promise<void>;
}

interface EmailSendOptions { idempotencyKey?: string }
interface NewLoginDetails { ip?: string | null; userAgent?: string | null }
```

`sendEmailVerification` receives the **raw** verification token and builds the verification link. `sendPasswordReset` receives the already-built absolute reset URL from core, including the token in `#token=...`; preserve the fragment and do not move the token into a path or query string. All other methods are optional security notifications; core sends them best-effort and failures are swallowed/logged so notification delivery cannot undo a completed action. They cover: OAuth link (`sendOAuthAccountLinked`, no options argument), password change, password-reset completion, account deletion, new login/first IP, registration against an existing account (`sendAccountExists`, neutral notice), account lockout (`sendAccountLocked` with `{ lockoutUntil }`), and session revocation after refresh-token reuse (`sendSessionRevoked`). Core passes `{ idempotencyKey: `${requestId}:${operation}` }` whenever a request id is present. Core exports minimal HTML bodies in [email templates](#email-templates) if you want consistent markup.

### `AuditDatabaseAdapter` (optional)

```ts
interface AuditDatabaseAdapter {
  create(audit: Partial<AuditLogInterface>): Promise<AuditLogInterface>;
  find(
    filter: AuditLogFilter,
    options: { skip: number; limit: number },
  ): Promise<AuditLogInterface[]>;
  count(filter: AuditLogFilter): Promise<number>;
  deleteMany(filter: AuditLogFilter): Promise<void>;
}
```

Contract requirements:

- **`find` returns newest first** and honors `skip` and `limit`.
- **`count` returns the number of logs matching the filter.**
- **`deleteMany({ user })` deletes all logs for that user.** It is used best-effort during account deletion; reject an empty filter or unsupported filter fields rather than deleting unrelated logs. The `user` filter value must be a string or `null` (account-deletion tombstones use `user: null`).
- **`create` may fail.** Core queues writes sequentially per adapter through a bounded queue (`MAX_AUDIT_QUEUE_SIZE = 1000` pending events). A full queue drops events and increments `getAuditQueueStats()` counters; failures are logged with sanitized error details, so an audit outage cannot break authentication.
- If you omit `auditDatabase` from a service's dependencies, audit writes become no-ops and every other behavior stays the same.
- Inputs are sanitized before `create`: metadata keys matching passwords/tokens/secrets/authorization/cookies/sessions/API keys/credentials are dropped, strings are capped at 256 chars, depth at 5, keys at 50, array items at 20; IP is capped at 64 chars, user-agent at 256, request id at 128. `metadata` is null if not a plain object and prototype-pollution keys are dropped.

### Error translation

```ts
import { DuplicateKeyError } from '@cred-kit/core';

try {
  return await model.create(document);
} catch (error: any) {
  if (error?.code === 11000) {
    throw new DuplicateKeyError(Object.keys(error.keyPattern ?? {})[0]);
  }
  throw error;
}
```

`DuplicateKeyError` is the only storage-specific concern core knows about, and only as a neutral class.

### Built-in test adapters

Core exports two helpers for tests, prototypes, and local flows:

```ts
import { createInMemoryDatabase, createNoopEmailAdapter } from '@cred-kit/core';

const db = createInMemoryDatabase();
// db.user, db.refreshToken, db.audit satisfy the adapter contracts above; db.clear() resets all three.

const email = createNoopEmailAdapter();
// Implements sendEmailVerification, sendPasswordReset, and all eight optional notifications as no-ops.
```

The in-memory adapters mimic the bundled storage contract: they enforce filter key/value rules and fail-closed empty filters (with `allowEmptyFilter`), omit sensitive fields unless `includeSensitive: true`, apply write allowlists, and throw `DuplicateKeyError` on uniqueness violations.

---

## API reference

All services are exported from the package root. `context` means `{ ip?: string; userAgent?: string; requestId?: string }` unless noted otherwise. Optional `logger?: AuditErrorLogger` on service deps receives sanitized audit/notification errors. The exact signature order is shown for every function because config, context, and deps are not in a single universal order.

### Auth services

#### `register`

```ts
register(
  input: RegisterRequest,
  deps: {
    userDatabase: UserDatabaseAdapter;
    email?: EmailAdapter;
    auditDatabase?: AuditDatabaseAdapter;
  },
  context?: { ip?: string; userAgent?: string; requestId?: string },
  config?: Partial<CredConfig>,
): Promise<void>
```

`RegisterRequest` is `{ username, email, password, bio?, phoneNumber?, gender? }`.

What happens:

1. If `localAuthEnabled` is `false`, throws `LOCAL_AUTH_DISABLED` (403). Username and password are validated in-service. Usernames are NFKC-normalized/trimmed/lowercased, `[a-z0-9_.-]{3,30}`, and must not be in `RESERVED_USERNAMES` (`INVALID_USERNAME`, 400). Passwords are NFKC-normalized, 8–72 chars and bytes, require an uppercase letter and a digit, and reject common passwords (`INVALID_PASSWORD`, 400). Invalid email/profile fields throw `INVALID_EMAIL`/`INVALID_PROFILE` (400).
2. The email is trimmed and lowercased. Username and email lookups run in parallel.
3. **Neutral duplicate handling.** If an existing active/verified account or active unverified account matches, registration does comparable bcrypt/token work, audits a failure with hashed identifiers, sends a best-effort `sendAccountExists` notice when implemented, and returns normally (no `USER_EXISTS`). Concurrent uniqueness races translated to `DuplicateKeyError` take the same neutral path. This keeps registration non-enumerating.
4. If the only existing record is an unverified account whose `unverifiedExpiresAt` has passed, it is reclaimed in one atomic `findOneAndUpdate` (matching the id, username, email, `isVerified: false`, and expiry), replacing its credentials/verification state, resetting send counters and token state, and resetting `tokenVersion` to `0`. A lost reclaim race takes the neutral path.
5. The password is hashed with `passwordHashRounds`. A verification token is generated (public 16-byte lookup id, 32-byte secret, bcrypt hash of the secret; raw token `lookupId.secret`). When `requireEmailVerification` is `false`, verification fields are nulled, `isVerified` is set to `true` immediately, and no verification mail is sent.
6. When verification is required, the user is created with the token hash, lookup id, `verificationTokenExpires` (`verificationTokenTtlMs`, 24 hours by default), `verificationSentAt: now`, `verificationSendCount: 1`, `verificationSendWindowAt: now`, and `unverifiedExpiresAt` (`unverifiedAccountTtlMs`, 7 days by default).
7. When verification is required and `email` is present, `email.sendEmailVerification(..., options)` is scheduled off the request path (not awaited). If delivery rejects, the pending user is kept, `verificationSentAt` and send counters/window are cleared best-effort so an immediate resend is allowed, and a failure is audited. Registration still resolves; it never throws `EMAIL_SEND_FAILED`. Without an email adapter, no verification mail is sent but the pending account is still created.
8. Successful registrations and neutral duplicate outcomes are audited.

Returns nothing. With the default `requireEmailVerification: true`, the user must verify their email before password login succeeds.

#### `verifyEmail`

```ts
verifyEmail(
  token: string,
  deps: {
    userDatabase: UserDatabaseAdapter;
    auditDatabase?: AuditDatabaseAdapter;
  },
  context?: { ip?: string; userAgent?: string },
): Promise<{ isVerified: true }>
```

The token's lookup id finds the user; the secret is checked against the stored bcrypt hash and the expiry deadline. Consumption and `isVerified: true` are applied in one conditional atomic update that clears `verificationTokenExpires`, `verificationSentAt`, and `unverifiedExpiresAt` while retaining the token hash/lookup so link-scanner replays of the same valid token on an already-verified account succeed idempotently (`{ isVerified: true }`). Unknown, malformed, expired, and different tokens throw `INVALID_TOKEN` (400).

#### `resendVerification`

```ts
resendVerification(
  input: { email: string },
  deps: {
    userDatabase: UserDatabaseAdapter;
    email?: EmailAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    logger?: AuditErrorLogger;
  },
  context?: { ip?: string; userAgent?: string; requestId?: string },
  config?: Partial<CredConfig>,
): Promise<void>
```

This service is a silent no-op for unknown, verified, non-local, expired-unverified, cooldown-limited (`verificationResendCooldownMs`, 1 minute), and hourly-cap-limited (`verificationMaxSendsPerHour`, 5) accounts. Otherwise it generates a fresh verification token and atomically rotates it with a compare-and-set on `{ id, isVerified: false, verificationSentAt: previousValue }`, setting `verificationSentAt: now`, updating `verificationSendCount`/`verificationSendWindowAt`, extending `unverifiedExpiresAt`, and replacing the token and expiry. Losing a concurrent resend race is also a silent no-op.

If the email send fails, the rotated token remains and the failure is audited, but the error is swallowed so resend cannot be used to probe account state. Callers should respond with a generic message regardless of outcome.

#### `login`

```ts
login(
  input: LoginRequest,
  deps: {
    userDatabase: UserDatabaseAdapter;
    refreshTokenDatabase: RefreshTokenDatabaseAdapter;
    email?: EmailAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    logger?: AuditErrorLogger;
  },
  config: { jwtSecret: string } & Partial<CredConfig>,
  context?: { ip?: string; userAgent?: string; requestId?: string },
): Promise<{
  accessToken: string;
  refreshToken: string;
  user: PublicUser;
}>
```

`LoginRequest` requires `password` and at least one of `email` or `username`.

Checks run in this order:

0. If `localAuthEnabled` is `false`, throws `LOCAL_AUTH_DISABLED` (403).
1. Load the candidate by username or email. When both are supplied, both lookups must resolve to the same account or the candidate is treated as missing. Determine whether the lock is active or an unverified account has passed `unverifiedExpiresAt`.
2. Compare the supplied password against the stored hash, or against a cached dummy bcrypt hash when the user is missing, locked, expired-unverified, mismatched, or the password exceeds the 72-char/byte limit. This keeps the bcrypt cost path consistent and avoids treating account state as a password oracle.
3. Unknown, locked, and expired-unverified accounts all throw `INVALID_CREDENTIALS` (401) at this point.
4. A wrong password increments `loginAttempts`; at `lockoutThreshold` the account is locked for `lockoutDurationMs` and a best-effort `sendAccountLocked` notification is sent when the adapter implements it. Core only arms the lock when it is inactive, so repeated failures cannot extend an existing lock indefinitely. The error is `INVALID_CREDENTIALS` (401). Failure audits include an `identifierHash`.
5. After a valid password, a non-local provider throws `INVALID_LOGIN_METHOD` (400), and an unverified account throws `EMAIL_NOT_VERIFIED` (401) only while `requireEmailVerification` is `true`.

On success, core clears `loginAttempts` and `lockoutUntil`, records `lastLogin` and `lastIp`, signs a 15-minute HS256 access token with `{ id, email, username, tokenType: 'access', tokenVersion, iss, aud, jti }`, creates a fresh refresh-token family carrying the user's `tokenVersion`, and returns the tokens plus a `PublicUser` projection (no password, token hashes/lookups, lockout counters, or reset/verification state). On the first login or a new IP, a best-effort `sendNewLogin` notification is sent when the adapter implements it, and `email` is optional.

#### `logout`

```ts
logout(
  context: {
    rawToken: string;
    ip?: string;
    userAgent?: string;
  },
  deps: {
    refreshTokenDatabase: RefreshTokenDatabaseAdapter;
    auditDatabase?: AuditDatabaseAdapter;
  },
): Promise<void>
```

Logout is idempotent and requires only the refresh token — it does not need an access token or `userId`. When a token is present, core parses its lookup id, loads the record, verifies the bcrypt hash, and deletes the whole `{ family, user }` set so a concurrent rotation cannot leave a live successor. A missing, malformed, or unknown token is a silent no-op. The event is audited as a successful logout either way; unknown tokens are audited with a null user.

#### `refresh`

```ts
refresh(
  context: {
    rawToken: string;
    ip?: string;
    userAgent?: string;
  },
  deps: {
    refreshTokenDatabase: RefreshTokenDatabaseAdapter;
    userDatabase: UserDatabaseAdapter;
    email?: EmailAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    logger?: AuditErrorLogger;
  },
  config: { jwtSecret: string } & Partial<CredConfig>,
): Promise<{ accessToken: string; refreshToken: string }>
```

Rotation algorithm:

1. An empty token throws `MISSING_TOKEN` (401).
2. The lookup id finds the record (with `{ includeSensitive: true }`) and the raw secret is verified against the stored bcrypt hash. A malformed token, unknown record, or hash mismatch throws `REFRESH_TOKEN_NOT_FOUND` (401).
3. The record is atomically claimed with `{ lookupId, consumed: false } → { consumed: true, rotatedAt: now, successorToken: <encrypted successor> }`.
4. If the claim misses but the record now exists:
   - If it was rotated within `refreshRotationGraceMs` (default 10 seconds; `0` disables) and carries an encrypted `successorToken`, the call is treated as an idempotent retry from another tab/request: it validates expiry, user presence, and `tokenVersion` just like a normal rotation, audits success, and returns a fresh access token plus the same successor refresh token instead of revoking the family.
   - Otherwise the token is treated as replayed: **delete the entire `{ family, user }` set**, send a best-effort `sendSessionRevoked` notice when the adapter supports it, and throw `REFRESH_TOKEN_REUSE_DETECTED` (401).
   - If the record no longer exists, throw `REFRESH_TOKEN_NOT_FOUND` (401).
5. An expired token throws `REFRESH_TOKEN_EXPIRED` (401). Note that the claim happens before this check, so an expired token is consumed by the attempt.
6. The owning user is loaded; if missing, the family is deleted best-effort and `UNEXPECTED_ERROR_OCCURRED` (500) is thrown.
7. The claimed record's `tokenVersion` must be an integer equal to the user's `tokenVersion`. A missing, non-integer, or mismatched version deletes the family best-effort and throws `REFRESH_TOKEN_NOT_FOUND` (401).
8. A successor is created in the **same family** with a fresh 7-day lifetime and the user's `tokenVersion`, and a new access token is signed with that version.
9. The predecessor is re-read. If a concurrent replay revoked the family between issuing the successor and this check, the successor is deleted and `REFRESH_TOKEN_REUSE_DETECTED` is thrown.

Returns only the new token pair.

#### `forgotPassword`

```ts
forgotPassword(
  input: { email: string },
  deps: {
    userDatabase: UserDatabaseAdapter;
    email?: EmailAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    logger?: AuditErrorLogger;
  },
  context?: { ip?: string; userAgent?: string; requestId?: string },
  config?: Partial<CredConfig>,
): Promise<{ message: string }>
```

This endpoint is intentionally non-enumerating:

- A blank email returns immediately.
- An unknown email returns the same generic message after a failure audit.
- A non-local (OAuth) account also returns the generic message after a failure audit.
- A local account within cooldown (`passwordResetCooldownMs`, 1 minute) and the hourly cap (`passwordResetMaxSendsPerHour`, 5) gets a new reset token (bcrypt-hashed secret, lookup id, 1-hour expiry) and send counters/window, and is then sent the reset URL asynchronously.
- Token material (bcrypt hash) is generated for **every** non-blank request, including unknown/social/cooldown/capped accounts, so those branches incur the same hashing cost as eligible accounts. `passwordResetPageUrl` is validated before branching as well.

`passwordResetPageUrl` must be configured (it has no default in core) and must be an absolute `http`/`https` URL with no query/fragment restriction in core beyond URL parsing; `forgotPassword` builds the reset URL with `#token=...`. The token, expiry, lookup id, and send counters are persisted before sending. Delivery runs asynchronously after the response path and is **not awaited**: on send failure the token fields and send counters are rolled back best-effort, a failure is audited, and the caller still receives the same generic message (core never throws `EMAIL_SEND_FAILED` from `forgotPassword`).

Every branch returns the same string (no trailing period):

```ts
'If an account exists, a password reset link has been sent'
```

The reset token is never part of an API URL path or query string; it lives only in the client-side fragment.

#### `resetPassword`

```ts
resetPassword(
  input: { token: string; newPassword: string },
  deps: {
    userDatabase: UserDatabaseAdapter;
    refreshTokenDatabase: RefreshTokenDatabaseAdapter;
    auditDatabase?: AuditDatabaseAdapter;
  },
  context?: { ip?: string; userAgent?: string },
  config?: Partial<CredConfig>,
): Promise<{ message: string }>
```

`newPassword` is first validated against the password policy (`INVALID_PASSWORD`, 400) and NFKC-normalized. The token is then validated by lookup id, expiry, and bcrypt comparison. Core then:

1. Hashes `newPassword` with `passwordHashRounds`.
2. Revokes **all** refresh tokens for the user.
3. Atomically consumes the reset token, replaces the password, clears reset/send/cooldown fields, `loginAttempts`, and `lockoutUntil`, and advances `tokenVersion` by one in one conditional update keyed on the original token version. Existing access tokens become invalid immediately.

Revocation happens before the password write so a failure leaves the old password and the reset token intact, allowing the same link to be retried. Because revocation is not rolled back if the later update fails, a retry simply revokes again. If the conditional update misses because the token/version changed concurrently, core throws `INVALID_TOKEN` (400).

Returns `{ message: 'Password Updated.' }`. After success, optional `sendPasswordResetCompleted` is sent best-effort.

### OAuth services

#### `findOrCreateOAuthUser`

```ts
findOrCreateOAuthUser(
  input: {
    provider: 'google' | 'github';
    profileId: string;
    email?: string;
    displayName?: string;
    avatar?: string;
    isEmailVerified: boolean;
  },
  deps: {
    userDatabase: UserDatabaseAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    logger?: AuditErrorLogger;
  },
  config?: Partial<CredConfig>,
  context?: { ip?: string; userAgent?: string; requestId?: string },
): Promise<PublicUser>
```

Resolution order:

1. **Existing provider identity** — a user whose `googleId` or `githubId` equals `profileId` is returned unchanged. If that legacy account has a synthetic `@google.oauth` / `@github.oauth` address, core audits a failure and throws `OAUTH_FAILED` (401); the account must be re-linked with a verified address.
2. **Verified, non-synthetic email required for anything new.** If `isEmailVerified` is not `true`, or the normalized email is missing/blank/synthetic, core audits and throws `EMAIL_NOT_VERIFIED` (400). It never invents a placeholder email address.
3. **No implicit email linking.** If the verified email belongs to an existing account, core audits the failure and throws `OAUTH_ACCOUNT_EXISTS` (409). The user must sign in to the existing account and use the explicit linking flow; this prevents provider-email collisions from taking over local accounts.
4. **New account** — a canonical username is derived from `displayName` or the email local-part under the same `[a-z0-9_.-]{3,30}`/reserved-name rules (unsafe characters stripped, max 24-char base, random suffix when taken, `user_<8 hex>` fallback). The account is created with `isVerified: true`, the provider id, the avatar, and a random 32-byte bcrypt password that no one knows, so password login is impossible. A uniqueness race translates `DuplicateKeyError` to `OAUTH_ACCOUNT_EXISTS` (409).

#### `linkOAuthAccount`

```ts
linkOAuthAccount(
  input: {
    userId: string;
    provider: 'google' | 'github';
    profileId: string;
  },
  deps: {
    userDatabase: UserDatabaseAdapter;
    refreshTokenDatabase?: RefreshTokenDatabaseAdapter;
    email?: EmailAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    logger?: AuditErrorLogger;
  },
  context?: { ip?: string; userAgent?: string; requestId?: string },
): Promise<PublicUser>
```

Explicitly links a provider identity to an already-authenticated user. It never changes the account's primary `provider`, so a local account stays password-capable after linking.

- Missing user → `USER_NOT_FOUND` (404).
- The same provider id already linked to that user is a no-op that returns the user.
- A different provider id already on the user, or a provider id already owned by another account → `OAUTH_LINK_INVALID` (409). A `DuplicateKeyError` race also maps to `OAUTH_LINK_INVALID`.
- The link write is a compare-and-set on `{ id, tokenVersion }` that sets the provider id and increments `tokenVersion`. Losing the race throws `SESSION_CHANGED` (401).
- When a refresh-token adapter is supplied, all of the user's refresh tokens are deleted best-effort. Existing access tokens are invalidated by the version bump.
- If the email adapter implements `sendOAuthAccountLinked`, a notification is sent; delivery failures are swallowed.
- Success audits `oauth_login` with the provider and a reason noting the explicit link.

#### `oauthCallback`

```ts
oauthCallback(
  input: {
    user?: {
      id?: string;
      email?: string;
      username?: string;
      provider?: 'local' | 'google' | 'github';
    } | null;
    provider: 'google' | 'github';
    profileId: string;
  },
  deps: {
    userDatabase: UserDatabaseAdapter;
    refreshTokenDatabase: RefreshTokenDatabaseAdapter;
    email?: EmailAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    logger?: AuditErrorLogger;
  },
  config: { jwtSecret: string } & Partial<CredConfig>,
  context?: { ip?: string; userAgent?: string; requestId?: string },
): Promise<{
  accessToken: string;
  refreshToken: string;
  user: PublicUser;
}>
```

Call this after your OAuth strategy has authenticated the provider response. It requires `user.id`, the callback's `provider`, and the provider subject `profileId`; it reloads the stored user rather than trusting the supplied fields. The stored account must have that provider id linked, be verified, and not have a synthetic email address, otherwise it throws `OAUTH_INVALID_USER` (401). On success it updates `lastLogin` / `lastIp`, signs an access token carrying the user's `tokenVersion`, creates a fresh refresh-token family with that version, sends a best-effort `sendNewLogin` notification on first login/new IP when the adapter supports it, and audits `oauth_login` using the **current request's** `provider`. The returned `user` is a `PublicUser`; its `provider` is the account's stored provider, which may differ if an account is linked to more than one provider.

Failures:

- Missing user id → `OAUTH_FAILED` (401).
- Stored account no longer exists → `OAUTH_FAILED` (401).
- Provider id not linked, account unverified, or synthetic email → `OAUTH_INVALID_USER` (401).
- Metadata update failure or empty update result → `OAUTH_FAILED` (401).
- Refresh-token adapter fails to persist the new token → `REFRESH_TOKEN_CREATION_FAILED` (500).

OAuth `state`, PKCE, callback URLs, and redirect handling are **not** part of core; they belong to your strategy and HTTP layer.

### Profile services

Profile services assume the caller is already authenticated — for example by verifying an access token with `verifyAccessToken` and passing `payload.id` as `userId`.

#### `getProfile`

```ts
getProfile(
  context: { userId: string },
  deps: { userDatabase: UserDatabaseAdapter },
): Promise<PublicUser>
```

Loads the user or throws `USER_NOT_FOUND` (404). The response is built from a fixed allowlist: `id`, `username`, `email`, `bio`, `phoneNumber`, `gender`, `avatar`, `provider`, `isVerified`, `googleId`, `githubId`, `lastLogin`, `lastIp`, `createdAt`, `updatedAt`. Password hashes, token hashes, lookup ids, expiry deadlines, login attempts, lockout state, and send counters never appear. `UserWithoutPassword` remains as a deprecated alias for `PublicUser`; `User` remains the storage/service record shape.

#### `updateProfile`

```ts
updateProfile(
  input: {
    username?: string;
    bio?: string;
    phoneNumber?: string;
    gender?: 'male' | 'female' | 'other';
  },
  context: { userId: string; ip?: string; userAgent?: string; requestId?: string },
  deps: {
    userDatabase: UserDatabaseAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    logger?: AuditErrorLogger;
  },
): Promise<PublicUser>
```

Only `!== undefined` fields are written, so omitted fields are untouched. A supplied username is normalized and validated in-service against the username policy (`INVALID_USERNAME`, 400); bio, phone, and gender are passed through, so run `profileSchema` for their checks. If the adapter throws `DuplicateKeyError` (for example a taken username), core maps it to `DUPLICATE_KEY` (400) with a `<field> is already taken` message and audits the failure. Unknown database errors are re-thrown unchanged.

#### `updatePassword`

```ts
updatePassword(
  input: { currentPassword: string; newPassword: string },
  context: { userId: string; ip?: string; userAgent?: string; requestId?: string },
  deps: {
    userDatabase: UserDatabaseAdapter;
    refreshTokenDatabase: RefreshTokenDatabaseAdapter;
    email?: EmailAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    logger?: AuditErrorLogger;
  },
  config?: Partial<CredConfig>,
): Promise<PublicUser>
```

Requirements and effects:

- The account must exist (`USER_NOT_FOUND`, 404).
- The account must be `local` (`SOCIAL_LOGIN_ACCOUNT`, 400).
- `newPassword` is NFKC-normalized and validated against the password policy (`INVALID_PASSWORD`, 400).
- `currentPassword` must match (`INVALID_CURRENT_PASSWORD`, 400); a current password over 72 characters/bytes is treated as incorrect.
- The new password is hashed with `passwordHashRounds`, then a single atomic compare-and-set on `{ id, tokenVersion }` replaces the password, advances `tokenVersion`, and resets `loginAttempts`/`lockoutUntil`.
- If the compare-and-set misses because the session changed concurrently, core throws `SESSION_CHANGED` (401); the old password remains intact.
- After the version bump, all refresh tokens for the user are deleted best-effort. Access tokens are invalidated by the version mismatch.
- Optional `sendPasswordChanged` is sent best-effort.
- The updated `PublicUser` profile is returned.

#### `deleteAccount`

```ts
deleteAccount(
  context: {
    userId: string;
    password?: string;
    confirm?: boolean;
    ip?: string;
    userAgent?: string;
    requestId?: string;
  },
  deps: {
    userDatabase: UserDatabaseAdapter;
    refreshTokenDatabase: RefreshTokenDatabaseAdapter;
    auditDatabase?: AuditDatabaseAdapter;
    email?: EmailAdapter;
    logger?: AuditErrorLogger;
  },
): Promise<void>
```

Loads the user with `{ includeSensitive: true }` (`USER_NOT_FOUND`, 404) and re-authenticates the destructive action:

- **Local accounts** must supply the current `password`. A missing or wrong password (including over 72 chars/bytes) audits an `account_deletion` failure and throws `INVALID_CURRENT_PASSWORD` (400).
- **Social-only accounts** must supply `confirm: true`. Otherwise it audits a failure and throws `CONFIRMATION_REQUIRED` (400).

It then deletes the user, deletes every refresh token for the user best-effort, and (when an audit adapter is supplied) deletes the user's audit logs best-effort via `auditDatabase.deleteMany({ user })` (failures are logged sanitized and never fail deletion). Optional `sendAccountDeleted` is sent best-effort. Finally it writes one anonymized tombstone event (`user: null`, `action: 'account_deletion'`, `status: 'success'`, `metadata: { anonymized: true }`). Deleting the user first immediately invalidates access and refresh tokens because guards and refresh load the user; cleanup failure cannot resurrect the account. If the deletion throws, no success audit is written. If the user is already gone, nothing is audited.

### Audit services

#### `getAuditLogs`

```ts
getAuditLogs(
  input: { userId: string; page?: number; limit?: number },
  deps: { auditDatabase: AuditDatabaseAdapter },
  config?: Partial<CredConfig>,
): Promise<{
  logs: AuditLogInterface[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}>
```

Pagination behavior:

- `page` is truncated to an integer and clamped to `1…auditMaxPage` (default 100).
- `limit` is truncated and clamped to `1…auditMaxLimit` (default 100), defaulting to `auditDefaultLimit` (20).
- Non-finite values (`NaN`, `Infinity`) fall back to the defaults.
- `skip = (page - 1) * limit`.
- `totalPages = Math.ceil(total / limit)`; an empty result yields `0`.
- Ordering is newest-first **as guaranteed by your adapter's `find`**.

The repo's `AUDIT_ACTIONS` constant lists every action core and Express emit:

```ts
[
  'register',
  'login',
  'logout',
  'token_refresh',
  'email_verification',
  'password_reset_request',
  'password_reset',
  'oauth_login',
  'profile_update',
  'password_change',
  'account_deletion',
  'csrf_failure',
  'rate_limit_blocked',
  'oauth_state_mismatch',
  'invalid_token',
  'authorization_failure',
]
```

`AuditLogInterface` fields are `user`, `action`, `status` (`success | failure`), `ip`, `userAgent`, `provider`, `metadata`, and `requestId`. The helper caps IP/user-agent/request-id lengths, redacts sensitive metadata keys, bounds metadata depth/size, and uses `hashAuditIdentifier` for deterministic 32-char SHA-256 identifier prefixes (`emailHash`, `usernameHash`, `identifierHash`) instead of raw emails/usernames in audit metadata.

### Helpers

Token and JWT utilities are exported for middleware and custom flows:

| Export | Behavior |
|---|---|
| `generateToken(secretBytes = 32, config?)` | Returns `{ rawToken, hashedToken, lookupId }`. `lookupId` is 16 random bytes as 32 hex characters; `rawToken` is `${lookupId}.${secret}`; `hashedToken` is bcrypt(secret). Only the secret is hashed, because the full raw token can exceed bcrypt's 72-byte input limit. |
| `generateRefreshTokenData(config?)` | Adds a UUID `family` and a `refreshTokenTtlMs` deadline (7 days by default). |
| `generateAccessToken(user, secret, config?)` | Asserts the secret is a string of at least 32 characters, then signs `{ id, email, username, tokenType: 'access', tokenVersion, iss: jwtIssuer, aud: jwtAudience, jti }` with HS256, `accessTokenExpiry`, and a random `jti`. `user.tokenVersion` is required. |
| `verifyAccessToken(token, secret)` | Verifies HS256, `tokenType: 'access'`, `iss`/`aud` matching config (`jwtIssuer`/`jwtAudience`, defaults `'cred-kit'`), and requires `id`, `email`, `username`, a non-empty string `jti`, and a non-negative integer `tokenVersion`. Missing, malformed, expired, wrong-secret/issuer/audience, and refresh-type tokens all throw `AuthError('INVALID_TOKEN', '…', 401)`. It cannot check revocation by itself; guards must compare `tokenVersion` with the stored user. |
| `assertUserAdapterContract(adapter)` / `assertRefreshTokenAdapterContract(adapter)` | Runtime assertions for the required `capabilities` descriptor and adapter methods. Called by core services before work. |
| `REQUIRED_ADAPTER_CAPABILITIES` | Frozen descriptor `{ contractVersion: 1, atomicCompareAndSet: true, uniqueConstraints: true, queryOperators: true }`. |
| `hashToken(token, config?)` / `verifyToken(token, hash)` | bcrypt hash/compare for token secrets using `tokenHashRounds`. |
| `verifyRawToken(rawToken, hashedToken)` | Splits `lookupId.secret` and compares the secret. Returns `false` for malformed input instead of throwing. |
| `parseToken(rawToken)` | Returns `{ lookupId, secret }` or `null`. |
| `parseTokenLookupId(rawToken)` | Returns the lookup id or `null`. |
| `assertJwtSecret(secret)` | Assertion helper: throws unless the value is a non-empty string of at least 32 characters. |
| `normalizeUsername` / `isValidUsername` / `RESERVED_USERNAMES` / `USERNAME_MIN_LENGTH` / `USERNAME_MAX_LENGTH` | Username normalization (NFKC, trim, lowercase), allowlist/reserved validation, and constants. |
| `normalizePassword` / `validatePasswordPolicy` / `isCommonPassword` / `PASSWORD_MIN_LENGTH` / `PASSWORD_MAX_LENGTH` | Password normalization/policy (`8…72` chars and bytes, uppercase + digit, local common-password screen). |
| `toPublicUser(user)` | Explicit allowlist projection used by every public service boundary. |
| `hashAuditIdentifier(value)` | Deterministic 32-char SHA-256 prefix for audit metadata identifiers. |
| `sanitizeAuditMetadata(metadata)` / `getAuditQueueStats(adapter?)` / `MAX_AUDIT_QUEUE_SIZE` | Audit metadata sanitizer, queue counters, and the 1000-event queue bound. |
| `redactLogMessage(value)` / `sanitizeErrorForLog(error, options?)` / `sendBestEffort(...)` | Log redaction, bounded structured error sanitization, and non-blocking notification/cleanup helper. |
| `createInMemoryDatabase()` | Returns `{ user, refreshToken, audit, clear() }` in-memory adapters that satisfy the storage contract for tests and local flows. |
| `createNoopEmailAdapter()` | Returns an `EmailAdapter` whose ten methods resolve without doing anything. |
| `logAuditEvent(params, { auditDatabase?, logger? })` | Fire-and-forget audit writer. Returns immediately when no audit database is configured; enqueues writes per adapter, drops when full, and logs sanitized write failures to the optional `AuditErrorLogger`. |
| `createAuditLogger(context, deps)` | Builds a request-context-bound audit emitter (services use it for IP/UA/requestId propagation). |
| `defaultConfig` / `resolveConfig(overrides?)` | Configuration defaults and merge helper. |

> Services pass their optional `logger` dependency through to audit and notification error handling, so host-provided loggers receive sanitized error details with `requestId` when available. `forgotPassword` sends asynchronously; pass a logger if you want delivery failures observable.

### Email templates

Ten minimal HTML fragments are exported for adapter authors:

```ts
emailVerification(verificationLink: string): string
passwordReset(resetLink: string, expiresAt: string): string
oauthAccountLinked(provider: string): string
passwordChanged(): string
passwordResetCompleted(): string
accountDeleted(): string
newLogin(details?: { ip?: string | null; userAgent?: string | null }): string
accountExists(): string
accountLocked(details?: { lockoutUntil?: Date | null }): string
sessionRevoked(): string
```

They return snippets, not complete HTML documents. Dynamic values in notifications are HTML-escaped. Wrap them in your own email layout.

### Validators

Zod 4 schemas are exported for the HTTP layer. Services independently enforce username and password policy, but run the schemas for request shape and other field checks.

| Schema | Fields and rules |
|---|---|
| `usernameSchema` | NFKC/trim/lowercase transform, `[a-z0-9_.-]{3,30}`, and reserved-name rejection. |
| `passwordSchema` | NFKC normalization, 8–72 chars and UTF-8 bytes, at least one uppercase letter and one digit, and local common-password screen. |
| `registerSchema` | `usernameSchema`; `email`: valid email; `passwordSchema`; `bio?`: 3–200 chars; `phoneNumber?`: 10–15 digits; `gender?`: `male \| female \| other`. Unknown keys are stripped. |
| `loginSchema` | `password`: 1–128 chars; `email?`: valid email; `username?`: normalized 1–30 chars; refined so at least one of `email` or `username` is required. |
| `passwordForgotSchema` | `email`: valid email, required. |
| `passwordResetSchema` | `{ token, password }`: `token` is a non-empty string; `password` uses `passwordSchema`. The core service input names the password field `newPassword`, so map it in your handler. |
| `resendVerificationSchema` | `email`: valid email, required. |
| `passwordChangeSchema` | `currentPassword`: 1–128 chars; `newPassword`: `passwordSchema`. |
| `profileSchema` | All fields optional: `usernameSchema`; `bio` 3–200; `phoneNumber` 10–15 digits; `gender` enum. An empty object is valid. |
| `deleteAccountSchema` | Optional `password` (1–128 chars) and optional boolean `confirm`; defaults to `{}` when the body is absent. Core still enforces password/confirm re-authentication. |

Recommended pattern:

```ts
const input = registerSchema.parse(req.body);
await register(input, deps, context);
```

Zod validation failures are yours to format — core never sees them.

---

## Error handling

Services throw `AuthError` for expected domain failures. Each instance carries:

```ts
class AuthError extends Error {
  readonly code: AuthErrorCode;
  readonly message: string;
  readonly statusCode: number;
  readonly metadata?: Record<string, unknown>;
}
```

| Code | Status | Thrown by |
|---|---:|---|
| `LOCAL_AUTH_DISABLED` | 403 | `register`, `login` when `localAuthEnabled` is `false` |
| `INVALID_EMAIL` | 400 | `register` (missing or malformed email) |
| `INVALID_PROFILE` | 400 | `register` (invalid bio, phone number, or gender) |
| `INVALID_REQUEST` | 400 | `deleteAccount`, `getAuditLogs` (missing/invalid input), and other service input guards |
| `USER_CREATION_FAILED` | 500 | `register` (adapter returned no user) |
| `INVALID_USERNAME` | 400 | `register`, `updateProfile` (invalid or reserved username) |
| `INVALID_PASSWORD` | 400 | `register`, `resetPassword`, `updatePassword` (password policy failure) |
| `INVALID_TOKEN` | 400 | `verifyEmail`, `resetPassword` |
| `INVALID_TOKEN` | 401 | `verifyAccessToken` |
| `INVALID_CREDENTIALS` | 401 | `login` (unknown, locked, expired-unverified, or wrong password) |
| `INVALID_LOGIN_METHOD` | 400 | `login` (non-local account after a valid password) |
| `EMAIL_NOT_VERIFIED` | 401 | `login` (unverified local account after a valid password while `requireEmailVerification` is `true`) |
| `EMAIL_NOT_VERIFIED` | 400 | `findOrCreateOAuthUser` (provider did not return a verified, non-synthetic email) |
| `MISSING_TOKEN` | 401 | `refresh` (empty raw token) |
| `REFRESH_TOKEN_NOT_FOUND` | 401 | `refresh` (invalid token, or `tokenVersion` missing/mismatched) |
| `REFRESH_TOKEN_EXPIRED` | 401 | `refresh` |
| `REFRESH_TOKEN_REUSE_DETECTED` | 401 | `refresh` (family revoked) |
| `REFRESH_TOKEN_CREATION_FAILED` | 500 | `login`, `refresh`, `oauthCallback` |
| `UNEXPECTED_ERROR_OCCURRED` | 500 | `refresh` (token's user no longer exists) |
| `USER_NOT_FOUND` | 404 | `getProfile`, `updateProfile`, `updatePassword`, `deleteAccount`, `linkOAuthAccount` |
| `SOCIAL_LOGIN_ACCOUNT` | 400 | `updatePassword` |
| `INVALID_CURRENT_PASSWORD` | 400 | `updatePassword`, `deleteAccount` (local account re-authentication) |
| `CONFIRMATION_REQUIRED` | 400 | `deleteAccount` (social account without `confirm: true`) |
| `DUPLICATE_KEY` | 400 | `updateProfile`, `updatePassword`, and defensive handling in `login` and `forgotPassword` |
| `SESSION_CHANGED` | 401 | `updatePassword`, `linkOAuthAccount` (compare-and-set miss) |
| `OAUTH_FAILED` | 401 | `findOrCreateOAuthUser` (legacy synthetic account), `oauthCallback` |
| `OAUTH_INVALID_USER` | 401 | `oauthCallback` (provider id, verification, or email check failed) |
| `OAUTH_ACCOUNT_EXISTS` | 409 | `findOrCreateOAuthUser` (email collision or uniqueness race) |
| `OAUTH_LINK_INVALID` | 409 | `linkOAuthAccount` (different id already linked, id owned by another user, or uniqueness race) |

`AuthErrorCode` also declares `USER_EXISTS`, `ACCOUNT_LOCKED`, `EMAIL_SEND_FAILED`, `USER_DELETION_FAILED`, and `MISSING_CREDENTIALS`. The shipped services no longer throw `USER_EXISTS` (registration is neutral) or `EMAIL_SEND_FAILED` (initial verification delivery is asynchronous); those codes remain for compatibility, adapters, or host code. `INVALID_EMAIL` is now thrown by `register` for malformed email input.

Anything else is passed through unchanged: a database outage is not converted into an auth error, except where a service explicitly documents otherwise (for example `oauthCallback` maps a user-update failure to `OAUTH_FAILED`).

`DuplicateKeyError` is the storage-neutral uniqueness contract:

```ts
class DuplicateKeyError extends Error {
  constructor(public readonly field?: string);
}
```

---

## Security model

The values below are the shipped defaults and are enforced in code, not just documentation.

| Aspect | Shipped behavior |
|---|---|
| Password hashing/policy | bcrypt, 10 rounds by default (`passwordHashRounds`). NFKC-normalized; 8–72 chars and UTF-8 bytes; uppercase letter + digit; local common-password screen. Password/token fields are stripped from every returned `PublicUser`. |
| Access token | JWT **HS256**, **15 minutes** by default, payload `{ id, email, username, tokenType: 'access', tokenVersion, iss, aud, jti }` with configurable `jwtIssuer`/`jwtAudience` (default `'cred-kit'`). `verifyAccessToken` rejects any other `tokenType`, wrong issuer/audience, missing `jti`, or missing/non-integer version; guards must compare the version with the stored user to enforce revocation. |
| JWT secret | Must be a non-empty string of **at least 32 characters**; checked before signing. |
| Refresh token | Opaque `lookupId.secret`; **7 days** by default; carries `tokenVersion`. Only the secret is bcrypt-hashed at rest. The 16-byte lookup id lets storage find the record before one constant-time bcrypt comparison. |
| Rotation | `refresh` claims the old token with atomic compare-and-set, then issues a successor in the same family with the same `tokenVersion` and re-checks the predecessor. A missing or mismatched version revokes the family. Within `refreshRotationGraceMs` (default 10s), replaying the just-rotated predecessor returns the same successor idempotently instead of revoking the family; after the window it is treated as compromise. Creation is not part of a cross-collection transaction. |
| Replay detection | Presenting an already-claimed token outside the grace window revokes the entire family and sends a best-effort `sendSessionRevoked` notice. A post-issuance predecessor re-check closes the race between successor creation and family revocation. |
| Email verification | Required by default (`requireEmailVerification`), 24 hours by default, atomic expiry-guarded consumption; the original token replays idempotently after success while unknown/expired/different tokens return `INVALID_TOKEN`. Registration sends verification off the request path and no longer throws `EMAIL_SEND_FAILED`; delivery failure clears send counters/timestamp best-effort. Resend is cooldown-limited (1 min), hourly-capped (5), rotates the token atomically, and expired unverified accounts are reclaimable after 7 days by default. With `requireEmailVerification: false`, accounts are created verified and login skips the verification gate. |
| Password reset | Single-use, 1 hour by default, atomic expiry-guarded consumption, and token sent only in a URL fragment. Cooldown (1 min) and hourly cap (5) apply; token material is generated for all requests; delivery is asynchronous with best-effort rollback and never throws `EMAIL_SEND_FAILED`. All refresh tokens are revoked and `tokenVersion` advances before the password change completes. |
| Session revocation | Password reset, password change, explicit OAuth linking, and account deletion invalidate old access and refresh tokens; logout revokes the presented token family. |
| Login lockout | 5 failed attempts → 15-minute lock by default with a best-effort lockout notification when supported. Unknown, locked, expired-unverified, oversized, and mismatched-identifier attempts compare against a dummy hash and return `INVALID_CREDENTIALS`. Failed-login audits store identifier hashes. An active lock is not extended by further failures. |
| Enumeration behavior | Unknown, locked, expired-unverified, and wrong-password logins all return `INVALID_CREDENTIALS`. Non-local and unverified accounts reveal their state only after a valid password. Registration returns a neutral outcome for existing active accounts (optional `sendAccountExists` notice) and does comparable work. `forgotPassword` and `resendVerification` return generic outcomes. Password resets are sent asynchronously with hashing performed on all branches. |
| OAuth linking | No automatic linking by email. New OAuth accounts require a provider-verified, non-synthetic email; collisions throw `OAUTH_ACCOUNT_EXISTS`. Linking is explicit via `linkOAuthAccount`, preserves the account's primary provider, notifies the owner, and revokes sessions. Callbacks reload the user and verify the provider id, returning `PublicUser`. |
| Usernames | NFKC-normalized, trimmed, lowercased, `[a-z0-9_.-]{3,30}`, reserved-name blocklist; applied in registration, profile updates, and OAuth account creation. |
| Destructive actions | Account deletion requires the current password for local accounts or `confirm: true` for social accounts, deletes refresh tokens and audit logs best-effort, and writes an anonymized tombstone. |
| Adapter contract | Storage adapters declare `capabilities` asserted at runtime (`contractVersion: 1`, atomic compare-and-set, unique constraints, query operators). Filters validate keys/values and fail closed when empty unless `allowEmptyFilter` is passed; sensitive fields are omitted from reads unless `includeSensitive: true`; writes use explicit allowlists. `@cred-kit/adapter-conformance` proves the semantics. |
| Audit isolation/privacy | Audit writes are queued per adapter (bounded at 1000 pending), never fail the operation, drop excess with stats, redact/cap metadata, and include `requestId`. Account deletion removes audit logs best-effort and writes an anonymized tombstone. |
| Notifications | Optional best-effort new-login/account-locked/session-revoked/account-exists/password-change/password-reset/OAuth-link/account-deletion emails never block or fail the auth action. |
| Transport | Not handled. Core returns raw tokens; cookie flags, CSRF, origins, CORS, rate limits, and TLS belong to the host. |

**Deployment requirements for these guarantees:** atomic `findOneAndUpdate` implementations, unique indexes on username, email, refresh-token `lookupId`, and refresh-token `token`, a shared database across instances, and synchronized clocks. Run `@cred-kit/adapter-conformance` for custom storage adapters. There is no cross-collection transaction; audit writes are best-effort and may drop when the queue is full; no guaranteed email delivery/durable outbox; the common-password list is local, not an external breach feed.

---

## Limitations

- **No email-change flow.** Neither local nor OAuth accounts can change their email address through core today.
- **OAuth signup requires a verified, real provider email.** Providers that do not return a verified email address are rejected with `EMAIL_NOT_VERIFIED`; the user can sign up locally first and link the provider explicitly.
- **Reset pages must read the URL fragment.** Reset tokens live in `#token=...`, which is never sent to the server in HTTP requests; the client reset page must parse it and submit the token in the request body.
- **Unverified reclaim is lazy in core.** Registration reclaims expired unverified accounts and MongoDB adds a partial TTL index, but other storage adapters should schedule cleanup for expired unverified users and tokens.

## Production checklist

- **Validate at the edge too.** Use the exported schemas for request shape and non-password fields. Services enforce username and password policy, but your edge should still reject malformed payloads before hashing/storage work.
- **Keep the JWT secret out of source control.** Generate at least 32 characters, rotate deliberately, and remember that rotating invalidates existing access tokens.
- **Store both tokens safely.** If you use cookies, set `httpOnly`, `secure` in production, an appropriate `sameSite` policy, and scope the refresh cookie narrowly. If you use headers or a body, protect them with the same care.
- **Configure `passwordResetPageUrl`.** Core has no default; pass an absolute `https://` page URL. Read the token from the fragment on the client and send it in the request body.
- **Prove adapter semantics.** Declare the required capabilities, then run `@cred-kit/adapter-conformance` against your user and refresh-token adapters in your test suite. A read-then-write adapter silently breaks single-use and claim guarantees.
- **Translate uniqueness errors and implement `deleteMany`.** Map native duplicate errors to `DuplicateKeyError`, reject empty filters unless `allowEmptyFilter` is passed, omit sensitive fields unless `includeSensitive` is requested, and make `audit.deleteMany` scoped to the user (string or `null`).
- **Add indexes.** Unique username/email, refresh-token `lookupId` and `token`, plus indexes on `family`, `user`, and expiry cleanup are storage responsibilities.
- **Rate-limit at the edge.** Core implements lockout plus verification/reset cooldowns and hourly caps, not request throttling. Add IP- and account-based limits to all auth endpoints, especially across multiple processes.
- **Handle send failures deliberately.** `register` and `forgotPassword` persist state and send asynchronously, roll back/clear counters best-effort on failure, and never throw `EMAIL_SEND_FAILED`; `resendVerification` swallows send failures and responds generically. Provide a logger to observe best-effort failures.
- **Decide on email verification.** The default `requireEmailVerification: true` requires an email adapter (enforced by `@cred-kit/express`). For email-less deployments set it to `false` so accounts are created verified and the local login gate is skipped.
- **Treat `forgotPassword` and `resendVerification` output as opaque.** Every branch returns the same message; do not forward audit metadata.
- **Link OAuth providers explicitly.** Use `linkOAuthAccount` from an authenticated flow. Do not build your own email-based linking; new OAuth logins only create accounts for verified, non-synthetic provider emails. Implement OAuth `state` + PKCE in your transport (the Express adapter does).
- **Enforce access-token revocation in guards.** Compare the JWT `tokenVersion` with the stored user on each request (and reject deleted or unverified users); `verifyAccessToken` verifies signature, issuer/audience, `jti`, and shape, but not revocation.
- **Keep audit stores available but non-critical.** Never make an auth request depend on an audit write succeeding. Monitor `getAuditQueueStats()` and log errors; account deletion removes user audit logs best-effort.
- **Log responsibly.** Do not log raw refresh tokens, verification tokens, reset tokens, passwords, JWT secrets, or cookie values. Use `sanitizeErrorForLog`/`redactLogMessage` when logging errors; audit metadata is redacted but treat logs as sensitive.
- **Clean up expired records.** Core enforces expiry on use and reclaims expired unverified accounts during registration; adapters/storage should also expire old refresh tokens, audit logs (configurable `auditRetentionMs`), and unverified users according to your retention policy.

---

## Testing

The package uses **Vitest** and runs entirely against in-memory fake adapters — no database, SMTP server, or network is required.

```bash
pnpm test        # vitest run
pnpm test:watch  # watch mode
```

Current state: **9 test files, 230 passing tests**, covering neutral registration/validation/reclaim/async verification, verification replay and resend caps, dummy-hash login/lockout/notifications, local-auth and verification toggles, identifier matching, JWT issuer/audience/jti verification, refresh rotation/version revocation/grace/replay races, password reset async/rollback/cooldown/caps, explicit OAuth linking and callbacks, profile validation/re-authenticated deletion/tombstone, audit queue/sanitization/pagination, log redaction, token helpers, adapter contract assertions, config validation, in-memory/no-op adapters (`adapters/memory.test.ts`), and every exported validator. If the counts drift, the tests in `src/**/*.test.ts` are the source of truth.

The fakes in [`src/__tests__/fakes.ts`](https://github.com/NehanAhmed/cred-kit/blob/main/packages/core/src/__tests__/fakes.ts) are a working reference for adapter behavior, including `DuplicateKeyError` translation, query-operator matching, and newest-first audit pagination. For production adapters, also run the executable checks in [`@cred-kit/adapter-conformance`](../adapter-conformance).

---

## Project layout

```text
packages/core/
├── src/
│   ├── index.ts                  public barrel (everything is exported here)
│   ├── config.ts                 CredConfig, defaults, resolveConfig
│   ├── errors/
│   │   ├── auth-error.ts         AuthError + AuthErrorCode
│   │   └── duplicate-key-error.ts
│   ├── helpers/
│   │   ├── adapter.helper.ts     runtime adapter capability/method assertions
│   │   ├── auth.helper.ts        token, JWT, bcrypt utilities
│   │   ├── audit.helper.ts       queued/sanitized fire-and-forget audit writer
│   │   ├── log.helper.ts         log redaction, error sanitization, best-effort sends
│   │   └── user.helper.ts        username/password policy, common-password screen, PublicUser
│   ├── services/
│   │   ├── auth.service.ts       register, verifyEmail, resendVerification,
│   │   │                         login, logout, refresh, forgot/resetPassword
│   │   ├── oauth.service.ts      findOrCreateOAuthUser, linkOAuthAccount,
│   │   │                         oauthCallback
│   │   ├── profile.service.ts    get/update profile, password, deletion
│   │   └── audit.service.ts      paginated audit-log listing
│   ├── adapters/
│   │   ├── memory.ts             contract-conforming in-memory storage + no-op email adapters
│   │   └── memory.test.ts        focused tests for the built-in adapters
│   ├── templates/
│   │   └── email.templates.ts    10 minimal HTML templates (verification, reset, notifications)
│   ├── types/
│   │   ├── auth.types.ts         User, PublicUser, token, request/response types
│   │   ├── deps.types.ts         adapter interfaces, capabilities, email options
│   │   ├── oauth.types.ts        OAuth input/result types
│   │   └── audit.types.ts        audit actions and log shape
│   ├── validators/
│   │   └── auth.validators.ts    Zod 4 schemas
│   └── __tests__/
│       └── fakes.ts              reference in-memory adapters
├── tsdown.config.ts              ESM + declaration build
├── vitest.config.ts              Node test environment
└── package.json
```

Build output is `dist/index.mjs` plus `dist/index.d.mts`, generated by tsdown.

---

## License

Released under the **MIT License**. See [`package.json`](https://github.com/NehanAhmed/cred-kit/blob/main/packages/core/package.json) for the license identifier.
