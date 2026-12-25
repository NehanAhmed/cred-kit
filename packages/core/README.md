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

The package ships **no HTTP server, no database driver, no mailer, and no Passport strategy**. You implement three small adapter interfaces (a fourth is optional) and pass them into each service call. There are no classes, singletons, or module-level mutable state, and core never reads `process.env`.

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

- **Registration and email verification** — bcrypt-hashed passwords, single-use verification tokens, resend with a per-account cooldown, and expiration/reclaim of unverified accounts. A failed initial send keeps the pending user so it can be retried through resend.
- **Password login** — login by email or username, password compared before revealing account state (with a dummy hash for unknown, locked, or expired-unverified accounts), generic `Invalid Credentials`, and a 5-attempt / 15-minute account lockout.
- **Rotating refresh tokens** — opaque `lookupId.secret` tokens, bcrypt-hashed at rest, grouped into families, bound to `tokenVersion`, with atomic single-use rotation and replay detection that revokes the whole family.
- **Access tokens and session revocation** — HS256 JWTs with `tokenType: 'access'` and `tokenVersion` claims; password reset/change and explicit OAuth linking advance `tokenVersion`, revoking access and refresh tokens.
- **Password reset** — one canonical anti-enumeration response, 1-hour single-use tokens, direct client links with the token in the URL fragment, atomic consumption, and revocation of every refresh token before the password changes.
- **Explicit OAuth account linking** — Google and GitHub identities are linked only by an authenticated user through `linkOAuthAccount`; no implicit email linking, local `provider` preserved, and the owner is notified. New OAuth accounts require a provider-verified, non-synthetic email.
- **Profile management** — read, partial update, password change, and account deletion, with password and token material always stripped from returned users.
- **Storage adapter contract** — adapters declare required `capabilities` and core validates their shape at entry; `@cred-kit/adapter-conformance` provides executable semantics checks.
- **Audit logging** — structured events for every auth action, written fire-and-forget so an audit-store outage can never fail an auth operation.
- **Opt-in validation** — Zod 4 schemas exported for your HTTP layer; the services themselves deliberately do not validate.
- **Fully injectable** — every dependency arrives as an argument, so the entire package is testable with in-memory fakes.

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
- validate request payloads automatically,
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
      { ip: req.ip, userAgent: req.get('user-agent') ?? undefined },
    );

    res.status(201).json({ success: true, message: 'Verification email sent' });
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
      { ip: req.ip, userAgent: req.get('user-agent') ?? undefined },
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

> `JWT_SECRET` is required by `login`, `refresh`, and `oauthCallback`. It must be a non-empty string of **at least 32 characters**; access-token signing throws before issuing a token if it is not.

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
//   verificationResendCooldownMs: 60000,
//   unverifiedAccountTtlMs: 604800000,
//   passwordResetPageUrl: undefined,
// }

const config = resolveConfig({ lockoutThreshold: 8 });
```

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
| `verificationResendCooldownMs` | `60000` | Minimum delay between verification emails for the same account (1 minute). |
| `unverifiedAccountTtlMs` | `604800000` | How long an unverified account is retained before it becomes reclaimable (7 days). |
| `passwordResetPageUrl` | `undefined` | Absolute client reset-page URL; required by `forgotPassword` (for example `https://app.example.com/reset-password`). Tokens are appended as `#token=...`. |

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

### `UserDatabaseAdapter`

```ts
interface UserDatabaseAdapter {
  readonly capabilities: AdapterCapabilities;
  findOne(filter: Partial<User>): Promise<User | null>;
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

### `RefreshTokenDatabaseAdapter`

```ts
interface RefreshTokenDatabaseAdapter {
  readonly capabilities: AdapterCapabilities;
  findOne(filter: Partial<RefreshToken>): Promise<RefreshToken | null>;
  create(token: RefreshToken): Promise<RefreshToken>;
  delete(token: string): Promise<void>;
  update(id: string, updates: Partial<RefreshToken>): Promise<RefreshToken>;
  findOneAndUpdate(
    condition: Partial<RefreshToken>,
    updation: Partial<RefreshToken>,
  ): Promise<RefreshToken | null>;
  deleteMany(filter: Partial<RefreshToken>): Promise<void>;
}
```

Contract requirements:

- **Declare the same required `capabilities` descriptor.**
- **`findOneAndUpdate` must be atomic.** Rotation claims a token with `{ lookupId, consumed: false } → { consumed: true }`; only one concurrent caller may win. A no-match must return `null`, not throw.
- **`findOne` is used with `{ lookupId }`.** Enforce a unique constraint on `lookupId` (partial where legacy records lack one) and on `token`.
- **`deleteMany` is used with `{ family, user }` and `{ user }`.** It revokes a whole family (`logout`, refresh replay detection) and every token for a user (`resetPassword`, `updatePassword`, `deleteAccount`, `linkOAuthAccount`). It must reject an empty filter rather than deleting all tokens.
- **Uniqueness violations on `create`/`update`/`findOneAndUpdate` must become `DuplicateKeyError`.**
- **`delete` receives the stored token hash**, not the raw token. This is the value held in the record's `token` field.
- Records include `tokenVersion`, matching the user's `tokenVersion` when issued; refresh rejects missing, non-integer, or mismatched versions and revokes the family.
- Records need an `id` if you implement the adapter's `update(id, …)` method; core's `RefreshToken` type describes the domain fields (`lookupId`, `token`, `user`, `family`, `expiresAt`, `consumed`, `tokenVersion`).

### `EmailAdapter`

```ts
interface EmailAdapter {
  sendEmailVerification(email: string, rawToken: string): Promise<void>;
  sendPasswordReset(email: string, resetUrl: string): Promise<void>;
  sendOAuthAccountLinked?(
    email: string,
    provider: 'google' | 'github',
  ): Promise<void>;
}
```

`sendEmailVerification` receives the **raw** verification token and builds the verification link. `sendPasswordReset` receives the already-built absolute reset URL from core, including the token in `#token=...`; preserve the fragment and do not move the token into a path or query string. `sendOAuthAccountLinked` is optional and sends a security notification after an explicit provider link; failures are swallowed so notification delivery cannot undo a completed link. Core exports minimal HTML bodies in [email templates](#email-templates) if you want consistent markup.

### `AuditDatabaseAdapter` (optional)

```ts
interface AuditDatabaseAdapter {
  create(audit: Partial<AuditLogInterface>): Promise<AuditLogInterface>;
  find(
    filter: AuditLogFilter,
    options: { skip: number; limit: number },
  ): Promise<AuditLogInterface[]>;
  count(filter: AuditLogFilter): Promise<number>;
}
```

Contract requirements:

- **`find` returns newest first** and honors `skip` and `limit`.
- **`count` returns the number of logs matching the filter.**
- **`create` may fail.** Core wraps it and drops errors, so an audit outage cannot break authentication.
- If you omit `auditDatabase` from a service's dependencies, audit writes become no-ops and every other behavior stays the same.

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

---

## API reference

All services are exported from the package root. `context` always means `{ ip?: string; userAgent?: string }` unless noted otherwise. The exact signature order is shown for every function because config, context, and deps are not in a single universal order.

### Auth services

#### `register`

```ts
register(
  input: RegisterRequest,
  deps: {
    userDatabase: UserDatabaseAdapter;
    email: EmailAdapter;
    auditDatabase?: AuditDatabaseAdapter;
  },
  context?: { ip?: string; userAgent?: string },
  config?: Partial<CredConfig>,
): Promise<void>
```

`RegisterRequest` is `{ username, email, password, bio?, phoneNumber?, gender? }`.

What happens:

1. The email is trimmed and lowercased.
2. Username and email lookups run in parallel. An existing verified account, or an active unverified account, throws `USER_EXISTS` and audits the failure.
3. If the only existing record is an unverified account whose `unverifiedExpiresAt` has passed, it is reclaimed in one atomic `findOneAndUpdate` (matching the id, username, email, `isVerified: false`, and expiry), replacing its credentials and verification state and resetting `tokenVersion` to `0`. A lost reclaim race returns `USER_EXISTS`.
4. The password is hashed with `passwordHashRounds`. A verification token is generated: a public 16-byte lookup id, a 32-byte secret, and a bcrypt hash of the secret. The raw token is `lookupId.secret`.
5. The user is created with the token hash, lookup id, `verificationTokenExpires` (`verificationTokenTtlMs`, 24 hours by default), `verificationSentAt: now`, and `unverifiedExpiresAt` (`unverifiedAccountTtlMs`, 7 days by default).
6. The raw token is passed to `email.sendEmailVerification`.
7. If the email fails, the pending user is kept, `verificationSentAt` is cleared so a resend is immediately allowed, a failure is audited, and `EMAIL_SEND_FAILED` is thrown. The account remains recoverable through `resendVerification` or expires for reclaim.
8. Successful registrations and duplicate failures — including concurrent uniqueness races translated to `DuplicateKeyError` — are audited.

Returns nothing. The user must verify their email before password login succeeds.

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

The token's lookup id finds the user; the secret is checked against the stored bcrypt hash and the expiry deadline. Consumption and `isVerified: true` are applied in one conditional atomic update that also clears all verification-token fields, `verificationSentAt`, and `unverifiedExpiresAt`. Unknown, malformed, expired, and already-used tokens all throw `INVALID_TOKEN` (400).

#### `resendVerification`

```ts
resendVerification(
  input: { email: string },
  deps: {
    userDatabase: UserDatabaseAdapter;
    email: EmailAdapter;
    auditDatabase?: AuditDatabaseAdapter;
  },
  context?: { ip?: string; userAgent?: string },
  config?: Partial<CredConfig>,
): Promise<void>
```

This service is a silent no-op for unknown, verified, non-local, expired-unverified, and cooldown-limited accounts. Otherwise it generates a fresh verification token and atomically rotates it with a compare-and-set on `{ id, isVerified: false, verificationSentAt: previousValue }`, setting `verificationSentAt: now`, extending `unverifiedExpiresAt`, and replacing the token and expiry. Losing a concurrent resend race is also a silent no-op.

If the email send fails, the rotated token remains and the failure is audited, but the error is swallowed so resend cannot be used to probe account state. Callers should respond with a generic message regardless of outcome.

#### `login`

```ts
login(
  input: LoginRequest,
  deps: {
    userDatabase: UserDatabaseAdapter;
    refreshTokenDatabase: RefreshTokenDatabaseAdapter;
    auditDatabase?: AuditDatabaseAdapter;
  },
  config: { jwtSecret: string } & Partial<CredConfig>,
  context?: { ip?: string; userAgent?: string },
): Promise<{
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    email: string;
    username: string;
    bio?: string;
    phoneNumber?: string;
    gender?: 'male' | 'female' | 'other';
    avatar: string | null;
    provider: 'local' | 'github' | 'google';
    createdAt: Date;
    updatedAt: Date;
  };
}>
```

`LoginRequest` requires `password` and at least one of `email` or `username`.

Checks run in this order:

1. Load the candidate by username or email. Determine whether the lock is active or an unverified account has passed `unverifiedExpiresAt`.
2. Compare the supplied password against the stored hash, or against a cached dummy bcrypt hash when the user is missing, locked, or expired-unverified. This keeps the bcrypt cost path consistent and avoids treating account state as a password oracle.
3. Unknown, locked, and expired-unverified accounts all throw `INVALID_CREDENTIALS` (401) at this point.
4. A wrong password increments `loginAttempts`; at `lockoutThreshold` the account is locked for `lockoutDurationMs`. Core only arms the lock when it is inactive, so repeated failures cannot extend an existing lock indefinitely. The error is `INVALID_CREDENTIALS` (401).
5. After a valid password, a non-local provider throws `INVALID_LOGIN_METHOD` (400), and an unverified account throws `EMAIL_NOT_VERIFIED` (401).

On success, core clears `loginAttempts` and `lockoutUntil`, records `lastLogin` and `lastIp`, signs a 15-minute HS256 access token with `{ id, email, username, tokenType: 'access', tokenVersion }`, creates a fresh refresh-token family carrying the user's `tokenVersion`, and returns the tokens plus the user projection above. No password, verification token, reset token, lockout counter, `tokenVersion`, or `isVerified` field is included in that projection.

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
    auditDatabase?: AuditDatabaseAdapter;
  },
  config: { jwtSecret: string } & Partial<CredConfig>,
): Promise<{ accessToken: string; refreshToken: string }>
```

Rotation algorithm:

1. An empty token throws `MISSING_TOKEN` (401).
2. The lookup id finds the record and the raw secret is verified against the stored bcrypt hash. A malformed token, unknown record, or hash mismatch throws `REFRESH_TOKEN_NOT_FOUND` (401).
3. The record is atomically claimed with `{ lookupId, consumed: false } → { consumed: true }`.
4. If the claim misses but the record now exists, the token was replayed: **delete the entire `{ family, user }` set** and throw `REFRESH_TOKEN_REUSE_DETECTED` (401). If the record no longer exists, throw `REFRESH_TOKEN_NOT_FOUND` (401).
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
    email: EmailAdapter;
    auditDatabase?: AuditDatabaseAdapter;
  },
  context?: { ip?: string; userAgent?: string },
  config?: Partial<CredConfig>,
): Promise<{ message: string }>
```

This endpoint is intentionally non-enumerating:

- A blank email returns immediately.
- An unknown email returns the same generic message after a failure audit.
- A non-local (OAuth) account also returns the generic message after a failure audit.
- A local account gets a new reset token (bcrypt-hashed secret, lookup id, 1-hour expiry), core builds the reset URL from `passwordResetPageUrl` with `#token=...`, the raw URL is passed to `email.sendPasswordReset(user.email, resetUrl)`, and success is audited.

`passwordResetPageUrl` must be configured (it has no default in core) and must be an absolute `http`/`https` URL. URL validation runs before the account is mutated. If sending the email fails, the stored reset token, expiry, and lookup id are cleared and `EMAIL_SEND_FAILED` is thrown, so a stale link never remains valid.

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

The token is validated by lookup id, expiry, and bcrypt comparison. Core then:

1. Hashes `newPassword` with `passwordHashRounds`.
2. Revokes **all** refresh tokens for the user.
3. Atomically consumes the reset token, replaces the password, clears `loginAttempts` and `lockoutUntil`, and advances `tokenVersion` by one in one conditional update keyed on the original token version. Existing access tokens become invalid immediately.

Revocation happens before the password write so a failure leaves the old password and the reset token intact, allowing the same link to be retried. Because revocation is not rolled back if the later update fails, a retry simply revokes again. If the conditional update misses because the token/version changed concurrently, core throws `INVALID_TOKEN` (400).

Returns `{ message: 'Password Updated.' }`. Password strength is **not** checked here — validate with `passwordResetSchema` or your own rules first.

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
  },
  config?: Partial<CredConfig>,
): Promise<User>
```

Resolution order:

1. **Existing provider identity** — a user whose `googleId` or `githubId` equals `profileId` is returned unchanged. If that legacy account has a synthetic `@google.oauth` / `@github.oauth` address, core audits a failure and throws `OAUTH_FAILED` (401); the account must be re-linked with a verified address.
2. **Verified, non-synthetic email required for anything new.** If `isEmailVerified` is not `true`, or the normalized email is missing/blank/synthetic, core audits and throws `EMAIL_NOT_VERIFIED` (400). It never invents a placeholder email address.
3. **No implicit email linking.** If the verified email belongs to an existing account, core audits the failure and throws `OAUTH_ACCOUNT_EXISTS` (409). The user must sign in to the existing account and use the explicit linking flow; this prevents provider-email collisions from taking over local accounts.
4. **New account** — a sanitized username is derived from `displayName` or the email local-part: lowercase, alphanumerics only, max 25 characters, a random `_<6 hex>` suffix when taken, or `user_<8 hex>` when nothing remains. The account is created with `isVerified: true`, the provider id, the avatar, and a random 32-byte bcrypt password that no one knows, so password login is impossible. A uniqueness race translates `DuplicateKeyError` to `OAUTH_ACCOUNT_EXISTS` (409).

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
  },
  context?: { ip?: string; userAgent?: string },
): Promise<User>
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
    auditDatabase?: AuditDatabaseAdapter;
  },
  config: { jwtSecret: string } & Partial<CredConfig>,
  context?: { ip?: string; userAgent?: string },
): Promise<{
  accessToken: string;
  refreshToken: string;
  user: {
    id: string;
    email: string;
    username: string;
    provider?: 'local' | 'google' | 'github';
  };
}>
```

Call this after your OAuth strategy has authenticated the provider response. It requires `user.id`, the callback's `provider`, and the provider subject `profileId`; it reloads the stored user rather than trusting the supplied fields. The stored account must have that provider id linked, be verified, and not have a synthetic email address, otherwise it throws `OAUTH_INVALID_USER` (401). On success it updates `lastLogin` / `lastIp`, signs an access token carrying the user's `tokenVersion`, creates a fresh refresh-token family with that version, and audits `oauth_login` using the **current request's** `provider`. The returned `user.provider` is the account's stored provider, which may differ if an account is linked to more than one provider.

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
): Promise<UserWithoutPassword>
```

Loads the user or throws `USER_NOT_FOUND` (404). The response is built from a fixed allowlist: `id`, `username`, `email`, `bio`, `phoneNumber`, `gender`, `avatar`, `provider`, `isVerified`, `googleId`, `githubId`, `lastLogin`, `lastIp`, `createdAt`, `updatedAt`. Password hashes, token hashes, lookup ids, expiry deadlines, login attempts, and lockout state never appear.

#### `updateProfile`

```ts
updateProfile(
  input: {
    username?: string;
    bio?: string;
    phoneNumber?: string;
    gender?: 'male' | 'female' | 'other';
  },
  context: { userId: string; ip?: string; userAgent?: string },
  deps: {
    userDatabase: UserDatabaseAdapter;
    auditDatabase?: AuditDatabaseAdapter;
  },
): Promise<UserWithoutPassword>
```

Only `!== undefined` fields are written, so omitted fields are untouched. There is no built-in validation; use `profileSchema` first. If the adapter throws `DuplicateKeyError` (for example a taken username), core maps it to `DUPLICATE_KEY` (400) with a `<field> is already taken` message and audits the failure. Unknown database errors are re-thrown unchanged.

#### `updatePassword`

```ts
updatePassword(
  input: { currentPassword: string; newPassword: string },
  context: { userId: string; ip?: string; userAgent?: string },
  deps: {
    userDatabase: UserDatabaseAdapter;
    refreshTokenDatabase: RefreshTokenDatabaseAdapter;
    auditDatabase?: AuditDatabaseAdapter;
  },
  config?: Partial<CredConfig>,
): Promise<UserWithoutPassword>
```

Requirements and effects:

- The account must exist (`USER_NOT_FOUND`, 404).
- The account must be `local` (`SOCIAL_LOGIN_ACCOUNT`, 400).
- `currentPassword` must match (`INVALID_CURRENT_PASSWORD`, 400).
- The new password is hashed with `passwordHashRounds`, then a single atomic compare-and-set on `{ id, tokenVersion }` replaces the password, advances `tokenVersion`, and resets `loginAttempts`/`lockoutUntil`.
- If the compare-and-set misses because the session changed concurrently, core throws `SESSION_CHANGED` (401); the old password remains intact.
- After the version bump, all refresh tokens for the user are deleted best-effort. Access tokens are invalidated by the version mismatch.
- The updated public profile is returned.

Password strength is not validated here.

#### `deleteAccount`

```ts
deleteAccount(
  context: { userId: string; ip?: string; userAgent?: string },
  deps: {
    userDatabase: UserDatabaseAdapter;
    refreshTokenDatabase: RefreshTokenDatabaseAdapter;
    auditDatabase?: AuditDatabaseAdapter;
  },
): Promise<void>
```

Loads the user (`USER_NOT_FOUND`, 404), deletes the user, then deletes every refresh token for the user best-effort, and audits `account_deletion`. Deleting the user first immediately invalidates access and refresh tokens because guards and refresh load the user; token cleanup failure cannot resurrect the account. If the deletion throws, no success audit is written. If the user is already gone, nothing is audited.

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

- `page` is truncated to an integer and clamped to a minimum of `1`.
- `limit` is truncated and clamped to `1…auditMaxLimit` (default 100), defaulting to `auditDefaultLimit` (20).
- Non-finite values (`NaN`, `Infinity`) fall back to the defaults.
- `skip = (page - 1) * limit`.
- `totalPages = Math.ceil(total / limit)`; an empty result yields `0`.
- Ordering is newest-first **as guaranteed by your adapter's `find`**.

The repo's `AUDIT_ACTIONS` constant lists every action core emits:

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
]
```

`AuditLogInterface` fields are `user`, `action`, `status` (`success | failure`), `ip`, `userAgent`, `provider`, and `metadata`.

### Helpers

Token and JWT utilities are exported for middleware and custom flows:

| Export | Behavior |
|---|---|
| `generateToken(secretBytes = 32, config?)` | Returns `{ rawToken, hashedToken, lookupId }`. `lookupId` is 16 random bytes as 32 hex characters; `rawToken` is `${lookupId}.${secret}`; `hashedToken` is bcrypt(secret). Only the secret is hashed, because the full raw token can exceed bcrypt's 72-byte input limit. |
| `generateRefreshTokenData(config?)` | Adds a UUID `family` and a `refreshTokenTtlMs` deadline (7 days by default). |
| `generateAccessToken(user, secret, config?)` | Asserts the secret is a string of at least 32 characters, then signs `{ id, email, username, tokenType: 'access', tokenVersion }` with HS256 and `accessTokenExpiry`. `user.tokenVersion` is required. |
| `verifyAccessToken(token, secret)` | Verifies HS256 and the `tokenType`, and requires `id`, `email`, `username`, and a non-negative integer `tokenVersion`. Missing, malformed, expired, wrong-secret, and refresh-type tokens all throw `AuthError('INVALID_TOKEN', '…', 401)`. It cannot check revocation by itself; guards must compare `tokenVersion` with the stored user. |
| `assertUserAdapterContract(adapter)` / `assertRefreshTokenAdapterContract(adapter)` | Runtime assertions for the required `capabilities` descriptor and adapter methods. Called by core services before work. |
| `REQUIRED_ADAPTER_CAPABILITIES` | Frozen descriptor `{ contractVersion: 1, atomicCompareAndSet: true, uniqueConstraints: true, queryOperators: true }`. |
| `hashToken(token, config?)` / `verifyToken(token, hash)` | bcrypt hash/compare for token secrets using `tokenHashRounds`. |
| `verifyRawToken(rawToken, hashedToken)` | Splits `lookupId.secret` and compares the secret. Returns `false` for malformed input instead of throwing. |
| `parseToken(rawToken)` | Returns `{ lookupId, secret }` or `null`. |
| `parseTokenLookupId(rawToken)` | Returns the lookup id or `null`. |
| `assertJwtSecret(secret)` | Assertion helper: throws unless the value is a non-empty string of at least 32 characters. |
| `logAuditEvent(params, { auditDatabase?, logger? })` | Fire-and-forget audit writer. Returns immediately when no audit database is configured; swallows `create` failures and reports them to the optional `AuditErrorLogger`. |
| `defaultConfig` / `resolveConfig(overrides?)` | Configuration defaults and merge helper. |

> Services call `logAuditEvent` with only the audit adapter, so audit errors are silently dropped during normal service calls. Pass an `AuditErrorLogger` only when you call `logAuditEvent` yourself.

### Email templates

Three minimal HTML fragments are exported for adapter authors:

```ts
emailVerification(verificationLink: string): string
passwordReset(resetLink: string, expiresAt: string): string
oauthAccountLinked(provider: string): string
```

They return snippets, not complete HTML documents. Wrap them in your own email layout.

### Validators

Zod 4 schemas are exported for the HTTP layer. They are optional and are **not** applied by the services.

| Schema | Fields and rules |
|---|---|
| `registerSchema` | `username`: 3–30 chars; `email`: valid email; `password`: min 8 chars, at least one uppercase letter and one digit; `bio?`: 3–200 chars; `phoneNumber?`: 10–15 digits; `gender?`: `male \| female \| other`. Unknown keys are stripped. |
| `loginSchema` | `password`: min 1 char; `email?`: valid email; `username?`: string; refined so at least one of `email` or `username` is required. |
| `passwordForgotSchema` | `email`: valid email, required. |
| `passwordResetSchema` | `{ token, password }`: `token` is a non-empty string; `password` uses the same rules as registration. The core service input names the password field `newPassword`, so map it in your handler. |
| `resendVerificationSchema` | `email`: valid email, required. |
| `passwordChangeSchema` | `currentPassword`: min 1 char; `newPassword`: same password rules. |
| `profileSchema` | All fields optional: `username` 3–30; `bio` 3–200; `phoneNumber` 10–15 digits; `gender` enum. An empty object is valid. |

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
| `USER_EXISTS` | 400 | `register` (pre-check, lost reclaim, or `DuplicateKeyError` race) |
| `USER_CREATION_FAILED` | 500 | `register` (adapter returned no user) |
| `EMAIL_SEND_FAILED` | 500 | `register`, `forgotPassword` |
| `INVALID_TOKEN` | 400 | `verifyEmail`, `resetPassword` |
| `INVALID_TOKEN` | 401 | `verifyAccessToken` |
| `INVALID_CREDENTIALS` | 401 | `login` (unknown, locked, expired-unverified, or wrong password) |
| `INVALID_LOGIN_METHOD` | 400 | `login` (non-local account after a valid password) |
| `EMAIL_NOT_VERIFIED` | 401 | `login` (unverified local account after a valid password) |
| `EMAIL_NOT_VERIFIED` | 400 | `findOrCreateOAuthUser` (provider did not return a verified, non-synthetic email) |
| `MISSING_TOKEN` | 401 | `refresh` (empty raw token) |
| `REFRESH_TOKEN_NOT_FOUND` | 401 | `refresh` (invalid token, or `tokenVersion` missing/mismatched) |
| `REFRESH_TOKEN_EXPIRED` | 401 | `refresh` |
| `REFRESH_TOKEN_REUSE_DETECTED` | 401 | `refresh` (family revoked) |
| `REFRESH_TOKEN_CREATION_FAILED` | 500 | `login`, `refresh`, `oauthCallback` |
| `UNEXPECTED_ERROR_OCCURRED` | 500 | `refresh` (token's user no longer exists) |
| `USER_NOT_FOUND` | 404 | `getProfile`, `updateProfile`, `updatePassword`, `deleteAccount`, `linkOAuthAccount` |
| `SOCIAL_LOGIN_ACCOUNT` | 400 | `updatePassword` |
| `INVALID_CURRENT_PASSWORD` | 400 | `updatePassword` |
| `DUPLICATE_KEY` | 400 | `updateProfile`, `updatePassword`, and defensive handling in `login` and `forgotPassword` |
| `SESSION_CHANGED` | 401 | `updatePassword`, `linkOAuthAccount` (compare-and-set miss) |
| `OAUTH_FAILED` | 401 | `findOrCreateOAuthUser` (legacy synthetic account), `oauthCallback` |
| `OAUTH_INVALID_USER` | 401 | `oauthCallback` (provider id, verification, or email check failed) |
| `OAUTH_ACCOUNT_EXISTS` | 409 | `findOrCreateOAuthUser` (email collision or uniqueness race) |
| `OAUTH_LINK_INVALID` | 409 | `linkOAuthAccount` (different id already linked, id owned by another user, or uniqueness race) |

`AuthErrorCode` also declares `ACCOUNT_LOCKED`, `USER_DELETION_FAILED`, `MISSING_CREDENTIALS`, and `INVALID_EMAIL`. No shipped service currently throws them; they remain available for adapters or host code.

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
| Password hashing | bcrypt, 10 rounds by default (`passwordHashRounds`). Password fields are stripped from login/profile results. |
| Access token | JWT **HS256**, **15 minutes** by default, payload `{ id, email, username, tokenType: 'access', tokenVersion }`. `verifyAccessToken` rejects any other `tokenType` or missing/non-integer version; guards must compare the version with the stored user to enforce revocation. |
| JWT secret | Must be a non-empty string of **at least 32 characters**; checked before signing. |
| Refresh token | Opaque `lookupId.secret`; **7 days** by default; carries `tokenVersion`. Only the secret is bcrypt-hashed at rest. The 16-byte lookup id lets storage find the record before one constant-time bcrypt comparison. |
| Rotation | Every `refresh` atomically claims the old token and issues a successor in the same family with the same `tokenVersion`. A missing or mismatched version revokes the family. |
| Replay detection | Presenting an already-claimed token revokes the entire family. A post-issuance predecessor re-check closes the race between successor creation and family revocation. |
| Email verification | Single-use, 24 hours by default, atomic expiry-guarded consumption. Unknown, expired, and used tokens are indistinguishable (`INVALID_TOKEN`). Resend is cooldown-limited, rotates the token atomically, and expired unverified accounts are reclaimable after 7 days by default. |
| Password reset | Single-use, 1 hour by default, atomic expiry-guarded consumption, and token sent only in a URL fragment. All refresh tokens are revoked and `tokenVersion` advances before the password change completes, invalidating existing access tokens too. |
| Session revocation | Password reset, password change, and explicit OAuth linking increment `tokenVersion`; old access and refresh tokens stop working. Logout revokes the presented token family. |
| Login lockout | 5 failed attempts → 15-minute lock by default. Unknown, locked, and expired-unverified accounts compare against a dummy hash and return `INVALID_CREDENTIALS`, so account state is not a password oracle. An active lock is not extended by further failures. |
| Enumeration behavior | Unknown, locked, expired-unverified, and wrong-password logins all return `INVALID_CREDENTIALS`. Non-local and unverified accounts reveal their state only after a valid password. `forgotPassword` and `resendVerification` return generic outcomes. |
| OAuth linking | No automatic linking by email. New OAuth accounts require a provider-verified, non-synthetic email; collisions throw `OAUTH_ACCOUNT_EXISTS`. Linking is explicit via `linkOAuthAccount`, preserves the account's primary provider, notifies the owner, and revokes sessions. Callbacks reload the user and verify the provider id. |
| Adapter contract | Storage adapters declare `capabilities` asserted at runtime (`contractVersion: 1`, atomic compare-and-set, unique constraints, query operators). `@cred-kit/adapter-conformance` proves the semantics. |
| Audit isolation | Audit writes can never fail the operation that triggered them. |
| Transport | Not handled. Core returns raw tokens; cookie flags, CSRF, CORS, rate limits, and TLS belong to the host. |

**Deployment requirements for these guarantees:** atomic `findOneAndUpdate` implementations, unique indexes on username, email, refresh-token `lookupId`, and refresh-token `token`, a shared database across instances, and synchronized clocks. Run `@cred-kit/adapter-conformance` for custom storage adapters.

---

## Limitations

- **No email-change flow.** Neither local nor OAuth accounts can change their email address through core today.
- **OAuth signup requires a verified, real provider email.** Providers that do not return a verified email address are rejected with `EMAIL_NOT_VERIFIED`; the user can sign up locally first and link the provider explicitly.
- **Reset pages must read the URL fragment.** Reset tokens live in `#token=...`, which is never sent to the server in HTTP requests; the client reset page must parse it and submit the token in the request body.
- **Unverified reclaim is lazy in core.** Registration reclaims expired unverified accounts and MongoDB adds a partial TTL index, but other storage adapters should schedule cleanup for expired unverified users and tokens.

## Production checklist

- **Validate before calling services.** Use the exported schemas or your own rules. `register` will hash a 2-character password if you pass one, and `resetPassword` will accept it too.
- **Keep the JWT secret out of source control.** Generate at least 32 characters, rotate deliberately, and remember that rotating invalidates existing access tokens.
- **Store both tokens safely.** If you use cookies, set `httpOnly`, `secure` in production, an appropriate `sameSite` policy, and scope the refresh cookie narrowly. If you use headers or a body, protect them with the same care.
- **Configure `passwordResetPageUrl`.** Core has no default; pass an absolute `https://` page URL with no query/fragment. Read the token from the fragment on the client and send it in the request body.
- **Prove adapter semantics.** Declare the required capabilities, then run `@cred-kit/adapter-conformance` against your user and refresh-token adapters in your test suite. A read-then-write adapter silently breaks single-use and claim guarantees.
- **Translate uniqueness errors.** Map native duplicate errors to `DuplicateKeyError`; never leak driver errors into core.
- **Add indexes.** Unique username/email, refresh-token `lookupId` and `token`, plus indexes on `family`, `user`, and expiry cleanup are storage responsibilities.
- **Rate-limit at the edge.** Core implements lockout and a verification-resend cooldown, not request throttling. Add IP- and account-based limits to registration, login, resend, refresh, forgot-password, reset-password, and OAuth endpoints.
- **Handle send failures deliberately.** `register` keeps the pending user, clears `verificationSentAt`, and throws `EMAIL_SEND_FAILED`; `forgotPassword` clears the reset token and throws `EMAIL_SEND_FAILED`. `resendVerification` swallows send failures and responds generically.
- **Treat `forgotPassword` and `resendVerification` output as opaque.** Every branch returns the same message; do not forward audit metadata.
- **Link OAuth providers explicitly.** Use `linkOAuthAccount` from an authenticated flow. Do not build your own email-based linking; new OAuth logins only create accounts for verified, non-synthetic provider emails.
- **Enforce access-token revocation in guards.** Compare the JWT `tokenVersion` with the stored user on each request (and reject deleted or unverified users); `verifyAccessToken` alone checks signature and shape, not revocation.
- **Keep audit stores available but non-critical.** Never make an auth request depend on an audit write succeeding.
- **Log responsibly.** Do not log raw refresh tokens, verification tokens, reset tokens, passwords, or JWT secrets. Audit metadata from core contains reasons and identifiers, not credentials.
- **Clean up expired records.** Core enforces expiry on use and reclaims expired unverified accounts during registration; adapters/storage should also expire old refresh tokens, audit logs, and unverified users according to your retention policy.

---

## Testing

The package uses **Vitest** and runs entirely against in-memory fake adapters — no database, SMTP server, or network is required.

```bash
pnpm test        # vitest run
pnpm test:watch  # watch mode
```

Current state: **7 test files, 173 passing tests**, covering registration and reclaim, verification and resend, dummy-hash login and lockout, refresh rotation/version revocation and replay races, password reset, explicit OAuth linking and callbacks, profiles, audit pagination, token helpers, adapter contract assertions, and every exported validator. If the counts drift, the tests in `src/**/*.test.ts` are the source of truth.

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
│   │   └── audit.helper.ts       fire-and-forget audit writer
│   ├── services/
│   │   ├── auth.service.ts       register, verifyEmail, resendVerification,
│   │   │                         login, logout, refresh, forgot/resetPassword
│   │   ├── oauth.service.ts      findOrCreateOAuthUser, linkOAuthAccount,
│   │   │                         oauthCallback
│   │   ├── profile.service.ts    get/update profile, password, deletion
│   │   └── audit.service.ts      paginated audit-log listing
│   ├── templates/
│   │   └── email.templates.ts    verification, reset, OAuth-linked HTML fragments
│   ├── types/
│   │   ├── auth.types.ts         User, token, request/response types
│   │   ├── deps.types.ts         adapter interfaces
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
