# @cred-kit/express

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](https://github.com/NehanAhmed/cred-kit/blob/main/LICENSE)
[![Node.js >= 22](https://img.shields.io/badge/node-%3E%3D22-brightgreen.svg)](https://github.com/NehanAhmed/cred-kit/blob/main/packages/express/package.json)

Express 5 transport adapter for cred-kit: one mountable router for registration, login, OAuth, profiles, and audit logs.

> **Pre-1.0:** this package is version `0.3.0`. Its public API may change between minor versions.

## Overview

`@cred-kit/express` is the Express adapter for cred-kit. It returns an Express `Router` that implements the HTTP endpoints for authentication, profiles, and audit logs. The router owns routing, JSON and cookie parsing, request IDs, origin and CSRF protection, request validation, cookies, redirects, rate limiting, security auditing, and HTTP error mapping.

Authentication logic, token issuance, password and token hashing, refresh-token rotation, and audit writes are delegated to `@cred-kit/core`. When configured with MongoDB and email options, the adapter constructs the official `@cred-kit/mongo-storage` and `@cred-kit/smtp` implementations at startup. It can also accept prebuilt `@cred-kit/core` adapters for another backend.

What this package does not do:

- It does not create or start an HTTP server. You mount the returned router in your own Express app.
- It does not implement storage or email delivery itself. It constructs the sibling adapters or accepts yours.
- It does not provide CORS, helmet, HTTPS, or `trust proxy` configuration.
- It does not build email verification or reset links or host your frontend reset page. The bundled `@cred-kit/smtp` adapter builds verification links and core builds direct client password-reset links.
- Host routes that need authentication should use the exported `createAuthGuard`.

## Contents

- [Features](#features)
- [Requirements](#requirements)
- [Installation](#installation)
- [Quick start](#quick-start)
- [How it works](#how-it-works)
- [Configuration reference](#configuration-reference)
- [Mounting and base path](#mounting-and-base-path)
- [Routes reference](#routes-reference)
- [Response and error format](#response-and-error-format)
- [Cookies and sessions](#cookies-and-sessions)
- [OAuth setup](#oauth-setup)
- [Rate limiting](#rate-limiting)
- [Security notes](#security-notes)
- [Limitations and known constraints](#limitations-and-known-constraints)
- [Protecting your own routes](#protecting-your-own-routes)
- [TypeScript](#typescript)
- [Troubleshooting](#troubleshooting)
- [Testing and development](#testing-and-development)
- [Related packages](#related-packages)
- [Contributing](#contributing)
- [License](#license)

## Features

- A single `credExpress(config)` factory that returns a mountable Express 5 `Router` with a `close()` method.
- Registration, login, logout, refresh, email verification, resend-verification, forgot-password, and reset-password routes.
- Google and GitHub OAuth login and explicit authenticated account-linking routes, implemented with `fetch` and no Passport.
- Profile read, update, password change, account deletion, and paginated audit-log routes.
- Startup configuration validation with descriptive errors before any request is served, including storage adapter capability checks, email prefix/TTL agreement, cookie lifetimes and encryption keys, cross-site cookie requirements, and origin derivation.
- Built-in construction of `@cred-kit/mongo-storage` and `@cred-kit/smtp` from configuration, or injection of prebuilt `@cred-kit/core` adapters; MongoDB startup waits for model index initialization.
- Rotating refresh tokens in `httpOnly` cookies encrypted with AES-256-GCM and versioned HKDF keys (explicit `cookieEncryptionKey` or one derived from `jwtSecret`), with key rotation support, session versions checked against the stored user, and cookie clearing when core reports an invalid, expired, or replayed refresh token.
- Request IDs (`X-Request-Id` accepted when safe, otherwise generated) echoed on responses, JSON envelopes, audit records, logs, and email idempotency keys.
- Origin/Referer exact-origin checks and double-submit CSRF protection for unsafe requests, with best-effort security auditing of failures.
- Explicit OAuth linking with signed state bound to the signed-in user and provider, plus PKCE S256 state/verifier cookies; no automatic email linking and no provider flip on link.
- Router-scoped request-ID, `express.json()`, and `cookieParser()` middleware.
- Configurable rate limits with a broad limiter per route group and tighter per-route limiters (13 limiter/store-factory calls including health).
- JSON success and error envelopes, a single `AuthError` boundary, JSON responses for malformed or oversized request bodies, and `no-store`/`no-referrer` headers on token-bearing routes.
- Best-effort security audits for CSRF, origin, rate-limit, invalid-token, authorization, and OAuth-state failures.
- ESM-only package with bundled TypeScript declarations.

## Requirements

| Requirement          | Version                                       | Evidence                                                  |
| -------------------- | --------------------------------------------- | --------------------------------------------------------- |
| Node.js              | `>=22`                                        | `engines.node`; observed tsdown build target `node22.0.0` |
| Express              | `^5.2.1`                                      | `peerDependencies`; the router uses Express 5             |
| `@cred-kit/core`     | `0.2.0` in this repository (workspace-linked) | `dependencies`; installed automatically                   |
| `cookie-parser`      | `^1.4.7`                                      | `peerDependencies`; imported by the router                |
| `express-rate-limit` | `^8.5.2`                                      | `peerDependencies`; imported by the middleware            |
| `mongoose`           | `^9.7.0`                                      | `peerDependencies`; used by the bundled MongoDB adapter   |
| `nodemailer`         | `^10.5.0`                                     | `peerDependencies`; used by the bundled email adapter     |

The package is ESM-only (`"type": "module"`, build format `esm`). The published `exports` map has `types`, `import`, and `default` conditions and no CommonJS `require` condition.

## Installation

Install the adapter and its peer dependencies:

```bash
pnpm add @cred-kit/express express cookie-parser express-rate-limit mongoose nodemailer
```

`@cred-kit/core`, `@cred-kit/mongo-storage`, and `@cred-kit/smtp` are dependencies of `@cred-kit/express` and are installed automatically. `mongoose` and `nodemailer` are declared peers because the bundled adapters use those libraries. Install all peers in the host application; do not rely on a transitive copy.

## Quick start

```ts
import express from 'express';
import { credExpress } from '@cred-kit/express';

const app = express();

// Only needed when the app runs behind a proxy. The router reads req.ip for
// audit context and rate limiting.
app.set('trust proxy', 1);

const cred = await credExpress({
  database: { uri: process.env.MONGO_URI! },
  email: {
    EMAIL_FROM: 'no-reply@example.com',
    BACKEND_URL: 'https://api.example.com'
  },
  jwtSecret: process.env.JWT_SECRET!, // at least 32 characters
  clientUrl: 'https://app.example.com',
  backendUrl: 'https://api.example.com'
});

app.use('/api', cred);

const server = app.listen(3000);

const shutdown = async (): Promise<void> => {
  server.close();
  await cred.close();
};

process.on('SIGTERM', () => {
  void shutdown();
});
```

`credExpress` is asynchronous. It resolves the configuration, builds the configured database and email adapters, and awaits `ready()` for both `{ uri }` and `{ connection }` MongoDB storage, which waits for the connection and calls `init()` on the user, refresh-token, and audit models so indexes exist before the first request.

The mount path must match the configured `basePath` (default `/api`). See [Mounting and base path](#mounting-and-base-path).

## How it works

```text
request
  -> mounted cred-kit router
     -> request-ID middleware (X-Request-Id or generated UUID)
     -> express.json({ limit }) and cookieParser()
     -> optional /health (before origin and CSRF)
     -> origin protection on unsafe methods (Origin/Referer exact match)
     -> CSRF double-submit check on unsafe methods outside the five exemptions
     -> /auth/* or /profile/*
        -> rate limiter(s)
        -> Zod validation where a body is accepted
        -> requireAuth for protected routes
        -> controller
           -> @cred-kit/core service
              -> user / refresh-token / audit adapters
              -> email adapter
  -> error handler
```

| Layer                       | Responsibility                                                                                                                                                                  |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Host Express app            | HTTP server, `trust proxy`, CORS, helmet, HTTPS, global middleware order, 404 handling outside the router                                                                       |
| `@cred-kit/express` router  | Route table, request-ID/origin/CSRF middleware, request parsing, validation wiring, cookies, redirects, rate limiters, security audits, envelopes, error mapping                |
| `@cred-kit/express` runtime | Constructs `@cred-kit/mongo-storage` and `@cred-kit/smtp` from config, or passes prebuilt adapters through; forwards the logger; owns `close()`                                  |
| `@cred-kit/core`            | Registration, login, token issuance and verification, refresh rotation, OAuth user creation/linking, profile and audit operations                                                 |
| Storage and email adapters  | Persistence and delivery                                                                                                                                                        |

Controllers are thin. They read the request, call a core service with the dependency bundle, set or clear cookies, and send a response. Controllers do not query the database directly.

## Configuration reference

```ts
interface CredExpressConfig {
  database: CredDatabaseInput;
  email: CredEmailInput;
  jwtSecret: string;
  clientUrl: string;
  backendUrl: string;
  basePath?: string;
  oauth?: CredOAuthConfig;
  cookies?: CredCookieConfig;
  rateLimits?: CredRateLimitsInput;
  rateLimitStoreFactory?: CredRateLimitStoreFactory;
  core?: Partial<CredConfig>;
  jsonBodyLimit?: string;
  logger?: CredErrorLogger;
  health?: CredHealthConfig;
}
```

| Option                  | Type                  | Required | Default                                           | Description                                                                                                                    |
| ----------------------- | --------------------- | -------- | ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `database`              | `CredDatabaseInput`   | yes      | —                                                 | Mongo options (`{ uri }` or `{ connection }`, plus optional `mongooseOptions`/`auditRetentionMs`) or prebuilt `{ user, refreshToken, audit? }` adapters |
| `email`                 | `CredEmailInput`      | yes      | —                                                 | Email service options (`EMAIL_FROM`, `BACKEND_URL`, plus adapter options) or a prebuilt `EmailAdapter`                         |
| `jwtSecret`             | `string`              | yes      | —                                                 | JWT signing secret; core requires at least 32 characters                                                                       |
| `clientUrl`             | `string`              | yes      | —                                                 | Absolute `http`/`https` URL used as the prefix for verification, reset-page default, and OAuth redirects                       |
| `backendUrl`            | `string`              | yes      | —                                                 | Absolute `http`/`https` public API URL used to build OAuth callback URLs                                                       |
| `basePath`              | `string`              | no       | `/api`                                            | Public path where the router is mounted; must match `app.use(...)`; derives `authPathPrefix`                                   |
| `oauth`                 | `CredOAuthConfig`     | no       | `{}`                                              | Optional Google and GitHub credentials                                                                                         |
| `cookies`               | `CredCookieConfig`    | no       | see [Cookies and sessions](#cookies-and-sessions) | Cookie names, paths, lifetimes, encryption keys/versions, and flags                                                            |
| `rateLimits`            | `CredRateLimitsInput` | no       | `defaultCredRateLimits`                           | Per-limiter partial overrides                                                                                                  |
| `rateLimitStoreFactory` | `CredRateLimitStoreFactory` | no | in-memory store                                   | Factory for the rate-limit store. Called once per limiter with a distinct key prefix, so a shared backend keeps counters isolated. |
| `core`                  | `Partial<CredConfig>` | no       | core defaults                                     | Token lifetimes, bcrypt rounds, lockout policy, resend/reset cooldowns and hourly caps, unverified TTL, `passwordResetPageUrl`, audit retention/page sizes |
| `jsonBodyLimit`         | `string`              | no       | `10kb`                                            | JSON body limit for the mounted router                                                                                         |
| `logger`                | `CredErrorLogger`     | no       | `console`                                         | Object with an `error(...args)` method; forwarded to core, security auditing, and the bundled email service                   |
| `health`                | `CredHealthConfig`    | no       | enabled                                           | Health route toggle, optional async check, and rate-limit override                                                             |

`clientUrl` and `backendUrl` are exact-origin inputs: their origins form `allowedOrigins` for the Origin/Referer check. If they are cross-site, configuration requires `cookies.sameSite: 'none'` with `cookies.secure: true`.

### Database

`database` accepts one of three shapes:

```ts
// 1. Build the bundled MongoDB adapter from a URI.
database: {
  uri: process.env.MONGO_URI!,
  mongooseOptions: { maxPoolSize: 10 }, // optional ConnectOptions
  auditRetentionMs: 90 * 24 * 60 * 60 * 1000 // optional, defaults to core.auditRetentionMs
}

// 2. Build it from an existing Mongoose connection.
database: { connection: existingMongooseConnection }

// 3. Supply prebuilt core adapters.
database: {
  user: myUserAdapter,
  refreshToken: myRefreshTokenAdapter,
  audit: myAuditAdapter, // optional
}
```

For both `{ uri }` and `{ connection }`, the adapter creates a `@cred-kit/mongo-storage` instance and awaits `ready()` before returning the router. `ready()` awaits the connection and calls `init()` on the user, refresh-token, and audit models so indexes exist before traffic.

- `database.mongooseOptions` must be an object. For `{ uri }` it is forwarded to Mongoose and may override the production connection defaults; in production, remote `mongodb://` hosts must enable TLS (`?tls=true`, `?ssl=true`, `mongooseOptions.tls: true`, or `mongodb+srv://`) and insecure TLS options are rejected. It is ignored when a prebuilt `connection` is supplied.
- `database.auditRetentionMs` must be a positive integer and configures the audit-log TTL index. It defaults to `core.auditRetentionMs` (90 days).
- When `{ uri }` or `{ connection }` is used, bundled Mongo storage refuses to reuse an existing model with one of its model names (`CredUser`, `CredRefreshToken`, `CredAuditLog`) unless the existing schema carries the cred-kit model marker.
- `database.connection` must be a Mongoose `Connection`.

Prebuilt adapters must implement the `@cred-kit/core` interfaces `UserDatabaseAdapter` and `RefreshTokenDatabaseAdapter`; `audit` is optional and must implement `AuditDatabaseAdapter`, including `deleteMany`. At startup the resolver runs `assertUserAdapterContract` / `assertRefreshTokenAdapterContract`, checking the declared `capabilities` descriptor (`contractVersion: 1`, `atomicCompareAndSet`, `uniqueConstraints`, `queryOperators`) and every required method.

`database` cannot combine `uri`/`connection` with prebuilt adapters, and it cannot set both `uri` and `connection`.

If no audit adapter is supplied, core drops audit writes and `GET /profile/me/audit-logs` responds with `503`.

### Email

`email` accepts either email service options or a prebuilt `@cred-kit/core` `EmailAdapter`:

```ts
// Build the bundled @cred-kit/smtp service.
email: {
  EMAIL_FROM: 'no-reply@example.com',
  BACKEND_URL: 'https://api.example.com',
  // Additional fields are forwarded to @cred-kit/smtp's emailServiceOptions.
}

// Or supply a prebuilt adapter.
email: myEmailAdapter
```

When using service options, `EMAIL_FROM` must be a non-empty string and `BACKEND_URL` must be an absolute `http`/`https` URL without a query string or fragment; both are validated again by the bundled service (including single-address and control-character checks on `EMAIL_FROM`). Other fields are forwarded to `@cred-kit/smtp`, with these Express-specific rules:

- `authPathPrefix` is derived as `${basePath}/auth` (default `/api/auth`) and passed to the service so verification links match the mount path. If you set `email.authPathPrefix` explicitly, it must equal the derived value or startup fails. It controls verification links only.
- `resetTokenTtlMs` is derived from `core.resetTokenTtlMs` and passed to the service. If you set `email.resetTokenTtlMs` explicitly, it must equal `core.resetTokenTtlMs` or startup fails.
- `email.logger` must be an object when supplied; it defaults to the host `logger`, which is also forwarded to core and security auditing.
- Provider selection rules apply: `provider` must be explicit in production or when both `SMTP_HOST` and `RESEND_API_KEY` are configured; development auto-selects Resend when `RESEND_API_KEY` is set and SMTP otherwise.

An object with `sendEmailVerification` or `sendPasswordReset` is treated as a prebuilt adapter, and both methods are required. Optional notification methods (`sendOAuthAccountLinked`, `sendPasswordChanged`, `sendPasswordResetCompleted`, `sendAccountDeleted`, `sendNewLogin`) are used best-effort by core when present. Core passes idempotency keys as `${requestId}:${operation}`.

Password-reset links are built by core from `core.passwordResetPageUrl`, which defaults to `${clientUrl}/reset-password`. Configure an absolute `http`/`https` URL with no query or fragment when your reset page lives elsewhere. The token is appended as `#token=...` and is never sent in an API path or query string. The client reset page reads the fragment and submits the token in the JSON body of `POST /auth/reset-password`.

### Core tunables

`core` is a `Partial<CredConfig>` merged over core's defaults:

| Field                    | Default               | Meaning                                        |
| ------------------------ | --------------------- | ---------------------------------------------- |
| `accessTokenExpiry`      | `'15m'`               | Access-token lifetime passed to the JWT signer |
| `refreshTokenTtlMs`      | `604800000` (7 days)  | Refresh-token lifetime                         |
| `tokenHashRounds`        | `10`                  | bcrypt rounds for token secrets                |
| `passwordHashRounds`     | `10`                  | bcrypt rounds for passwords                    |
| `lockoutThreshold`       | `5`                   | Failed logins before lockout                   |
| `lockoutDurationMs`      | `900000` (15 minutes) | Lockout duration                               |
| `verificationTokenTtlMs` | `86400000` (24 hours) | Email-verification token lifetime              |
| `resetTokenTtlMs`        | `3600000` (1 hour)    | Password-reset token lifetime                  |
| `verificationResendCooldownMs` | `60000` (1 minute) | Minimum delay between verification resends |
| `verificationMaxSendsPerHour` | `5`             | Maximum verification emails per account per rolling hour |
| `unverifiedAccountTtlMs` | `604800000` (7 days)  | Unverified account retention before reclaim    |
| `passwordResetCooldownMs` | `60000` (1 minute)  | Minimum delay between password-reset emails    |
| `passwordResetMaxSendsPerHour` | `5`             | Maximum password-reset emails per account per rolling hour |
| `passwordResetPageUrl`   | `${clientUrl}/reset-password` (resolved in `resolveCredConfig`) | Absolute client reset page; token goes in `#token=` |
| `auditMaxLimit`          | `100`                 | Maximum audit-log page size                    |
| `auditDefaultLimit`      | `20`                  | Default audit-log page size                    |
| `auditMaxPage`           | `100`                 | Maximum accepted audit-log page number         |
| `auditRetentionMs`       | `7776000000` (90 days) | Audit-log retention; default for Mongo TTL when `database.auditRetentionMs` is unset |

### Validation and startup errors

Configuration is resolved before the router is built. Because `credExpress` is an async function, invalid configuration rejects the returned promise and no router is returned. Any resources already created during adapter setup are released before the error is rethrown.

Common messages:

| Condition                         | Error                                                                                                                                 |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Missing config object             | `@cred-kit/express: configuration object is required`                                                                                 |
| Missing database                  | `@cred-kit/express: "database" is required`                                                                                           |
| Unrecognized database shape       | `@cred-kit/express: "database" must provide MongoDB options ("uri" or "connection") or prebuilt adapters ("user" and "refreshToken")` |
| Mixed database input              | `@cred-kit/express: "database" cannot combine "uri"/"connection" options with prebuilt adapters`                                      |
| Both `uri` and `connection`       | `@cred-kit/express: "database" must set either "uri" or "connection", not both`                                                       |
| Missing email                     | `@cred-kit/express: "email" is required`                                                                                              |
| Unrecognized email shape          | `@cred-kit/express: "email" must provide email service options ("EMAIL_FROM" and "BACKEND_URL") or a prebuilt EmailAdapter`           |
| Missing or non-string secret      | `@cred-kit/express: "jwtSecret" is required and must be a string`                                                                     |
| Secret shorter than 32 characters | `@cred-kit/express: cred-kit: jwtSecret must be at least 32 characters`                                                                   |
| Bad URL                           | `@cred-kit/express: "clientUrl" must be an absolute URL, received "..."`                                                              |
| Non-HTTP URL                      | `@cred-kit/express: "clientUrl" must use http or https, received "..."`                                                               |
| URL with query or fragment        | `@cred-kit/express: "clientUrl" must not contain a query string or fragment`                                                          |
| Bad base path                     | `@cred-kit/express: "basePath" must start with "/", received "..."` / `"basePath" must be a plain URL path, received "..."`           |
| Bad database connection           | `@cred-kit/express: "database.connection" must be a Mongoose Connection`                                                              |
| Bad `mongooseOptions`             | `@cred-kit/express: "database.mongooseOptions" must be an object`                                                                     |
| Bad `auditRetentionMs`            | `@cred-kit/express: "database.auditRetentionMs" must be a positive integer, received "..."`                                           |
| Invalid same-site value           | `@cred-kit/express: "cookies.sameSite" must be "strict", "lax", or "none", received "..."`                                            |
| `sameSite: 'none'` without secure | `@cred-kit/express: "cookies.sameSite" cannot be "none" while "cookies.secure" is false`                                              |
| Cross-site URLs without `none`    | `@cred-kit/express: "clientUrl" and "backendUrl" are cross-site; configure "cookies.sameSite": "none" with "cookies.secure": true`    |
| Bad access cookie path            | `@cred-kit/express: "cookies.accessTokenPath" must start with "/"`                                                                    |
| Access cookie lifetime too long   | `@cred-kit/express: "cookies.accessTokenMaxAgeMs" cannot exceed the access-token lifetime (900000ms)`                                 |
| Refresh cookie lifetime too long  | `@cred-kit/express: "cookies.refreshTokenMaxAgeMs" cannot exceed "core.refreshTokenTtlMs" (604800000ms)`                              |
| Bad cookie encryption key         | `@cred-kit/express: "cookies.cookieEncryptionKey" must be a string of at least 32 characters`                                         |
| Bad previous key version          | `@cred-kit/express: "cookies.cookiePreviousEncryptionKeys" keys must be positive integers` / `cannot reuse the current key version (1)` |
| Mismatched email prefix           | `@cred-kit/express: "email.authPathPrefix" must match "/api/auth" derived from "basePath"`                                            |
| Mismatched email reset TTL        | `@cred-kit/express: "email.resetTokenTtlMs" must match "core.resetTokenTtlMs" (3600000ms)`                                            |
| Invalid email logger              | `@cred-kit/express: "email.logger" must be an object`                                                                                 |
| Invalid body limit                | `@cred-kit/express: "jsonBodyLimit" must be a size such as "10kb" or "1mb", received "..."`                                           |
| Invalid rate limit                | `@cred-kit/express: "rateLimits.login.max" must be a positive integer, received "0"`                                                  |
| Invalid logger                    | `@cred-kit/express: "logger" must expose an error(...args) method`                                                                    |
| Invalid reset page URL            | `@cred-kit/express: "core.passwordResetPageUrl" must be an absolute URL` / must use http or https / must not contain a query string or fragment |
| Missing adapter method            | `@cred-kit/express: "database.audit" adapter is missing required method(s): find, count, deleteMany`                                  |
| Missing/invalid adapter capability| `cred-kit: "user" adapter must declare capabilities` or `cred-kit: "user" adapter must declare contractVersion 1, ...`                  |

`clientUrl` and `backendUrl` are normalized by removing trailing slashes. `basePath` also has trailing slashes removed; `basePath: '/'` becomes an empty string, so the refresh cookie path becomes `/auth` and the default access-token path becomes `/`.

### Environment variables

The package reads only `process.env.NODE_ENV`. It is used for one decision: the default value of `cookies.secure` (`NODE_ENV === 'production'`). The package does not read `MONGO_URI`, `JWT_SECRET`, `CLIENT_URL`, `BACKEND_URL`, or any other variable. Reading environment variables and passing them into `credExpress` is the host application's job.

## Mounting and base path

Mount the router at the same path you configure as `basePath`. The default is `/api`.

Correct:

```ts
const cred = await credExpress({
  // ...
  basePath: '/v1'
});

app.use('/v1', cred);
```

Incorrect:

```ts
// basePath stays at its default `/api`, but the router is mounted at `/v1`.
const cred = await credExpress({
  // ...
});

app.use('/v1', cred);
```

`basePath` has these effects:

1. It scopes the refresh-token, OAuth state, and OAuth PKCE verifier cookies to `${basePath}/auth`, and defaults the access-token cookie path to `basePath` (`/` when `basePath` is `/`).
2. It is appended to `backendUrl` to build the OAuth callback URL: `${backendUrl}${basePath}/auth/{provider}/callback`.
3. It derives `authPathPrefix` as `${basePath}/auth`. When you use bundled `@cred-kit/smtp` options, Express passes this derived value so emailed verification links resolve. If you also set `email.authPathPrefix`, it must match the derived value; a mismatch fails startup rather than producing broken links.

```ts
// Router mounted at /v1: basePath derives authPathPrefix=/v1/auth.
const cred = await credExpress({
  // ...
  basePath: '/v1',
  email: {
    EMAIL_FROM: 'no-reply@example.com',
    BACKEND_URL: 'https://api.example.com'
    // Optional explicit value must equal the derived value:
    // authPathPrefix: '/v1/auth'
  }
});

app.use('/v1', cred);
```

An explicit `email.authPathPrefix: '/api/auth'` while mounting at `/v1` fails startup with `"email.authPathPrefix" must match "/v1/auth" derived from "basePath"`. Password-reset links are client links built from `core.passwordResetPageUrl` (default `${clientUrl}/reset-password`), not from `authPathPrefix` or `backendUrl`.

A mount at `/` works with `basePath: '/'`:

```ts
const cred = await credExpress({ /* ... */ basePath: '/' });
app.use('/', cred);
// Access-token path: /; refresh, OAuth-state, and PKCE cookie path: /auth
```

> **Warning:** If the mount path and `basePath` differ, the refresh cookie is scoped to a path the browser will not send to your routes. Refresh then fails with `401 Refresh token not found.` The OAuth callback URL registered with the provider will also point at the wrong path.

`backendUrl` is the public API base. Do not include `basePath` in it, because the adapter appends `basePath`:

```ts
// Correct: callback is https://api.example.com/api/auth/google/callback
backendUrl: 'https://api.example.com',
basePath: '/api',

// Wrong: callback becomes https://api.example.com/api/api/auth/google/callback
backendUrl: 'https://api.example.com/api',
basePath: '/api',
```

`clientUrl` is used verbatim as the redirect prefix after trailing slashes are removed. Email verification redirects to `${clientUrl}/login?verified=...`, OAuth success redirects to `${clientUrl}/auth/callback`, explicit link success redirects to `${clientUrl}/login?linked={provider}`, and failures redirect to `${clientUrl}/login?error=...`.

## Routes reference

All paths are relative to the mount point. With the default configuration, the full paths are `/api/auth/...` and `/api/profile/...`.

| Method   | Path                          | Access         | Limiters                   | Description                                                    |
| -------- | ----------------------------- | -------------- | -------------------------- | -------------------------------------------------------------- |
| `GET`    | `/health`                     | Public         | `health`                   | Check adapter health; does not set CSRF cookies                |
| `POST`   | `/auth`                       | Public         | `auth`, `register`         | Register a user; sends a verification email; `201`             |
| `POST`   | `/auth/login`                 | Public         | `auth`, `login`            | Log in with email or username plus password; sets cookies      |
| `POST`   | `/auth/logout`                | Refresh cookie | `auth`, `logout`           | Verify the refresh token, delete its whole family, and clear cookies |
| `POST`   | `/auth/refresh`               | Refresh cookie | `auth`, `refresh`          | Rotate the refresh token and issue a new access token          |
| `GET`    | `/auth/csrf-token`            | Public         | `auth`                     | Return the CSRF token and ensure the `csrfToken` cookie is set |
| `GET`    | `/auth/verify-email/:token`   | Public         | `auth`, `verifyEmail`      | Verify an email address; always redirects; sets `Cache-Control: no-store` and `Referrer-Policy: no-referrer` |
| `POST`   | `/auth/resend-verification`   | Public         | `auth`, `resendVerification` | Resend a verification email if eligible; generic response   |
| `POST`   | `/auth/forgot-password`       | Public         | `auth`, `forgotPassword`   | Request a reset link; always returns the same message          |
| `POST`   | `/auth/reset-password`        | Public         | `auth`, `resetPassword`    | Reset a password with `{ token, password }` in the body; sets `Cache-Control: no-store` |
| `GET`    | `/auth/google`                | Public         | `auth`, `oauth`            | Start Google OAuth login                                       |
| `GET`    | `/auth/google/link`           | Access cookie  | `auth`, `oauth`            | Start explicit Google linking for the signed-in user           |
| `GET`    | `/auth/google/callback`       | Public         | `auth`, `oauth`            | Finish Google OAuth login or explicit link                     |
| `GET`    | `/auth/github`                | Public         | `auth`, `oauth`            | Start GitHub OAuth login                                       |
| `GET`    | `/auth/github/link`           | Access cookie  | `auth`, `oauth`            | Start explicit GitHub linking for the signed-in user           |
| `GET`    | `/auth/github/callback`       | Public         | `auth`, `oauth`            | Finish GitHub OAuth login or explicit link                     |
| `GET`    | `/profile/me`                 | Access cookie  | `profile`                  | Return the current profile without `password`                  |
| `PUT`    | `/profile/me`                 | Access cookie  | `profile`, `profileUpdate` | Update profile fields                                          |
| `DELETE` | `/profile/me`                 | Access cookie  | `profile`                  | Delete the account and refresh tokens; clear cookies           |
| `POST`   | `/profile/me/change-password` | Access cookie  | `profile`, `profileUpdate` | Change the password using the current password                 |
| `GET`    | `/profile/me/audit-logs`      | Access cookie  | `profile`                  | Return paginated audit logs, newest first                      |

Unmatched paths fall through to the host app's 404 handler and Express's default HTML response.

### Request IDs

The first router middleware assigns a correlation id to every request. A trimmed `X-Request-Id` header is accepted when it is 1–128 characters matching `[A-Za-z0-9._:-]`; otherwise a UUID is generated. The id is stored on `req.credRequestId` and `res.locals.credRequestId`, echoed in the `X-Request-Id` response header, included as `requestId` in JSON envelopes, forwarded to core/audit records and logs, and used in email idempotency keys (`${requestId}:${operation}`). Zod `400 { errors }` responses and plain-text `429` responses do not include `requestId`.

### Origin protection

Before CSRF, every unsafe request (`POST`, `PUT`, `PATCH`, `DELETE`) is checked against `allowedOrigins` — the exact origins of `clientUrl` and `backendUrl`. `Origin` is checked first, then `Referer` when `Origin` is absent. A malformed or mismatched header returns `403` with the standard error envelope message `Invalid origin` and records a best-effort `authorization_failure` audit.

When `cookies.sameSite` is `strict` or `lax`, requests without either header are allowed (for non-browser clients). When `cookies.sameSite` is `none`, a verifiable `Origin` or `Referer` is required; missing headers are rejected. Safe methods (`GET`, `HEAD`, `OPTIONS`) are not checked, and `GET /health` is mounted before origin protection so probes are unaffected.

### CSRF protection

Every unsafe request (`POST`, `PUT`, `PATCH`, `DELETE`) outside the five exact exemptions must echo the `csrfToken` cookie in the `X-CSRF-Token` header. The router sets the cookie on any request and `GET /auth/csrf-token` also returns the token in the JSON envelope. The only exempt paths are `POST /auth`, `POST /auth/login`, `POST /auth/forgot-password`, `POST /auth/resend-verification`, and `POST /auth/reset-password`; everything else, including logout, refresh, and profile changes, is protected. A missing or mismatched token returns `403` with the standard error envelope message `Invalid CSRF token` and records a best-effort `csrf_failure` audit.

The cookie is deliberately not `httpOnly` so same-origin browser clients can read it from `document.cookie`. Cross-origin clients can call `GET /auth/csrf-token` and send the returned value in the header while keeping their cookies.

The OAuth routes are always mounted. Configuring `oauth.google` or `oauth.github` determines whether the flow can start; an unconfigured provider redirects to a login error.

### Request bodies

| Route                              | Fields                                                             | Rules                                                                                                                                                                                                                          |
| ---------------------------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `POST /auth`                       | `username`, `email`, `password`, `bio?`, `phoneNumber?`, `gender?` | `username` NFKC/trim/lowercase `[a-z0-9_.-]{3,30}` not reserved; valid email; password NFKC, 8–72 chars and UTF-8 bytes, at least one uppercase letter and one digit, not a common password; `bio` 3–200; `phoneNumber` 10–15 digits; `gender` is `male`, `female`, or `other` |
| `POST /auth/login`                 | `email?`, `username?`, `password`                                  | At least one of `email` or `username`; username normalized 1–30 chars; password 1–128 chars                                                                                                                                     |
| `POST /auth/resend-verification`   | `email`                                                            | Valid email                                                                                                                                                                                                                    |
| `POST /auth/forgot-password`       | `email`                                                            | Valid email                                                                                                                                                                                                                    |
| `POST /auth/reset-password`        | `token`, `password`                                                | Non-empty reset token; password follows the same policy as registration                                                                                                                                                        |
| `PUT /profile/me`                  | `username?`, `bio?`, `phoneNumber?`, `gender?`                     | Same username rule as registration; other fields same as registration; all fields optional                                                                                                                                     |
| `POST /profile/me/change-password` | `currentPassword`, `newPassword`                                   | Current password 1–128 chars (over 72 chars/bytes is treated as incorrect by core); new password follows the password policy                                                                                                     |

Schemas come from `@cred-kit/core` (`registerSchema`, `loginSchema`, `resendVerificationSchema`, `passwordForgotSchema`, `passwordResetSchema`, `profileSchema`, `passwordChangeSchema`). Unknown fields are stripped. Validation runs with a middleware that accepts any object with `safeParse`; the adapter does not import Zod directly. Core services independently enforce the username and password policy (`INVALID_USERNAME` / `INVALID_PASSWORD`), so bypassing HTTP validation does not relax the rules.

`logout` and `refresh` accept no body validation. The OAuth routes accept no JSON body.

### Auth examples

Register:

```http
POST /api/auth
Content-Type: application/json

{
  "username": "alice",
  "email": "alice@example.com",
  "password": "Password1"
}
```

```json
{
  "success": true,
  "message": "User registered successfully. Verify your email first.",
  "data": {}
}
```

Status: `201`.

Login:

```http
POST /api/auth/login
Content-Type: application/json

{ "email": "alice@example.com", "password": "Password1" }
```

```json
{
  "success": true,
  "message": "Logged in successfully",
  "data": {
    "user": {
      "id": "user-id",
      "email": "alice@example.com",
      "username": "alice",
      "provider": "local",
      "createdAt": "2026-01-01T00:00:00.000Z",
      "updatedAt": "2026-01-01T00:00:00.000Z"
    }
  }
}
```

The response also sets the access and refresh cookies.

Refresh:

```json
{ "success": true, "message": "Token refreshed successfully", "data": null }
```

Logout:

```json
{ "success": true, "message": "Logged out successfully", "data": null }
```

Email verification always redirects:

```text
GET /api/auth/verify-email/:token
302 Location: https://app.example.com/login?verified=true
```

A malformed, expired, or unknown token redirects to `https://app.example.com/login?verified=false`. Replaying the exact token that already verified the account is idempotent and redirects with `verified=true`; other/unknown tokens still fail. The route sets `Cache-Control: no-store` and `Referrer-Policy: no-referrer` and never returns a JSON error for a bad token.

Resend verification always returns the same response:

```json
{
  "success": true,
  "message": "If an account exists and is unverified, a verification email has been sent",
  "data": null
}
```

The response is identical for unknown emails, already-verified accounts, social accounts, expired unverified accounts, cooldown-limited requests, and hourly-cap-limited requests. The account-level cooldown defaults to one minute and the hourly cap to five verification emails.

Forgot password always returns the same response, whether or not the account exists, and whether or not the email send failed:

```json
{
  "success": true,
  "message": "If an account exists, a password reset link has been sent",
  "data": null
}
```

Core validates the reset page URL at startup, hashes token material even for unknown accounts, and enforces the same cooldown (default one minute) and hourly cap (default five emails) as resend verification. For an eligible account it persists the reset token and schedules delivery asynchronously, rolling back the token and counters best-effort if the send rejects. It never throws `EMAIL_SEND_FAILED` for send failures.

Reset password:

```http
POST /api/auth/reset-password
Content-Type: application/json

{ "token": "<token-from-fragment>", "password": "NewPassword1" }
```

```json
{ "success": true, "message": "Password reset successfully", "data": null }
```

If the reset token is invalid or expired, the response is `400` with `Invalid or expired token`. The route sets `Cache-Control: no-store`. A successful reset also invalidates existing access and refresh tokens.

Password-reset emails link directly to `${core.passwordResetPageUrl}#token=<token>`, which defaults to `${clientUrl}/reset-password#token=<token>`. No backend `GET /reset-password/:token` endpoint is involved and the token is never sent in a path or query string. The client reset page reads the fragment, collects the new password, and submits `{ token, password }` to `POST /api/auth/reset-password`. Change `core.passwordResetPageUrl` if your frontend reset page lives elsewhere.

### Profile and audit examples

Get profile:

```json
{
  "success": true,
  "message": "Profile fetched successfully",
  "data": {
    "id": "user-id",
    "username": "alice",
    "email": "alice@example.com",
    "provider": "local",
    "isVerified": true,
    "createdAt": "2026-01-01T00:00:00.000Z",
    "updatedAt": "2026-01-01T00:00:00.000Z"
  }
}
```

Update profile:

```http
PUT /api/profile/me
Content-Type: application/json

{ "bio": "hello there" }
```

```json
{
  "success": true,
  "message": "Profile updated successfully",
  "data": {
    "id": "user-id",
    "username": "alice",
    "email": "alice@example.com",
    "bio": "hello there"
  }
}
```

Change password returns `{ "success": true, "message": "Password updated successfully", "data": ... }`. A wrong current password returns `400` with `Current password is incorrect`.

Delete account returns:

```json
{ "success": true, "message": "Account deleted successfully", "data": null }
```

Audit logs accept `page` and `limit` query parameters. Non-numeric values are ignored, and core clamps the range (maximum 100, default 20). The response shape is:

```json
{
  "success": true,
  "message": "Audit logs fetched successfully",
  "data": {
    "logs": [],
    "pagination": { "page": 1, "limit": 20, "total": 0, "totalPages": 0 }
  }
}
```

Without an audit adapter, the route returns:

```json
{
  "success": false,
  "message": "Audit logging is not configured",
  "error": "Audit logging is not configured"
}
```

Status: `503`.

### OAuth routes

The six OAuth routes redirect rather than returning JSON. See [OAuth setup](#oauth-setup) for configuration, callback URLs, and outcomes.

## Response and error format

Successful JSON responses use:

```ts
interface ApiResponse<T = null> {
  success: boolean;
  message: string;
  data?: T;
  error?: string;
  requestId?: string;
}
```

```json
{
  "success": true,
  "message": "Logged in successfully",
  "data": { "user": { "id": "user-id" } }
}
```

Router JSON envelopes also include `requestId` matching the `X-Request-Id` response header (see [Request IDs](#request-ids)); examples below omit it for brevity. Zod validation `400 { errors }` responses and plain-text `429` rate-limit responses do not include it.

Errors use the same envelope, with `message` and `error` set to the same string:

```json
{
  "success": false,
  "message": "Invalid Credentials",
  "error": "Invalid Credentials",
  "requestId": "trace-123"
}
```

### AuthError handling

Controllers do not translate error codes. An `AuthError` thrown by `@cred-kit/core` is sent with the status code and message carried by the error:

```ts
sendError(res, error.message, error.statusCode);
```

The `AuthError.code` is not included in the HTTP body. The same code can carry different messages and statuses depending on where core throws it.

Observed responses:

| Core error code                | Status | Message                                               | Trigger                                   |
| ------------------------------ | ------ | ----------------------------------------------------- | ----------------------------------------- |
| `INVALID_CREDENTIALS`          | `401`  | `Invalid Credentials`                                 | Unknown, locked, expired-unverified, mismatched email/username, oversized password, or wrong password |
| `INVALID_LOGIN_METHOD`         | `400`  | Social-login message                                  | Valid password on a non-local account     |
| `EMAIL_NOT_VERIFIED`           | `401`  | `Please verify your email first.`                     | Valid password on an unverified account   |
| `USER_EXISTS`                  | `400`  | `User already exists`                                 | Duplicate registration                    |
| `INVALID_USERNAME`             | `400`  | `Username is not allowed`                             | Invalid/reserved username on registration or profile update |
| `INVALID_PASSWORD`             | `400`  | Policy message                                        | Password policy failure on registration, reset, or change |
| `EMAIL_SEND_FAILED`            | `500`  | Verification email failure message                    | Initial verification send failure during registration (forgot-password never throws it) |
| `MISSING_TOKEN`                | `401`  | `Refresh token not found.`                            | Refresh with no refresh cookie            |
| `REFRESH_TOKEN_NOT_FOUND`      | `401`  | `Invalid token.`                                      | Malformed/unknown token or stale version  |
| `REFRESH_TOKEN_REUSE_DETECTED` | `401`  | `Refresh token reuse detected. All sessions revoked.` | Replaying a rotated refresh token         |
| `INVALID_CURRENT_PASSWORD`     | `400`  | `Current password is incorrect`                       | Wrong password on change-password         |
| `SESSION_CHANGED`              | `401`  | `Your session changed. Please sign in and try again.` | Concurrent change during password/link CAS |
| `INVALID_TOKEN`                | `400`  | `Invalid or expired token`                            | Invalid password-reset token              |
| `OAUTH_ACCOUNT_EXISTS`         | `409`  | Collision message                                     | OAuth login for an existing email (redirected, not JSON) |
| `OAUTH_LINK_INVALID`           | `409`  | Conflict message                                      | Conflicting provider identity on explicit link |
| `OAUTH_FAILED`                 | `401`  | Failure message                                       | OAuth callback cannot complete            |

The auth middleware handles missing and invalid access tokens itself:

| Condition                                                       | Status | Message         |
| --------------------------------------------------------------- | ------ | --------------- |
| No access-token cookie                                          | `401`  | `Unauthorized`  |
| Invalid, expired, or non-access token                           | `401`  | `Invalid token` |
| User deleted, unverified, or `tokenVersion` does not match     | `401`  | `Invalid token` |
| Session lookup throws                                           | `401`  | `Invalid token` |

Other errors:

| Condition                 | Status | Body                                                                                           |
| ------------------------- | ------ | ---------------------------------------------------------------------------------------------- |
| Origin/Referer failure    | `403`  | `{ "success": false, "message": "Invalid origin", ... }`                                       |
| CSRF failure              | `403`  | `{ "success": false, "message": "Invalid CSRF token", ... }`                                   |
| Zod validation failure    | `400`  | `{ "errors": [ ...issues ] }` (no `requestId`)                                                  |
| Malformed JSON            | `400`  | `{ "success": false, "message": "Invalid JSON body", "error": "Invalid JSON body" }`           |
| Body over `jsonBodyLimit` | `413`  | `{ "success": false, "message": "Request body too large", "error": "Request body too large" }` |
| Unhandled error           | `500`  | `{ "success": false, "message": "Internal server error", "error": "Internal server error" }`   |
| No audit adapter          | `503`  | `{ "success": false, "message": "Audit logging is not configured", ... }`                      |

Unhandled errors are logged through `logger.error('@cred-kit/express: unhandled request error', sanitizedError)` (using core's `sanitizeErrorForLog` with the request id) and reduced to a generic `500`. Error details are not sent to the client. If response headers have already been sent, the error is passed to the host app's error handler.

### Validation errors

Validation failures are the one response that does not use the success/error envelope:

```json
{
  "errors": [
    {
      "code": "invalid_type",
      "path": ["username"],
      "message": "Invalid input: expected string, received undefined"
    }
  ]
}
```

Status: `400`. The body is the `issues` array from the schema's `safeParse` result.

### Rate-limit responses

Rate-limit responses are not JSON. The body is the limiter's configured `message` string and the status is `429`:

```text
Too many login attempts, please try again in 15 minutes.
```

Express sends this as `text/html; charset=utf-8` with the default string response. Rate-limit headers (including `Retry-After` when applicable) are present. Clients should not assume the normal JSON envelope on `429`. A best-effort `rate_limit_blocked` audit event is recorded with the limiter message, method, and path.

### Redirects

| Flow               | Condition                                              | Redirect                                          |
| ------------------ | ------------------------------------------------------ | ------------------------------------------------- |
| Email verification | Success                                                | `${clientUrl}/login?verified=true`                |
| Email verification | Invalid, expired, or used token                        | `${clientUrl}/login?verified=false`               |
| OAuth start        | Provider not configured                                | `${clientUrl}/login?error={provider}_auth_failed` |
| OAuth callback     | State missing, mismatched, or invalid link state        | `${clientUrl}/login?error=oauth_state_mismatch`   |
| OAuth callback (login) | Email matches an existing account                  | `${clientUrl}/login?error=oauth_account_exists`   |
| OAuth callback     | Provider error, missing code, or profile fetch failure | `${clientUrl}/login?error={provider}_auth_failed` |
| OAuth callback     | Core could not create or complete the user             | `${clientUrl}/login?error=oauth_failed`           |
| OAuth callback     | Explicit link failed                                   | `${clientUrl}/login?error=oauth_link_failed`      |
| OAuth success      | Login (new or existing provider identity)              | `${clientUrl}/auth/callback`                      |
| OAuth success      | Explicit link completed                                | `${clientUrl}/login?linked={provider}`            |

## Cookies and sessions

| Cookie               | Default name          | Path                                                                | Max-Age                                                                   | Flags                                                                       |
| -------------------- | --------------------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Access token         | `token`               | `cookies.accessTokenPath` (default `basePath`, or `/` at root)      | `cookies.accessTokenMaxAgeMs` (default 15 minutes)                        | `httpOnly`, `sameSite` from config (default `strict`), `secure` from config |
| Refresh token        | `refreshToken`        | `${basePath}/auth`                                                  | `cookies.refreshTokenMaxAgeMs` (default `core.refreshTokenTtlMs`, 7 days) | `httpOnly`, `sameSite` from config (default `strict`), `secure` from config |
| OAuth state          | `oauth_state`         | `${basePath}/auth`                                                  | 10 minutes                                                                | `httpOnly`, `sameSite=lax`, `secure` from config                            |
| OAuth PKCE verifier  | `oauth_code_verifier` | `${basePath}/auth`                                                  | 10 minutes                                                                | `httpOnly`, `sameSite=lax`, `secure` from config                            |
| CSRF token           | `csrfToken`           | `/`                                                                 | `cookies.refreshTokenMaxAgeMs` (7 days by default)                        | `httpOnly: false`, `sameSite` from config, `secure` from config             |

`secure` defaults to `NODE_ENV === 'production'`. It is not automatically enabled for HTTPS in other environments; set `cookies.secure: true` explicitly when serving over HTTPS outside production.

Cookie options:

| Option                          | Default                     | Notes                                                                                       |
| ------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------- |
| `accessTokenName`               | `token`                     | Must be a non-empty string                                                                  |
| `refreshTokenName`              | `refreshToken`              | Must be a non-empty string                                                                  |
| `secure`                        | `NODE_ENV === 'production'` | Boolean                                                                                     |
| `sameSite`                      | `strict`                    | `strict`, `lax`, or `none`                                                                  |
| `domain`                        | unset                       | Optional cookie domain                                                                      |
| `accessTokenPath`               | `basePath` (`/` at root)    | Must start with `/`                                                                         |
| `accessTokenMaxAgeMs`           | `900000`                    | Positive integer; cannot exceed the access-token lifetime (`core.accessTokenExpiry`)        |
| `refreshTokenMaxAgeMs`          | `core.refreshTokenTtlMs`    | Positive integer; cannot exceed `core.refreshTokenTtlMs`                                    |
| `cookieEncryptionKey`           | derived from `jwtSecret`    | Optional string of at least 32 characters used to derive the AES-256-GCM refresh-token key  |
| `cookieKeyVersion`              | `1`                         | Positive integer written into the cookie prefix (`v${version}`)                             |
| `cookiePreviousEncryptionKeys`  | none                        | Map of positive integer version to key string (at least 32 chars); may not reuse the current version |

> **Warning:** `cookies.sameSite: 'none'` requires `cookies.secure: true`, and cross-site `clientUrl`/`backendUrl` pairs require that combination. Configuration rejects invalid combinations at startup.

The refresh token, OAuth state, and PKCE verifier cookies are scoped to `${basePath}/auth`, so they are not sent on profile requests and are not shared with the rest of your app. The access token follows `cookies.accessTokenPath`, which defaults to `basePath` (`/` at root), so with the default `/api` mount it is sent to `/api/*` and not to unrelated host paths. The CSRF cookie is scoped to `/`.

OAuth callback login cookies (and refresh/logout cookies) use the configured `cookies.sameSite`; there is no hard-coded `lax` override for auth cookies. Only the short-lived `oauth_state` and `oauth_code_verifier` cookies use `lax` so they survive the provider redirect back to the callback.

#### Refresh-token cookie encryption

The refresh cookie is encrypted with AES-256-GCM. Its format is `v${cookieKeyVersion}.${iv}.${tag}.${ciphertext}` (base64url components), authenticated with additional data bound to the cookie context. The key is derived with HKDF-SHA256 from `cookies.cookieEncryptionKey` when set, or from `jwtSecret` with a cookie-specific context when unset, so the cookie key is separated from the JWT signing key.

To rotate keys, set a new `cookies.cookieEncryptionKey` (or `jwtSecret`), keep the old key in `cookies.cookiePreviousEncryptionKeys` under its previous `cookieKeyVersion`, and increment `cookieKeyVersion`. New cookies use the current version; decryption tries the version named in the cookie (current or previous keys). Legacy unversioned 3-part cookies (encrypted from the old SHA-256-derived `jwtSecret` key) still decrypt and are replaced on the next refresh. Reusing the current version in `cookiePreviousEncryptionKeys` is rejected at startup.

The access/refresh max-age limits are validated at startup, but the JWT and cookie lifetimes remain separate settings: `core.accessTokenExpiry` controls the JWT, `cookies.accessTokenMaxAgeMs` controls the cookie, and `core.refreshTokenTtlMs` controls the refresh token while `cookies.refreshTokenMaxAgeMs` controls its cookie.

Logout clears both auth cookies. Account deletion clears both auth cookies. A refresh failure with a token present clears both cookies when core reports one of these codes:

- `REFRESH_TOKEN_NOT_FOUND`
- `REFRESH_TOKEN_EXPIRED`
- `REFRESH_TOKEN_REUSE_DETECTED`
- `UNEXPECTED_ERROR_OCCURRED`

Other refresh errors leave the cookies in place so the client can retry.

The token lifetimes and cookie lifetimes are configured separately:

- The JWT's lifetime comes from `core.accessTokenExpiry` (default `15m`).
- The access cookie's lifetime comes from `cookies.accessTokenMaxAgeMs` (default `900000`).
- The refresh token's lifetime comes from `core.refreshTokenTtlMs` (default 7 days).
- The refresh cookie's lifetime comes from `cookies.refreshTokenMaxAgeMs`, which defaults to `core.refreshTokenTtlMs`.

If you override one side, keep the other side consistent. Setting `cookies.accessTokenMaxAgeMs` does not change the JWT expiry, and setting `core.accessTokenExpiry` does not change the cookie max-age.

Refresh rotation and replay detection are performed by `@cred-kit/core`. This adapter stores the returned tokens in cookies. A replayed refresh token produces `401 Refresh token reuse detected. All sessions revoked.` and clears the cookies.

## OAuth setup

Google and GitHub are implemented with `fetch`; Passport is not used and there is no global strategy registry.

```ts
const cred = await credExpress({
  // ...
  oauth: {
    google: {
      clientId: process.env.GOOGLE_OAUTH_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_OAUTH_CLIENT_SECRET!
    },
    github: {
      clientId: process.env.GITHUB_OAUTH_CLIENT_ID!,
      clientSecret: process.env.GITHUB_OAUTH_CLIENT_SECRET!
    }
  }
});
```

A provider is enabled only when both `clientId` and `clientSecret` are non-empty strings.

Register these callback URLs with the providers:

```text
{backendUrl}{basePath}/auth/google/callback
{backendUrl}{basePath}/auth/github/callback
```

With the defaults, that is:

```text
https://api.example.com/api/auth/google/callback
https://api.example.com/api/auth/github/callback
```

Provider details:

| Provider | Authorization endpoint                         | Scope/parameters                                                                                      |
| -------- | ---------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Google   | `https://accounts.google.com/o/oauth2/v2/auth` | `openid email profile`, `access_type=online`, `prompt=select_account`, PKCE `code_challenge`/`S256`  |
| GitHub   | `https://github.com/login/oauth/authorize`     | `user:email`, PKCE `code_challenge`/`S256`                                                            |

State and PKCE handling:

1. `GET /auth/{provider}` generates 32 random bytes as a hex state value and a random PKCE code verifier, derives the S256 `code_challenge`, and includes both in the provider authorization URL.
2. `GET /auth/{provider}/link` requires a valid access cookie (`requireAuth`) and builds a signed state `link.<base64url payload>.<HMAC-SHA256>` using the JWT secret. The payload is bound to the authenticated user id, the provider, an expiry, and a random nonce; it is valid for 10 minutes.
3. The state is stored in the `oauth_state` cookie and the verifier in the `oauth_code_verifier` cookie (both `httpOnly`, `sameSite=lax`, path `${basePath}/auth`, 10 minutes, `secure` from config). The state is sent to the provider as `state`; the challenge is sent as `code_challenge` + `code_challenge_method=S256`.
4. `GET /auth/{provider}/callback` checks the state first (timing-safe comparison of the cookie and query value) and clears both state and verifier cookies once the state matches. Missing, unequal, or invalid/expired state redirects to `${clientUrl}/login?error=oauth_state_mismatch` (in the link flow, state mismatch does the same; other link failures redirect `oauth_link_failed`).
5. A missing verifier redirects with `oauth_state_mismatch` for login or `oauth_link_failed` for linking. The verifier is sent as `code_verifier` in the token exchange.

Both OAuth cookies follow `cookies.secure`, which defaults to `NODE_ENV === 'production'`. OAuth therefore works over plain HTTP on a non-localhost development origin when `cookies.secure` is `false`; production deployments should keep it `true` and serve over HTTPS.

OAuth outcomes:

| Outcome                                                                   | Redirect                                          |
| ------------------------------------------------------------------------- | ------------------------------------------------- |
| Login success                                                             | `${clientUrl}/auth/callback`                      |
| Explicit link success                                                     | `${clientUrl}/login?linked={provider}`            |
| State missing, mismatched, or invalid link state                          | `${clientUrl}/login?error=oauth_state_mismatch`   |
| Provider not configured                                                   | `${clientUrl}/login?error={provider}_auth_failed` |
| Provider returned an error, no code, or the token/profile exchange failed | `${clientUrl}/login?error={provider}_auth_failed` |
| Login email already belongs to an account                                 | `${clientUrl}/login?error=oauth_account_exists`   |
| Link failed (conflict, session changed, provider error)                   | `${clientUrl}/login?error=oauth_link_failed`      (except state mismatch) |
| Other login failure (unverified/missing provider email, core failure)      | `${clientUrl}/login?error=oauth_failed`           |

On login success, the callback sets the access and refresh cookies using the configured `cookies` policy (`sameSite`, `secure`, paths) and redirects to `${clientUrl}/auth/callback`. On link success, core advances `tokenVersion` and revokes refresh tokens, so the callback clears both auth cookies and redirects to `${clientUrl}/login?linked={provider}`; the user signs in again.

The profile passed to core contains `provider`, `profileId`, `email`, `displayName`, `avatar`, and `isEmailVerified`.

- Google sets `isEmailVerified` to true only when an email is present and Google reports `email_verified: true`.
- GitHub reads `/user/emails` and selects a verified primary address, falling back to any verified address. It ignores the unverified public email from `/user`. `isEmailVerified` is true when a verified email was found.

OAuth login never links by email automatically. A new OAuth account requires a provider-verified, non-synthetic email; if the verified email already belongs to an account, login redirects with `oauth_account_exists`. To add a provider to an existing account, sign in first and start the explicit link route (`/auth/google/link` or `/auth/github/link`). Linking attaches the provider identity without changing the account's `provider` field, so local password login keeps working; sessions are revoked and the owner receives a best-effort `sendOAuthAccountLinked` notification when that adapter method is implemented. Starting a link while signed in requires an access token that passes the session version check. The callback treats core's user result as a hint and reloads/validates the stored provider-linked identity before returning `PublicUser`; login and link outcomes are best-effort new-login/linked notifications where supported.

Provider requests time out after 10 seconds. Provider and core failures are logged through `logger` with the provider name, and the client receives a redirect rather than a JSON error.

## Rate limiting

Rate limiters are created from `rateLimits` merged over `defaultCredRateLimits`.

| Key              | Window     | Max | Applies to                                            |
| ---------------- | ---------- | --- | ----------------------------------------------------- |
| `auth`           | 15 minutes | 20  | Every `/auth/*` request, including OAuth              |
| `login`          | 15 minutes | 5   | `POST /auth/login`                                    |
| `register`       | 60 minutes | 3   | `POST /auth`                                          |
| `forgotPassword` | 60 minutes | 3   | `POST /auth/forgot-password`                          |
| `refresh`        | 15 minutes | 10  | `POST /auth/refresh`                                  |
| `verifyEmail`    | 15 minutes | 10  | `GET /auth/verify-email/:token`                       |
| `resendVerification` | 15 minutes | 5 | `POST /auth/resend-verification`                    |
| `resetPassword`  | 15 minutes | 5   | `POST /auth/reset-password`                           |
| `logout`         | 15 minutes | 20  | `POST /auth/logout`                                   |
| `oauth`          | 15 minutes | 10  | All OAuth routes                                      |
| `profile`        | 15 minutes | 50  | Every `/profile/*` request                            |
| `profileUpdate`  | 15 minutes | 50  | `PUT /profile/me`, `POST /profile/me/change-password` |
| `health`         | 60 seconds | 30  | `GET /health`                                         |

The health limiter is separate and does not share the `auth` or `profile` budget. It is configured through `health.rateLimit`.

Each rule accepts a partial override:

```ts
rateLimits: {
  login: { max: 10, windowMs: 10 * 60 * 1000 },
  register: { message: 'Registration is temporarily limited.' },
}
```

A route passes through the broad group limiter and its route-specific limiter, so the tighter budget applies. For example, login is counted by both `auth` (20 per 15 minutes) and `login` (5 per 15 minutes).

The limiters use `express-rate-limit` with `standardHeaders: true` and `legacyHeaders: false`. By default each limiter uses `express-rate-limit`'s in-memory store. Counters are not shared across processes or hosts. If you run multiple instances, each instance enforces its own counters.

To share counters across processes, pass a `rateLimitStoreFactory` that returns a shared store instance (e.g., `@cred-kit/rate-limit-redis` or a custom `Store` implementation). The factory receives a distinct `keyPrefix` for each limiter so a shared backend can keep counters isolated:

```ts
import { rateLimit } from 'express-rate-limit';
import RedisStore from 'rate-limit-redis';
import { createClient } from 'redis';

const redis = createClient({ url: process.env.REDIS_URL });
await redis.connect();

const cred = await credExpress({
  // ...
  rateLimitStoreFactory: (keyPrefix) =>
    new RedisStore({
      prefix: `cred:rl:${keyPrefix}:`,
      sendCommand: (...args) => redis.sendCommand(args)
    })
});
```

The factory is called once per limiter (13 total: the 12 route limiters plus `health`), so each limiter gets its own store instance. `express-rate-limit` rejects sharing a single store instance between multiple limiters. The `keyPrefix` values are stable per limiter (`auth`, `login`, `register`, `forgot-password`, `refresh`, `verify-email`, `resend-verification`, `reset-password`, `logout`, `oauth`, `profile`, `profile-update`, `health`), so Redis keys never collide across limiters.

Blocked requests keep the plain-text `429` response but also record a best-effort `rate_limit_blocked` security audit event (limiter message, method, path) without changing the limiter keys or counters.

> **Note:** Rate-limit keys are based on `req.ip`. The router does not set `trust proxy`. If the app runs behind a proxy, set `app.set('trust proxy', ...)` on the host so limits and audit IPs see the client address rather than the proxy address.

## Security notes

What the package does:

- Rejects invalid configuration at startup, including a JWT secret shorter than 32 characters, cross-site URLs without `sameSite: 'none'` + `secure: true`, cookie lifetimes exceeding token lifetimes, bad cookie encryption keys/versions, mismatched email prefix/TTL, and malformed storage adapter capabilities.
- Stores access and refresh tokens in `httpOnly` cookies; refresh tokens are encrypted with AES-256-GCM using HKDF-derived, versioned keys with rotation support. `secure` defaults to production and `sameSite` defaults to `strict` (configurable to `lax`/`none`).
- Uses `sameSite=lax` only for the short-lived OAuth state and PKCE verifier cookies; auth cookies use the configured policy, including on OAuth callback.
- Generates a random 32-byte OAuth state value for login, a signed user/provider-bound state for explicit linking, and PKCE S256 verifier/challenge pairs; verifies state timing-safely against `httpOnly` cookies and clears the state/verifier cookies after a state match.
- Verifies access tokens on protected routes and host guards against the stored user: the account must exist, be verified, and match the JWT `tokenVersion`, so password reset/change, explicit OAuth linking, and account deletion revoke existing access tokens.
- Issues a double-submit CSRF token cookie and requires `X-CSRF-Token` on unsafe requests outside the five exact session/recovery exemptions, returning `403` and recording a best-effort security audit on failure.
- Protects unsafe requests with exact-Origin/Referer checks against `clientUrl` and `backendUrl` origins; malformed/mismatched headers return `403 Invalid origin` and record an `authorization_failure` audit. Missing headers are allowed unless `sameSite` is `none`.
- Assigns request IDs (safe `X-Request-Id` or generated UUID) echoed on responses, envelopes, audit records, logs, and email idempotency keys.
- Applies rate limits to every auth, profile, and health route and records best-effort `rate_limit_blocked` audits on `429`.
- Mounts `GET /health` before origin and CSRF middleware, so health probes do not set CSRF cookies and are unaffected by origin checks.
- Forwards `req.ip`, the `user-agent` header, and the request id to core for audit logging; records best-effort security audits for CSRF, origin, rate-limit, invalid/missing access token, authorization, and OAuth state/verifier failures using sanitized metadata.
- Sets `Cache-Control: no-store` on email-verification redirects and password-reset responses, plus `Referrer-Policy: no-referrer` on verification redirects.
- Uses core's password/username policy (NFKC, 8–72 chars and bytes, uppercase + digit, common-password screen; canonical lowercase `[a-z0-9_.-]{3,30}` non-reserved usernames) and canonical anti-enumeration responses for forgot-password and resend-verification.
- Returns a generic `500 Internal server error` for unhandled errors, logs sanitized errors, and does not include internal error details in the response.

What remains the host application's responsibility:

- Serving the API over HTTPS and setting `cookies.secure` appropriately.
- Configuring `trust proxy` when behind a proxy.
- CORS. The package does not add a CORS middleware.
- Helmet or other security headers. The package does not add helmet.
- Storing `JWT_SECRET`, OAuth client secrets, database credentials, and SMTP credentials securely.
- Keeping the JWT secret at least 32 characters long.
- Database security, backups, and email deliverability.

### Host setup example

```ts
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { credExpress } from '@cred-kit/express';

const app = express();

// Host-level middleware — runs before the cred-kit router.
app.use(helmet());
app.use(
  cors({
    origin: process.env.CLIENT_URL!,
    credentials: true,
  }),
);

// Trust the first proxy hop so audit IPs and rate limits see the client address.
app.set('trust proxy', 1);

const cred = await credExpress({
  // ... your config here
});

app.use('/api', cred);
```

Install the required peer packages yourself; they are not included in this adapter:

```bash
pnpm add cors helmet
pnpm add -D @types/cors @types/helmet
```

The 10 KB default JSON body limit applies to the whole mounted router. Increase `jsonBodyLimit` only if a cred-kit request body actually needs it.

## Limitations and known constraints

- **ESM-only.** The build produces `dist/index.mjs` and `dist/index.d.mts`; `exports` has no `require` condition.
- **Manual base path.** `basePath` is not derived from `req.baseUrl`. You must pass the mount path or use the default `/api`.
- **Email links follow config.** Verification links use `${backendUrl}${basePath}/auth/verify-email/...`; Express derives `email.authPathPrefix` from `basePath` and rejects an explicitly mismatched value at startup. Reset links are built by core from `core.passwordResetPageUrl` (default `${clientUrl}/reset-password#token=...`).
- **OAuth linking requires shared JWT secrets.** Signed link state is verified with `jwtSecret`, so every process serving callbacks must share the same secret.
- **Reset page is host-owned.** The client page must read the token from `#token=...` and submit it in the body of `POST /auth/reset-password`.
- **OAuth routes always exist.** A provider that is not configured redirects to `${clientUrl}/login?error={provider}_auth_failed` instead of returning 404.
- **Database options are scoped.** For `{ uri }` and `{ connection }`, only those fields plus optional `mongooseOptions` (URI connections only) and `auditRetentionMs` are passed to `@cred-kit/mongo-storage`; unknown properties on the same object are ignored.
- **No configurable OAuth scopes, endpoints, or timeout.** Google and GitHub use fixed endpoints, scopes, and a 10-second timeout.
- **No CORS, helmet, or proxy configuration.** These are host responsibilities.
- **No catch-all route.** Unmatched paths fall through to the host app's 404 handling.
- **Audit logs depend on the audit adapter.** Without one, writes are dropped and the audit route returns `503`. Audit writes are fire-and-forget through a sequential queue bounded at 1000 pending events; excess events are dropped and stats are exposed by the adapter.
- **No cross-collection transactions.** Refresh-token rotation claims the predecessor with an atomic single-document compare-and-set and then creates the successor; it does not use a MongoDB transaction across collections.
- **No durable email outbox.** Reset-password delivery is scheduled asynchronously after the token is persisted and rolled back best-effort if the send rejects; there is no persistent retry queue. Notification emails are best-effort.
- **Separate token and cookie lifetimes.** `core.accessTokenExpiry` and `cookies.accessTokenMaxAgeMs` are independent within startup validation, as are `core.refreshTokenTtlMs` and `cookies.refreshTokenMaxAgeMs`.
- **JSON only.** The router mounts `express.json()` and `cookie-parser`; it does not mount a URL-encoded body parser.
- **Health defaults to a liveness response.** Configure `health.check` to call your dependencies if you want the route to verify them; a rejected check returns `503`.
- **Pre-1.0.** The public API may change between minor versions.

## Protecting your own routes

`createAuthGuard` applies the same access-token verification and session-validity check the router uses to any host route. It reads the access-token cookie itself, so you do not need to mount `cookie-parser` first, and it sets `req.user` to the verified payload. You must supply either the `userDatabase` adapter or a custom `verifySession` callback.

```ts
import express from 'express';
import { createAuthGuard } from '@cred-kit/express';
import { userDatabase } from './adapters.js';

const app = express();

app.get(
  '/dashboard',
  createAuthGuard({ jwtSecret: process.env.JWT_SECRET!, userDatabase }),
  (req, res) => {
    // req.user is typed as JWTPayload | undefined; the guard guarantees it here.
    res.json({ id: req.user!.id, email: req.user!.email });
  }
);
```

Options:

| Option          | Type                                       | Default   | Description                                                                                  |
| --------------- | ------------------------------------------ | --------- | -------------------------------------------------------------------------------------------- |
| `jwtSecret`     | `string`                                   | required  | HS256 signing secret; must be at least 32 characters                                         |
| `cookieName`    | `string`                                   | `'token'` | Access-token cookie name, matching `cookies.accessTokenName`                                 |
| `userDatabase`  | `UserDatabaseAdapter`                      | —         | Checks that the user exists, is verified, and has the same `tokenVersion` as the token      |
| `verifySession` | `(payload: JWTPayload) => Promise<boolean>` | —         | Custom revocation/session check; takes precedence if both it and `userDatabase` are supplied |
| `auditDatabase` | `AuditDatabaseAdapter`                     | —         | Optional audit adapter for guard security events (`invalid_token`, `authorization_failure`) |
| `logger`        | `CredErrorLogger`                          | `console` | Optional logger for best-effort audit write failures                                        |

With no `userDatabase` and no `verifySession`, `createAuthGuard` throws `@cred-kit/express: "createAuthGuard" requires a "userDatabase" adapter or a "verifySession" function`. A supplied `userDatabase` must declare the required adapter capabilities, and `jwtSecret` must be at least 32 characters. Storage errors during verification fail closed as `401 Invalid token`. Missing/invalid tokens and failed session checks record best-effort security audits when `auditDatabase` is supplied.

Failure responses match the router's protected routes: a missing cookie returns `401 { success: false, message: 'Unauthorized', error: 'Unauthorized' }`, and an invalid, expired, refresh-type, deleted-user, unverified, or stale-version token returns `401 { success: false, message: 'Invalid token', error: 'Invalid token' }`. The guard does not apply CSRF or rate limiting; mount those separately if your host routes need them.

`req.user` is a global augmentation of `Express.Request` with `JWTPayload | undefined`. If your application already augments `req.user` for another library, make sure the declarations are compatible.

## TypeScript

The package ships declarations for every export. Run the build before typechecking against `dist`, or rely on the published package.

Runtime exports:

```ts
import {
  credExpress,
  createAuthGuard,
  createCoreRuntime,
  resolveCredConfig,
  resolveCredRateLimits,
  createCoreAuthConfig,
  defaultCredRateLimits
} from '@cred-kit/express';
```

Type exports:

```ts
import type {
  CredExpressConfig,
  ResolvedCredExpressConfig,
  CredExpressRouter,
  CredDatabaseConfig,
  CredDatabaseInput,
  CredMongoStorageOptions,
  CredEmailInput,
  CredEmailServiceOptions,
  CredOAuthConfig,
  CredOAuthProviderConfig,
  CredCookieConfig,
  ResolvedCredCookieConfig,
  CredHealthConfig,
  CredRateLimitRule,
  CredRateLimits,
  CredRateLimitsInput,
  CredRateLimitStoreFactory,
  CredSameSite,
  CredErrorLogger,
  CredCoreDeps,
  CredCoreRuntime,
  CredAuthGuardOptions,
  CredSessionVerifier,
  CredLocals,
  CredOAuthProvider,
  CredRequestContext,
  ResolvedCredDatabase,
  ResolvedCredEmail
} from '@cred-kit/express';
```

Example:

```ts
import { credExpress, type CredExpressConfig, type CredExpressRouter } from '@cred-kit/express';

const config: CredExpressConfig = {
  database: { uri: process.env.MONGO_URI! },
  email: {
    EMAIL_FROM: 'no-reply@example.com',
    BACKEND_URL: 'https://api.example.com'
  },
  jwtSecret: process.env.JWT_SECRET!,
  clientUrl: 'https://app.example.com',
  backendUrl: 'https://api.example.com'
};

const router: CredExpressRouter = await credExpress(config);
await router.close();
```

`CredExpressRouter` extends Express's `Router` with a `close(): Promise<void>` method. `close()` is idempotent. It closes the `@cred-kit/mongo-storage` instance created from `{ uri }` or `{ connection }`, and the `@cred-kit/smtp` service created from email options. Prebuilt adapters supplied by the host are not closed.

The package augments the global Express request type with `user?: JWTPayload`. Use `createAuthGuard` on host routes to populate it; the router's own protected routes populate both `req.user` and `res.locals.credUser`.

## Troubleshooting

| Symptom                                                                                  | Cause                                                                 | Fix                                                                    |
| ---------------------------------------------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| `@cred-kit/express: cred-kit: jwtSecret must be at least 32 characters`                      | Secret is too short                                                   | Use a secret of at least 32 characters                                 |
| `@cred-kit/express: "jwtSecret" is required and must be a string`                        | Missing or non-string secret                                          | Pass `jwtSecret`                                                       |
| `@cred-kit/express: "basePath" must start with "/"`                                      | Path does not start with a slash                                      | Use `/api`, `/v1`, or `/`                                              |
| `@cred-kit/express: "cookieName" must be a non-empty string`                             | `createAuthGuard` received a blank cookie name                        | Omit it to use `token` or pass a real cookie name                      |
| `@cred-kit/express: "createAuthGuard" requires a "userDatabase" adapter or a "verifySession" function` | Guard called without a session verifier             | Pass `userDatabase` or `verifySession`                                 |
| `401 Unauthorized` on a host route using `createAuthGuard`                               | The access-token cookie is missing or has a different name            | Log in first; set `cookieName` to match `cookies.accessTokenName`      |
| `401 Invalid token` after a password change, reset, link, or deletion                    | Access token is stale, user is deleted/unverified, or tokenVersion changed | Refresh/re-login; this is expected session revocation                  |
| `@cred-kit/express: "clientUrl" must be an absolute URL`                                 | Value is not an absolute URL                                          | Use `https://app.example.com`                                          |
| `@cred-kit/express: "clientUrl" must not contain a query string or fragment`             | URL includes `?` or `#`                                               | Pass only the base URL                                                 |
| `@cred-kit/express: "cookies.sameSite" cannot be "none" while "cookies.secure" is false` | Cross-site cookies without HTTPS                                      | Set `cookies.secure: true`                                             |
| `@cred-kit/express: "database" must provide MongoDB options ...`                         | Empty or unrecognized database object                                 | Pass `{ uri }`, `{ connection }`, or `{ user, refreshToken }`          |
| `@cred-kit/express: "email" must provide email service options ...`                      | Missing `EMAIL_FROM`/`BACKEND_URL` or adapter methods                 | Pass both options or a full `EmailAdapter`                             |
| `401 Refresh token not found.` after login                                               | Refresh cookie is missing or scoped to another path                   | Make the mount path match `basePath`; check cookie domain and `secure` |
| Startup error `"email.authPathPrefix" must match ... derived from "basePath"`            | Explicit `email.authPathPrefix` contradicts the mount path            | Remove it or set it to `${basePath}/auth`                             |
| Verification link returns 404                                                             | `basePath` or `backendUrl` does not match the public URL              | Make `basePath` match `app.use(...)` and set the public `backendUrl`   |
| Startup error `"email.resetTokenTtlMs" must match "core.resetTokenTtlMs"`               | Explicit reset TTL disagrees with core                                | Remove `email.resetTokenTtlMs` or make it equal `core.resetTokenTtlMs` |
| Startup error about cross-site `clientUrl`/`backendUrl`                                   | Cross-origin pair without cross-site cookies                          | Set `cookies.sameSite: 'none'` and `cookies.secure: true`              |
| Startup error about `cookieEncryptionKey` or previous key versions                        | Short key, non-positive version, or version reuse                     | Use 32+ character keys and distinct positive versions                 |
| Startup error about `cookies.accessTokenMaxAgeMs` / `refreshTokenMaxAgeMs`                 | Cookie lifetime exceeds the matching token lifetime                   | Reduce the cookie max-age or raise the core lifetime                   |
| Startup error `database.mongooseOptions` / `database.auditRetentionMs`                     | Wrong option shape or non-positive retention                          | Pass an object / a positive integer retention                         |
| Production error about remote MongoDB TLS or insecure TLS options                          | Remote `mongodb://` URI without TLS or insecure TLS flags             | Use `mongodb+srv://`, `?tls=true`, or `mongooseOptions.tls: true`; remove insecure TLS flags |
| Startup error `cred-kit: model "..." already exists on this connection`                    | Host already registered a model with a cred-kit model name            | Use a different connection or avoid the `CredUser`/`CredRefreshToken`/`CredAuditLog` names |
| OAuth redirects `...?error=oauth_state_mismatch` when callback has no verifier            | `oauth_code_verifier` cookie missing/expired or path mismatch          | Check `basePath`, cookie path, and the 10-minute window                |
| Reset email opens the wrong page or 404                                                   | `core.passwordResetPageUrl` is unset or wrong                         | Set it to your absolute client reset page URL with no query/fragment  |
| Reset page cannot find the token                                                          | Page reads a query parameter instead of the URL fragment              | Read `#token=...` from `window.location.hash` and POST it in the body  |
| `401 Invalid token` on profile routes                                                    | Access cookie is missing, expired, user changed, or is not an access token | Log in again or refresh                                                |
| OAuth redirects to `...?error=oauth_state_mismatch`                                      | State cookie missing, expired, path mismatch, or invalid link state   | Check `basePath`, `jwtSecret`, cookie path, and the 10-minute window   |
| OAuth redirects to `...?error=oauth_account_exists`                                      | Provider's verified email belongs to an existing account              | Sign in to that account and use `/auth/{provider}/link`                |
| OAuth redirects to `...?error=oauth_link_failed`                                         | Linking conflicted with another identity, session changed, or provider failed | Check `logger.error` output and the signed-in account                 |
| OAuth redirects to `...?error=google_auth_failed` or `...?error=github_auth_failed`      | Provider not configured or provider exchange failed                   | Check credentials, callback URL, and logs                              |
| OAuth redirects to `...?error=oauth_failed`                                              | Core could not create the user (including missing/unverified email)   | Check `logger.error` output, provider email verification, adapter data |
| `429` with a plain-text body                                                             | A rate limit was exceeded                                             | Wait for the window or raise the rule                                  |
| `503 Audit logging is not configured`                                                    | Prebuilt database adapters have no `audit`                            | Add an `AuditDatabaseAdapter`                                          |
| `413 Request body too large`                                                             | Body exceeds `jsonBodyLimit`                                          | Send a smaller body or raise the limit                                 |
| `400 Invalid JSON body`                                                                  | Malformed JSON                                                        | Send valid JSON                                                        |
| `404` HTML page under the mount                                                          | Path is not part of the cred-kit router                                   | Check the route table; the host handles 404s                           |
| A CommonJS `require()` cannot load the package                                           | The package is ESM-only and the export map has no `require` condition | Import it from an ES module                                            |

For unexpected errors, pass a `logger` and inspect its output. The router logs unhandled request errors, OAuth provider failures, OAuth callback failures, and adapter cleanup failures.

## Testing and development

From the repository root:

```bash
pnpm --filter @cred-kit/express build
pnpm --filter @cred-kit/express typecheck
pnpm --filter @cred-kit/express lint
pnpm --filter @cred-kit/express test
pnpm --filter @cred-kit/express pack --dry-run
```

Verified in this checkout:

- `pnpm --filter @cred-kit/express build` passes and produces `dist/index.mjs` (about 71 kB) and `dist/index.d.mts` (about 16 kB).
- `pnpm --filter @cred-kit/express typecheck` passes.
- `pnpm --filter @cred-kit/express lint` passes.
- `pnpm --filter @cred-kit/express test` passes: **99 tests across 7 files** (`auth`, `config`, `cookie.helper`, `guard`, `health`, `rate-limit`, `router`).
- `pnpm --filter @cred-kit/express pack --dry-run` lists `dist/index.d.mts`, `dist/index.mjs`, `package.json`, and `README.md`.

The tests are HTTP-level characterization tests built with Vitest and Supertest, plus focused config and cookie-helper unit suites. They mount the real router on an Express app with in-memory core adapter fakes, so no MongoDB or SMTP connection is required. Coverage includes registration and verification, resend, login and cookie attributes, refresh rotation/version checks, logout, password reset, CSRF/origin enforcement, request IDs, JSON body limits, `AuthError` and unknown-error mapping, router mounts and 404s, auth rate limiting, OAuth start/redirect/state/PKCE/link flows, the exported auth guard and session revocation checks, authenticated profile access, health route, rate-limit store factory, refresh-cookie encryption/key rotation, config validation, and security audit events.

Package scripts:

| Script       | Command          |
| ------------ | ---------------- |
| `build`      | `tsdown`         |
| `dev`        | `tsdown --watch` |
| `lint`       | `eslint .`       |
| `lint:fix`   | `eslint . --fix` |
| `test`       | `vitest run`     |
| `test:watch` | `vitest`         |
| `typecheck`  | `tsc --noEmit`   |
| `prepack`    | `pnpm build`     |

## Related packages

- `@cred-kit/core` — core authentication services and adapter interfaces used by this router.
- `@cred-kit/mongo-storage` — MongoDB storage adapter constructed by default from `database` options.
- `@cred-kit/smtp` — email adapter constructed by default from `email` options.

## Contributing

Open an issue or pull request at [github.com/NehanAhmed/cred-kit](https://github.com/NehanAhmed/cred-kit). Keep changes scoped to the package and run the build, typecheck, and lint commands above before submitting.

## License

MIT. See the repository [LICENSE](https://github.com/NehanAhmed/cred-kit/blob/main/LICENSE).

Copyright (c) 2026 Nehan Ahmed — cred-kit
