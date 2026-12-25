<p align="center">
  <img src="https://ik.imagekit.io/td7wr0ax7o/cred-kit-banner.png?updatedAt=1796795698984" alt="cred-kit banner" width="100%">
</p>

<p align="center">
  <img src="https://img.shields.io/badge/TypeScript-6.x-3178C6?logo=typescript&logoColor=white" alt="TypeScript">
  <img src="https://img.shields.io/badge/Express-5.x-000000?logo=express&logoColor=white" alt="Express">
  <img src="https://img.shields.io/badge/Mongoose-9.x-880000?logo=mongodb&logoColor=white" alt="Mongoose">
  <img src="https://img.shields.io/badge/Node.js-%3E%3D22-339933?logo=node.js&logoColor=white" alt="Node.js">
  <img src="https://img.shields.io/badge/pnpm-10.33.2-F69220?logo=pnpm&logoColor=white" alt="pnpm">
  <img src="https://img.shields.io/badge/license-MIT-brightgreen" alt="MIT License">
</p>

<h1 align="center">cred-kit</h1>

<p align="center">
  Adapter-based authentication for Node.js. Mount one Express router to get registration, email
  verification, password login, Google and GitHub OAuth, rotating refresh tokens, profile
  management, and audit logs. The domain logic is framework- and storage-agnostic.
</p>

## Status

cred-kit is pre-1.0. Four packages are published on npm: `@cred-kit/core` `0.2.0`,
`@cred-kit/mongo-storage` `0.2.0`, `@cred-kit/smtp` `0.3.0`, and `@cred-kit/express` `0.3.0`. The
repository also adds the new `@cred-kit/adapter-conformance` package, which starts at `0.0.0` and
will publish `0.1.0` from its changeset. The authentication core, MongoDB storage adapter, email
adapter, and conformance suite are covered by Vitest, and the Express adapter has an HTTP-level
Vitest suite that mounts the router with in-memory adapter fakes.

| Package / app                    | Version | Registry |          Tests | Status                                   |
| -------------------------------- | ------: | -------- | -------------: | ---------------------------------------- |
| `@cred-kit/core`                 |   0.2.0 | npm      | 173 in 7 files | Implemented and tested                   |
| `@cred-kit/mongo-storage`        |   0.2.0 | npm      | 195 in 10 files | Implemented and tested                  |
| `@cred-kit/smtp`                 |   0.3.0 | npm      |  84 in 5 files | Implemented and tested                   |
| `@cred-kit/express`              |   0.3.0 | npm      |  66 in 5 files | Implemented and tested                   |
| `@cred-kit/adapter-conformance`  |   0.0.0 | pending  |  10 in 1 file  | Implemented and tested; first release 0.1.0 |
| `apps/cred-testing`              |   0.0.1 | private  |           none | Manual Next.js tester; partially aligned |
| `apps/demo`                      |   1.0.0 | private  |           none | Scratch Express host example             |

## Table of contents

- [Overview](#overview)
- [Features](#features)
- [Architecture](#architecture)
- [Packages](#packages)
- [Quick start](#quick-start)
- [How it works](#how-it-works)
- [Configuration](#configuration)
- [Security model](#security-model)
- [Known limitations](#known-limitations)
- [Repository layout](#repository-layout)
- [Development](#development)
- [Testing](#testing)
- [Contributing](#contributing)
- [License](#license)

## Overview


cred-kit is not a standalone authentication server. It is a set of packages that you mount inside
your own Node.js application. `@cred-kit/core` owns the authentication rules — password hashing,
verified email flows, token rotation, account lockout, OAuth account linking, profiles, and audit
events — and talks to storage and email through small adapter interfaces. `@cred-kit/express`
turns those services into an Express 5 router with cookies, CSRF protection, rate limiting,
redirects, and JSON responses.

The host application still owns the HTTP server, TLS, CORS, security headers, proxy trust, secret
storage, and the user experience. cred-kit supplies the authentication domain and an Express transport
for it.

## Features

- **Registration and email verification** — bcrypt-hashed passwords, single-use verification
  tokens, a resend endpoint with cooldown, and automatic expiration/reclaim of unverified accounts.
  If the initial email cannot be sent, the pending account is kept so the user can request a resend.
- **Password login** — email or username, password checked before revealing account state, generic
  invalid-credential responses for unknown, locked, expired-unverified, and wrong-password cases,
  and a five-attempt / fifteen-minute account lockout.
- **Rotating refresh tokens** — opaque `lookupId.secret` tokens, only the secret stored as a
  bcrypt hash, atomic rotation, `tokenVersion` binding, and replay detection that revokes the whole
  token family.
- **Access tokens** — HS256 JWTs with `tokenType: 'access'` and `tokenVersion` claims, a
  fifteen-minute default lifetime, a minimum secret length enforced before signing, and guard-time
  checks that the user still exists, is verified, and has a matching `tokenVersion`.
- **Session revocation** — password reset, password change, and explicit OAuth linking increment
  `tokenVersion`, revoke refresh tokens, and invalidate existing access tokens.
- **Password reset** — anti-enumeration responses, one-hour single-use tokens, direct client links
  with the token in `#token=...` (never sent to the API in paths or query strings), atomic
  consumption, and revocation of all refresh tokens before the password changes.
- **Explicit OAuth linking** — Google and GitHub authorization-code flows implemented with `fetch`
  (no Passport), a random `oauth_state` cookie, signed link state bound to the authenticated user
  and provider, and no automatic linking by email. Existing-account collisions return
  `OAUTH_ACCOUNT_EXISTS`; linking adds the provider identity without changing the local
  `provider` or disabling password login, and notifies the account owner.
- **Logout without an access token** — logout accepts the refresh cookie alone, verifies the token
  secret, removes the whole token family, and remains idempotent and CSRF-protected.
- **Profile management** — read, partial update, password change, and account deletion, with
  password and token material stripped from every returned user.
- **Audit logs** — structured events for every authentication action, written fire-and-forget so an
  audit-store outage cannot fail the operation being audited.
- **Storage adapter contract** — adapters declare `capabilities` and are validated at runtime.
  `@cred-kit/adapter-conformance` ships executable checks for atomic compare-and-set, query
  operators, duplicate-key translation, and safe deletion.
- **MongoDB storage adapter** — user, refresh-token, and audit-log models with indexes and TTLs.
- **SMTP and Resend email adapters** — Nodemailer SMTP with pooling and TLS defaults, or the Resend
  HTTP API, selected from configuration; supports verification, reset, and OAuth-link notifications.
- **Typed validators** — Zod 4 schemas for registration, login, resend verification, password reset,
  password change, and profile updates.
- **Host-route auth guard** — `createAuthGuard` verifies the access-token cookie and sets a typed
  `req.user` on your own Express routes.
- **ESM-only packages** — bundled TypeScript declarations and no CommonJS build.

## Architecture

```text
Your Express application
  │
  └── @cred-kit/express                  HTTP adapter: routes, cookies, CSRF, rate limits
        │
        ├── @cred-kit/core               authentication services, token rules, Zod schemas
        │
        ├── @cred-kit/mongo-storage      default user / refresh-token / audit adapters
        │
        └── @cred-kit/smtp               default SMTP or Resend email adapter
```

`@cred-kit/express` builds the bundled MongoDB and email adapters when you pass database and email
options. You can also pass prebuilt `@cred-kit/core` adapters for another backend.

| Layer               | Responsibility                                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Host application    | HTTP server, TLS, CORS, helmet, `trust proxy`, global middleware, 404 handling                                           |
| `@cred-kit/express` | Route table, request parsing, Zod validation, cookies, redirects, CSRF, rate limiters, response envelopes, error mapping |
| `@cred-kit/core`    | Registration, verification, login, refresh rotation, OAuth user creation/explicit linking, profiles, audit operations    |
| Storage adapter     | Persistence for users, refresh tokens, and optional audit logs; declared capabilities checked by core                    |
| Email adapter       | Verification, reset, and optional OAuth-link notification delivery                                                       |

Core never reads environment variables, opens database connections, sends network requests, sets
cookies, or applies rate limits. Those are host or adapter responsibilities.

## Packages

| Package                        | Purpose                                                                               | Install                                      |
| ------------------------------ | ------------------------------------------------------------------------------------- | -------------------------------------------- |
| `@cred-kit/core`               | Framework- and storage-agnostic authentication services and adapter interfaces       | `npm install @cred-kit/core`                 |
| `@cred-kit/express`            | Express 5 router that mounts the authentication, profile, and audit routes           | `npm install @cred-kit/express`              |
| `@cred-kit/mongo-storage`      | Mongoose models and adapters for users, refresh tokens, and audit logs                | `npm install @cred-kit/mongo-storage`        |
| `@cred-kit/smtp`               | SMTP (Nodemailer) and Resend email adapters                                           | `npm install @cred-kit/smtp`                 |
| `@cred-kit/adapter-conformance`| Reusable storage-adapter conformance checks for custom backends                       | `npm install -D @cred-kit/adapter-conformance` |

`@cred-kit/express` depends on `@cred-kit/core`, `@cred-kit/mongo-storage`, and `@cred-kit/smtp`,
and declares `cookie-parser`, `express`, `express-rate-limit`, `mongoose`, and `nodemailer` as peer
dependencies. Install the peers in the host application.

Notable exports:

- `@cred-kit/core` — services such as `register`, `resendVerification`, `verifyEmail`, `login`,
  `logout`, `refresh`, `forgotPassword`, `resetPassword`, `findOrCreateOAuthUser`,
  `linkOAuthAccount`, `oauthCallback`, `getProfile`, `updateProfile`, `updatePassword`,
  `deleteAccount`, and `getAuditLogs`; adapter interfaces and contract assertions; Zod schemas;
  token and audit helpers; email HTML templates.
- `@cred-kit/express` — `credExpress`, `createCoreRuntime`, `resolveCredConfig`,
  `resolveCredRateLimits`, `createCoreAuthConfig`, `createAuthGuard`, `defaultCredRateLimits`, and
  the public configuration types.
- `@cred-kit/mongo-storage` — `mongooseStorage`, `MongooseStorage`, and `MongooseStorageOptions`.
- `@cred-kit/smtp` — `emailService`, `resolveProvider`, `EmailApiError`, and the SMTP/Resend option
  types.
- `@cred-kit/adapter-conformance` — `assertAdapterConformance`, `assertUserAdapterConformance`,
  `assertRefreshTokenAdapterConformance`, conformance-check factories, and
  `AdapterConformanceError`.

## Quick start

Requirements:

- Node.js **22 or newer** (the published packages declare `engines.node >= 22`).
- A running MongoDB instance, local or hosted.
- SMTP credentials, or a Resend API key, if you want registration and password-reset emails to be
  delivered.

Create a project and install the adapter with its peer dependencies:

```bash
mkdir cred-kit-app
cd cred-kit-app
npm init -y
npm install @cred-kit/express express cookie-parser express-rate-limit mongoose nodemailer
npm install -D typescript tsx @types/express @types/node
npm pkg set type=module
```

Create `src/index.ts`:

```ts
import express from 'express';
import { credExpress } from '@cred-kit/express';

const app = express();
app.set('trust proxy', 1);

const cred = await credExpress({
  database: { uri: process.env.MONGO_URI! },
  email: {
    EMAIL_FROM: process.env.EMAIL_FROM ?? 'no-reply@example.com',
    BACKEND_URL: process.env.BACKEND_URL ?? 'http://localhost:3000',
    SMTP_HOST: process.env.SMTP_HOST!,
    SMTP_PORT: process.env.SMTP_PORT ?? 587,
    SMTP_USER: process.env.SMTP_USER,
    SMTP_PASS: process.env.SMTP_PASS
  },
  jwtSecret: process.env.JWT_SECRET!, // at least 32 characters
  clientUrl: process.env.CLIENT_URL ?? 'http://localhost:5173',
  backendUrl: process.env.BACKEND_URL ?? 'http://localhost:3000'
});

app.use('/api', cred);

const server = app.listen(3000, () => {
  console.log('cred-kit API listening on http://localhost:3000');
});

const shutdown = async (): Promise<void> => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await cred.close();
};

process.on('SIGTERM', () => void shutdown());
process.on('SIGINT', () => void shutdown());
```

Set these environment variables before starting the process:

| Variable                  | Required                   | Notes                                                                   |
| ------------------------- | -------------------------- | ----------------------------------------------------------------------- |
| `MONGO_URI`               | Yes                        | MongoDB connection string, for example `mongodb://127.0.0.1:27017/cred-kit` |
| `JWT_SECRET`              | Yes                        | At least 32 characters; cred-kit rejects shorter secrets at startup     |
| `SMTP_HOST`               | Yes with the SMTP provider | Hostname of your SMTP server                                            |
| `SMTP_PORT`               | No                         | Defaults to `587` in the example                                        |
| `SMTP_USER` / `SMTP_PASS` | No                         | Set both together if your SMTP server requires authentication           |
| `EMAIL_FROM`              | No                         | Defaults to `no-reply@example.com` in the example                       |
| `BACKEND_URL`             | No                         | Defaults to `http://localhost:3000` in the example                      |
| `CLIENT_URL`              | No                         | Defaults to `http://localhost:5173` in the example                      |

Start MongoDB, then run:

```bash
npx tsx src/index.ts
```

The router is mounted at `http://localhost:3000/api`. `GET /api/auth/csrf-token` returns a token
and sets the `csrfToken` cookie.

The server starts even when the SMTP host is unreachable, because the transport connects lazily.
Registration and password-reset requests still need working email credentials; without them those
flows fail at send time. To use Resend instead of SMTP, replace the `SMTP_*` fields with
`RESEND_API_KEY: process.env.RESEND_API_KEY!` and set that variable.

## How it works

A request passes through the mounted router:

```text
request
  -> @cred-kit/express router
     -> express.json({ limit }) and cookieParser()
     -> CSRF middleware
     -> /auth/* or /profile/*
        -> broad rate limiter
        -> route-specific rate limiter
        -> Zod validation where a body is accepted
        -> access-token check on protected routes
        -> controller
           -> @cred-kit/core service
              -> storage adapters and email adapter
  -> error handler
```

Routes are relative to the mount point. With the default `basePath: '/api'`, the full paths are:

| Method   | Path                              | Access         | Description                                                                 |
| -------- | --------------------------------- | -------------- | --------------------------------------------------------------------------- |
| `POST`   | `/api/auth`                       | Public         | Register and send a verification email; `201`                              |
| `POST`   | `/api/auth/login`                 | Public         | Log in with email or username plus password; sets cookies                  |
| `POST`   | `/api/auth/logout`                | Refresh cookie | Verify the refresh token, delete its whole family, and clear cookies        |
| `POST`   | `/api/auth/refresh`               | Refresh cookie | Rotate the refresh token and issue a new access token                      |
| `GET`    | `/api/auth/csrf-token`            | Public         | Return the CSRF token and ensure the `csrfToken` cookie is set             |
| `GET`    | `/api/auth/verify-email/:token`   | Public         | Verify an email address; always redirects to the client                    |
| `POST`   | `/api/auth/resend-verification`   | Public         | Resend a verification email if the account is eligible; generic response  |
| `POST`   | `/api/auth/forgot-password`       | Public         | Request a reset link; always returns the same message                      |
| `POST`   | `/api/auth/reset-password`        | Public         | Reset a password with `{ token, password }` in the request body            |
| `GET`    | `/api/auth/google`                | Public         | Start Google OAuth login                                                    |
| `GET`    | `/api/auth/google/link`           | Access cookie  | Start explicitly linking a Google identity to the signed-in account        |
| `GET`    | `/api/auth/google/callback`       | Public         | Finish Google OAuth login or explicit link                                  |
| `GET`    | `/api/auth/github`                | Public         | Start GitHub OAuth login                                                    |
| `GET`    | `/api/auth/github/link`           | Access cookie  | Start explicitly linking a GitHub identity to the signed-in account        |
| `GET`    | `/api/auth/github/callback`       | Public         | Finish GitHub OAuth login or explicit link                                  |
| `GET`    | `/api/profile/me`                 | Access cookie  | Return the current profile without the password                            |
| `PUT`    | `/api/profile/me`                 | Access cookie  | Partially update username, bio, phone number, or gender                    |
| `DELETE` | `/api/profile/me`                 | Access cookie  | Delete the account, revoke refresh tokens, and clear cookies               |
| `POST`   | `/api/profile/me/change-password` | Access cookie  | Change the password using the current password                             |
| `GET`    | `/api/profile/me/audit-logs`      | Access cookie  | Return paginated audit logs, newest first                                  |
| `GET`    | `/api/health`                     | Public         | Check adapter health; does not set CSRF cookies                            |

Unmatched paths fall through to the host application's 404 handler.

### Response format

Successful JSON responses use:

```json
{ "success": true, "message": "Logged in successfully", "data": {} }
```

Errors use the same envelope:

```json
{ "success": false, "message": "Invalid Credentials", "error": "Invalid Credentials" }
```

Zod validation failures are the exception and return `400 { "errors": [ ...issues ] }`. Rate-limit
responses return the configured message string with status `429`, not the JSON envelope.

### CSRF protection

Every unsafe request (`POST`, `PUT`, `PATCH`, `DELETE`) must echo the `csrfToken` cookie in the
`X-CSRF-Token` header. The cookie is intentionally not `httpOnly` so same-origin browser clients
can read it. The only exemptions are `POST /auth`, `POST /auth/login`,
`POST /auth/forgot-password`, `POST /auth/resend-verification`, and `POST /auth/reset-password`;
logout, refresh, profile changes, and OAuth link starts are protected.

### Redirects

Email verification redirects to `${clientUrl}/login?verified=true` or
`${clientUrl}/login?verified=false`. OAuth login success redirects to
`${clientUrl}/auth/callback`. OAuth login failures redirect to `${clientUrl}/login?error=...` with an
error code such as `oauth_state_mismatch`, `oauth_account_exists`, `google_auth_failed`,
`github_auth_failed`, or `oauth_failed`. Linked accounts are not merged by email; users must start
the link flow while signed in.

Explicit OAuth linking redirects back to `${clientUrl}/login?linked=<provider>` after clearing the
signed-in cookies so the user can sign in again. Link failures redirect to
`${clientUrl}/login?error=oauth_link_failed` or `?error=oauth_state_mismatch`.

Password reset emails link directly to `${passwordResetPageUrl}#token=...` (default
`${clientUrl}/reset-password#token=...`). The client reset page reads the token from the fragment and
sends it in the body of `POST /api/auth/reset-password`.

## Configuration

`credExpress` validates its configuration before mounting any route, so mistakes fail at startup
rather than on the first request.

### `credExpress` options

| Option          | Required | Default                 | Description                                                                          |
| --------------- | -------- | ----------------------- | ------------------------------------------------------------------------------------ |
| `database`      | Yes      | —                       | `{ uri }`, `{ connection }`, or prebuilt `{ user, refreshToken, audit? }` adapters   |
| `email`         | Yes      | —                       | Email service options or a prebuilt `EmailAdapter`                                   |
| `jwtSecret`     | Yes      | —                       | HS256 signing secret; at least 32 characters                                         |
| `clientUrl`     | Yes      | —                       | Absolute `http`/`https` URL used for verification and OAuth redirects                |
| `backendUrl`    | Yes      | —                       | Absolute public API URL used to build OAuth callback URLs; do not include `basePath` |
| `basePath`      | No       | `/api`                  | Public mount path; must match the path passed to `app.use(...)`                      |
| `oauth`         | No       | `{}`                    | Optional Google and GitHub `clientId` / `clientSecret` pairs                         |
| `cookies`       | No       | see below               | Cookie names, paths, lifetimes, `secure`, `sameSite`, and `domain`                   |
| `rateLimits`         | No       | `defaultCredRateLimits` | Partial overrides for any limiter                                                 |
| `rateLimitStoreFactory` | No    | in-memory store         | Builds one store per limiter from a unique `keyPrefix`                            |
| `core`               | No       | core defaults           | Token lifetimes, bcrypt rounds, lockout policy, resend cooldown, unverified TTL, `passwordResetPageUrl`, audit page sizes |
| `jsonBodyLimit`      | No       | `10kb`                  | JSON body limit for the mounted router                                            |
| `logger`             | No       | `console`               | Object with an `error(...args)` method for unexpected errors                     |
| `health`             | No       | enabled                 | Health-route toggle, optional async check, and rate-limit override               |

`database` accepts exactly one shape:

```ts
// Build the bundled MongoDB adapter.
database: {
  uri: process.env.MONGO_URI!
}

// Use an existing Mongoose connection.
database: {
  connection: existingMongooseConnection
}

// Supply prebuilt core adapters.
database: {
  user,
  refreshToken,
  audit // optional
}
```

`email` accepts either the bundled email service options or a prebuilt core `EmailAdapter`:

```ts
// SMTP
email: {
  EMAIL_FROM: 'no-reply@example.com',
  BACKEND_URL: 'https://api.example.com',
  SMTP_HOST: 'smtp.example.com',
  SMTP_PORT: 587,
  SMTP_USER: process.env.SMTP_USER,
  SMTP_PASS: process.env.SMTP_PASS,
}

// Resend
email: {
  EMAIL_FROM: 'no-reply@example.com',
  BACKEND_URL: 'https://api.example.com',
  RESEND_API_KEY: process.env.RESEND_API_KEY!,
}
```

SMTP defaults to port `587`, implicit TLS when the port is `465`, and `requireTLS` when the
connection is not already secure. `SMTP_USER` and `SMTP_PASS` must be set together. The Resend
provider is selected automatically when `RESEND_API_KEY` is set, or explicitly with
`provider: 'resend'`. Set `verifyOnStart: true` if you want startup to fail when the email
credentials are invalid; it defaults to `false`.

Email verification links are built from `BACKEND_URL` plus `authPathPrefix` (default
`/api/auth`). If you mount the router at a path other than `/api`, set `authPathPrefix` to
`${basePath}/auth`; for example, `basePath: '/v1'` pairs with `authPathPrefix: '/v1/auth'`.

Password-reset links are built by core from `core.passwordResetPageUrl` (validated as an absolute
HTTP(S) URL with no query or fragment), which defaults to `${clientUrl}/reset-password`. The reset
token is appended as `#token=...`; `authPathPrefix` is not used for reset links.

### Core tunables

`core` is a partial override of the defaults below:

| Field                    |               Default | Meaning                                                          |
| ------------------------ | --------------------: | ---------------------------------------------------------------- |
| `accessTokenExpiry`      |                 `15m` | Access-token lifetime passed to the JWT signer                   |
| `refreshTokenTtlMs`      |  `604800000` (7 days) | Refresh-token lifetime                                           |
| `tokenHashRounds`        |                  `10` | bcrypt rounds for refresh, verification, and reset token secrets |
| `passwordHashRounds`     |                  `10` | bcrypt rounds for passwords                                      |
| `lockoutThreshold`       |                   `5` | Failed logins before the account locks                           |
| `lockoutDurationMs`      | `900000` (15 minutes) | Lockout duration                                                 |
| `verificationTokenTtlMs` | `86400000` (24 hours) | Email-verification token lifetime                                |
| `resetTokenTtlMs`        |    `3600000` (1 hour) | Password-reset token lifetime                                    |
| `verificationResendCooldownMs` | `60000` (1 minute) | Minimum delay between verification resend emails             |
| `unverifiedAccountTtlMs` | `604800000` (7 days)  | Retention before an unverified account becomes reclaimable       |
| `passwordResetPageUrl`   | `${clientUrl}/reset-password` | Absolute client page for reset links; token goes in `#token=` |
| `auditMaxLimit`          |                 `100` | Maximum audit-log page size                                      |
| `auditDefaultLimit`      |                  `20` | Default audit-log page size                                      |

### Rate limits

| Key              | Window | Max | Applies to                                               |
| ---------------- | -----: | --: | -------------------------------------------------------- |
| `auth`           | 15 min |  20 | Every `/auth/*` request, including OAuth                 |
| `login`          | 15 min |   5 | `POST /auth/login`                                       |
| `register`       | 60 min |   3 | `POST /auth`                                             |
| `forgotPassword` | 60 min |   3 | `POST /auth/forgot-password`                             |
| `refresh`        | 15 min |  10 | `POST /auth/refresh`                                     |
| `verifyEmail`    | 15 min |  10 | `GET /auth/verify-email/:token`                          |
| `resendVerification` | 15 min | 5 | `POST /auth/resend-verification`                        |
| `resetPassword`  | 15 min |   5 | `POST /auth/reset-password`                              |
| `logout`         | 15 min |  20 | `POST /auth/logout`                                      |
| `oauth`          | 15 min |  10 | All OAuth routes                                         |
| `profile`        | 15 min |  50 | Every `/profile/*` request                               |
| `profileUpdate`  | 15 min |  50 | `PUT /profile/me` and `POST /profile/me/change-password` |

Each rule accepts a partial override:

```ts
rateLimits: {
  login: { max: 10, windowMs: 10 * 60 * 1000 },
  register: { message: 'Registration is temporarily limited.' },
}
```

A route passes through the broad group limiter and its route-specific limiter, so the tighter
budget wins. The limiters use `express-rate-limit`'s default in-memory store; counters are per
process and are not shared across instances.

### Environment variables

The packages read only `process.env.NODE_ENV`, and only for one decision: the default value of
`cookies.secure` (`NODE_ENV === 'production'`). Everything else — MongoDB credentials, the JWT
secret, SMTP or Resend credentials, URLs, and OAuth client secrets — is read by the host
application and passed into `credExpress`.

## Security model

| Area               | Implemented behavior                                                                                                 |
| ------------------ | -------------------------------------------------------------------------------------------------------------------- |
| Passwords          | bcrypt with 10 rounds by default; never returned in API responses                                                    |
| Access token       | HS256 JWT, 15 minutes by default, payload `{ id, email, username, tokenType: 'access', tokenVersion }`; guards reject missing, deleted, unverified, or stale-version users |
| JWT secret         | Must be a non-empty string of at least 32 characters; checked before signing                                         |
| Refresh token      | Opaque `lookupId.secret`, 7 days by default; only the secret is bcrypt-hashed at rest; bound to `tokenVersion`       |
| Rotation           | Every refresh atomically claims the old token and issues a successor in the same family                              |
| Replay detection   | Presenting a consumed refresh token revokes the entire family                                                        |
| Email verification | Single-use, 24 hours by default, bcrypt-hashed token secret; resend cooldown and 7-day unverified-account expiry      |
| Password reset     | Single-use, 1 hour by default, bcrypt-hashed token secret; token sent in `#token=` fragment, never a path/query; all refresh tokens revoked and `tokenVersion` incremented before the password changes |
| Session revocation | Password reset/change and explicit OAuth linking increment `tokenVersion`, invalidating access tokens and refresh tokens |
| Login lockout      | 5 failed attempts trigger a 15-minute lock; an active lock is not extended by further failures                       |
| Enumeration        | Unknown, locked, expired-unverified, and wrong-password logins all return `Invalid Credentials`; forgot-password and resend-verification return canonical messages |
| OAuth state        | Random 32-byte state stored in an `httpOnly` cookie and compared on callback                                         |
| OAuth linking      | Explicit authenticated link flow only; signed link state binds user/provider/expiry/nonce, no automatic email linking, local `provider` preserved, user notified |
| CSRF               | Double-submit cookie; unsafe requests require `X-CSRF-Token` on every non-exempt route                               |
| Audit logs         | Fire-and-forget writes; failures never break the audited operation; 90-day TTL in MongoDB                            |
| Transport          | Cookies, CSRF, CORS, HTTPS, and rate limiting are split between the adapter and the host as described below          |

### Cookies

| Cookie        | Default name   | Path               | Max-Age | Flags                                                                                                    |
| ------------- | -------------- | ------------------ | ------: | -------------------------------------------------------------------------------------------------------- |
| Access token  | `token`        | `/`                |  15 min | `httpOnly`, `sameSite=strict` by default, `secure` in production by default                              |
| Refresh token | `refreshToken` | `${basePath}/auth` |  7 days | `httpOnly`, `sameSite=strict` by default, `secure` in production by default, AES-256-GCM encrypted value |
| CSRF token    | `csrfToken`    | `/`                |  7 days | not `httpOnly`, `sameSite=strict` by default, `secure` in production by default                          |
| OAuth state   | `oauth_state`  | `${basePath}/auth` |  10 min | `httpOnly`, `sameSite=lax`, `secure` in production by default                                            |

The refresh-token cookie value is encrypted with AES-256-GCM using a key derived from `jwtSecret`.
The access token and refresh token lifetimes are configured separately: the JWT expiry comes from
`core.accessTokenExpiry`, while the cookie lifetime comes from `cookies.accessTokenMaxAgeMs`.

### Host responsibilities

cred-kit does not add CORS, helmet, HTTPS, or `trust proxy`. Configure those in the host application.
Set `app.set('trust proxy', ...)` when the API runs behind a proxy so rate limits and audit IPs see
the client address. Serve the API over HTTPS and set `cookies.secure: true` outside production when
you do.

## Known limitations

- **No CORS, helmet, or proxy configuration.** These remain host responsibilities.
- **Rate-limit stores are in-memory by default.** Counters are per process. Pass
  `rateLimitStoreFactory` to share them across processes; the factory receives a distinct key
  prefix per limiter.
- **ESM-only.** The packages publish `dist/index.mjs` and `dist/index.d.mts` with no CommonJS
  `require` condition.
- **`basePath` must match the mount path.** A mismatch scopes the refresh cookie to the wrong path
  and builds the wrong OAuth callback URL. With the bundled SMTP options, also set
  `email.authPathPrefix` to `${basePath}/auth` for verification links; password-reset links use
  `core.passwordResetPageUrl` instead.
- **`pnpm format:check` is not a clean gate.** It currently flags only the generated, gitignored
  `apps/cred-testing/next-env.d.ts` and `apps/site/next-env.d.ts`, plus the pre-existing
  `apps/site/src/components/site/section-header.tsx`. Format only the files you change; no
  repository-wide formatting commit has been made.
- **`apps/demo` is a scratch example.** It has working build/start scripts and reads credentials
  from `apps/demo/.env.local`; see `apps/demo/README.md`. Do not deploy it as-is.
- **Pre-1.0.** Public APIs may change between minor versions.

## Repository layout

```text
cred/
├── apps/
│   ├── cred-testing/          Next.js 16 manual API tester (private)
│   ├── demo/                  Scratch Express host example (private)
│   └── site/                  Private docs/marketing site
├── packages/
│   ├── adapter-conformance/   @cred-kit/adapter-conformance
│   ├── core/                  @cred-kit/core
│   ├── express/               @cred-kit/express
│   ├── mongo-storage/         @cred-kit/mongo-storage
│   └── smtp/                  @cred-kit/smtp
├── .changeset/                Pending release notes
├── .github/workflows/         CI
├── AGENTS.md                  Contributor/agent notes
├── audit.md                   Security audit and remediation plan
├── CODE_OF_CONDUCT.md
├── CONTRIBUTING.md
├── FIXING.md                  Historical task list (not current instructions)
├── LICENSE
├── README.md
├── SECURITY.md
├── SUPPORT.md
└── specs/                     Historical specs
```

## Development

Install dependencies with the pinned pnpm version and run the repository checks:

```bash
pnpm install --frozen-lockfile
pnpm build
pnpm lint
pnpm typecheck
pnpm test
pnpm format:check
```

`pnpm format:check` runs, but it currently reports pre-existing formatting issues. Format only the
files you change.

Root `pnpm dev` starts the demo API and the Next.js tester in watch mode. Root `pnpm start` runs
their built start scripts, so run `pnpm build` first.

Package-scoped commands:

```bash
pnpm --filter @cred-kit/core test
pnpm --filter @cred-kit/mongo-storage test
pnpm --filter @cred-kit/smtp test
pnpm --filter @cred-kit/express test
pnpm --filter @cred-kit/adapter-conformance test
pnpm --filter @cred-kit/express build
pnpm --filter @cred-kit/express typecheck
pnpm --filter @cred-kit/express lint
pnpm --filter ./packages/* exec pnpm pack --dry-run
```

The Next.js tester runs on port 5173:

```bash
pnpm --filter cred-testing dev
```

The repository uses pnpm `10.33.2` and Turborepo. CI runs `build`, `lint`, `typecheck`, and `test`
on Node 22 and 24 across Ubuntu and Windows, plus a package-contents job that runs the pack
dry-run.

## Testing

The root `pnpm test` runs the Vitest suites in the five tested packages:

| Package                         | Framework                                                       | Files | Tests | Coverage focus                                                                                                                                                             |
| ------------------------------- | --------------------------------------------------------------- | ----: | ----: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@cred-kit/core`                | Vitest with in-memory fakes                                     |     7 |   173 | Registration, resend/verification, unverified expiry, password-first login and lockout, refresh rotation/revocation, password reset, explicit OAuth linking, profiles, audit pagination, token helpers, validators |
| `@cred-kit/mongo-storage`       | Vitest + `mongodb-memory-server`                                |    10 |   195 | User, refresh-token, and audit models and adapters, indexes, TTLs, atomic updates, startup initialization, and adapter conformance                                         |
| `@cred-kit/smtp`                | Vitest                                                          |     5 |    84 | SMTP transport options, Resend HTTP behavior, retries, link validation/construction, and email templates                                                                  |
| `@cred-kit/express`             | Vitest with Supertest and in-memory adapter fakes               |     5 |    66 | Registration, login, resend, refresh, logout, reset, explicit OAuth link, CSRF, rate limiting, auth guard/session revocation, store factory, error mapping, and profiles   |
| `@cred-kit/adapter-conformance` | Vitest with broken/fake adapters                                |     1 |    10 | Executable checks for atomic compare-and-set, query operators, duplicate-key translation, and safe deletion                                                               |
| `apps/cred-testing`             | none                                                            |     0 |     0 | No tests                                                                                                                                                                   |

That is **528 tests across 28 files**. The first DB-backed run downloads a MongoDB binary for
`mongodb-memory-server`; CI caches it under `.mongodb-binaries`.


## Contributing

Open an issue or pull request at [github.com/NehanAhmed/cred-kit](https://github.com/NehanAhmed/cred-kit).
Before submitting, run `pnpm build`, `pnpm lint`, `pnpm typecheck`, and `pnpm test`, and keep
changes scoped to the affected package.

## License

MIT. See [LICENSE](./LICENSE).

Copyright © 2026 Nehan Ahmed — cred-kit
