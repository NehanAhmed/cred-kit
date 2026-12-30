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
| `@cred-kit/core`                 |   0.2.0 | npm      | 230 in 9 files | Implemented and tested                   |
| `@cred-kit/mongo-storage`        |   0.2.0 | npm      | 228 in 10 files | Implemented and tested                  |
| `@cred-kit/smtp`                 |   0.3.0 | npm      | 118 in 6 files | Implemented and tested                   |
| `@cred-kit/express`              |   0.3.0 | npm      | 115 in 9 files | Implemented and tested                   |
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

- **Registration and email verification** — bcrypt-hashed passwords, shared password and username
  policy (NFKC, length bounds, complexity, reserved names), single-use verification tokens, a resend
  endpoint with cooldown and hourly cap, and automatic expiration/reclaim of unverified accounts.
  Registration returns the same neutral response for existing accounts and sends verification
  asynchronously (optional `sendAccountExists` notice); replaying the same valid verification link
  is idempotent. Email is optional when `core.requireEmailVerification: false` (accounts are created
  verified and email-dependent routes are not mounted).
- **Password login** — email or username, password checked before revealing account state, generic
  invalid-credential responses for unknown, locked, expired-unverified, and wrong-password cases
  (with a dummy bcrypt path and identifier hashes in audit logs), a best-effort lockout notification,
  and a five-attempt / fifteen-minute account lockout. `core.localAuthEnabled: false` disables local
  registration/login with `403 LOCAL_AUTH_DISABLED`.
- **Rotating refresh tokens** — opaque `lookupId.secret` tokens, only the secret stored as a
  bcrypt hash, atomic rotation, `tokenVersion` binding, a short idempotent grace window for
  concurrent tabs (`core.refreshRotationGraceMs`, default 10s), and replay detection that revokes
  the whole token family and sends a best-effort session-revoked notification.
- **Access tokens** — HS256 JWTs with `tokenType: 'access'`, `tokenVersion`, `iss`, `aud`, and
  `jti` claims, a fifteen-minute default lifetime, a minimum secret length enforced before signing,
  and guard-time checks that the user still exists, is verified, and has a matching `tokenVersion`.
- **Session revocation** — password reset, password change, and explicit OAuth linking increment
  `tokenVersion`, revoke refresh tokens, and invalidate existing access tokens.
- **Password reset** — anti-enumeration responses, one-hour single-use tokens, direct client links
  with the token in `#token=...` (never sent to the API in paths or query strings), atomic
  consumption, send cooldown and hourly cap, asynchronous best-effort delivery with rollback, and
  revocation of all refresh tokens before the password changes.
- **Explicit OAuth linking** — Google and GitHub authorization-code flows implemented with `fetch`
  (no Passport), `state` plus PKCE S256, signed link state bound to the authenticated user and
  provider, and no automatic linking by email. Existing-account collisions return
  `OAUTH_ACCOUNT_EXISTS`; linking adds the provider identity without changing the local
  `provider` or disabling password login, and notifies the account owner.
- **Logout without an access token** — logout accepts the refresh cookie alone, verifies the token
  secret, removes the whole token family, and remains idempotent and CSRF-protected.
- **Profile management** — read, partial update, password change, and re-authenticated account
  deletion (current password for local accounts, `confirm: true` for social accounts), with
  password and token material stripped from returned users (`PublicUser` boundaries). Deletion
  removes tokens and audit logs best-effort, writes an anonymized audit tombstone, and sends an
  optional notification.
- **Security notifications** — optional best-effort email notifications for new logins (first
  login or new IP), OAuth links, password changes, completed resets, account deletion, existing
  account registration attempts, lockouts, and session revocation.
- **Audit logs** — structured events for authentication and security actions (including CSRF,
  origin, rate-limit, token, and OAuth failures), written fire-and-forget through a bounded queue
  with redacted, length-capped metadata and configurable retention.
- **Request correlation** — accepts or generates `X-Request-Id`, includes `requestId` in JSON
  response envelopes, forwards it to logs/audit logs/email idempotency keys, and sets
  `X-Request-Id` on responses.
- **Storage adapter contract** — storage adapters declare required `capabilities` and are validated
  at runtime; filters are validated and fail closed when empty, sensitive fields are omitted from
  reads unless `includeSensitive: true` is requested, and writes use explicit allowlists.
  `@cred-kit/adapter-conformance` ships executable checks for atomic compare-and-set, query
  operators, duplicate-key translation, sensitive omission, fail-closed filters, and safe deletion.
  Core also exports `createInMemoryDatabase()` and `createNoopEmailAdapter()` for tests.
- **MongoDB storage adapter** — user, refresh-token, and audit-log models with indexes, TTLs,
  write allowlists, sensitive `select: false` fields, schema validation on updates, model collision
  checks, production connection/TLS defaults, and a `ping()` readiness probe.
- **SMTP and Resend email adapters** — Nodemailer SMTP with pooling and TLS defaults, or the Resend
  HTTP API; explicit provider selection in production and when both are configured, strict sender
  validation, HTTPS production URLs, bounded provider errors, idempotency keys, a process-local
  concurrency/queue guard with circuit breaker, and verification, reset, and security notification
  emails.
- **Typed validators** — Zod 4 schemas for registration, login, resend verification, password reset,
  password change, profile updates, and account deletion; services also enforce username and
  password policy.
- **Host-route auth guard** — `createAuthGuard` verifies the access-token cookie and sets a typed
  `req.user` on your own Express routes.
- **Browser hardening** — signed, session-bound CSRF tokens with `httpOnly` binding cookies and
  rotation on session/privilege changes; strict duplicate-cookie rejection; exact-origin checks on
  unsafe requests; versioned AES-256-GCM cookie encryption with key rotation; `__Host-` cookie
  names and `__Host-` OAuth cookies when secure; production HTTPS/secure-cookie/shared-store/domain
  guards; and `Cache-Control: no-store` plus `Pragma: no-cache`, `Vary: Cookie`, and
  `Referrer-Policy: no-referrer` on every router response.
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

`@cred-kit/express` dynamically loads and builds the bundled MongoDB and optional email adapters only
when you pass those option shapes. You can also pass prebuilt `@cred-kit/core` adapters for another
backend; custom-adapter hosts do not need `mongoose` or `nodemailer` installed.

| Layer               | Responsibility                                                                                                           |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Host application    | HTTP server, TLS, CORS, helmet, `trust proxy`, global middleware, 404 handling                                           |
| `@cred-kit/express` | Route table, request parsing, Zod validation, cookies, redirects, CSRF, rate limiters, response envelopes, error mapping |
| `@cred-kit/core`    | Registration, verification, login, refresh rotation, OAuth user creation/explicit linking, profiles, audit operations    |
| Storage adapter     | Persistence for users, refresh tokens, and optional audit logs; declared capabilities checked by core                    |
| Email adapter       | Verification, reset, and optional security notification delivery                                                         |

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

`@cred-kit/express` depends at runtime only on `@cred-kit/core`; `@cred-kit/mongo-storage` and
`@cred-kit/smtp` are optional dependencies loaded only when selected. `express` and
`express-rate-limit` are required peers; `mongoose` and `nodemailer` are optional peers for the
bundled adapters. `cookie-parser` is no longer used.

Notable exports:

- `@cred-kit/core` — services such as `register`, `resendVerification`, `verifyEmail`, `login`,
  `logout`, `refresh`, `forgotPassword`, `resetPassword`, `findOrCreateOAuthUser`,
  `linkOAuthAccount`, `oauthCallback`, `getProfile`, `updateProfile`, `updatePassword`,
  `deleteAccount`, and `getAuditLogs`; adapter interfaces/contract assertions; Zod schemas;
  token, password, username, audit, and log helpers; `createInMemoryDatabase` and
  `createNoopEmailAdapter`; email HTML templates (10).
- `@cred-kit/express` — `credExpress`, `createCoreRuntime`, `resolveCredConfig`,
  `resolveCredRateLimits`, `createCoreAuthConfig`, `createAuthGuard`, `defaultCredRateLimits`,
  `createCsrfProtection`, `CSRF_COOKIE_NAME`, `CSRF_HEADER_NAME`, `createRateLimiter`,
  `createRateLimiters`, `createHealthLimiter`, and the public configuration/type exports.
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
npm install @cred-kit/express express express-rate-limit mongoose nodemailer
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
Registration sends verification mail off the request path: if delivery fails, the pending account is
kept and the send counters are reset so the user can request a resend, while the registration
request still returns its neutral `201` response. Forgot-password persists the reset token and
attempts delivery asynchronously without revealing send failures. To use Resend instead of SMTP,
replace the `SMTP_*` fields with `RESEND_API_KEY: process.env.RESEND_API_KEY!` and set
`provider: 'resend'` in production (explicit `provider` is required in production and whenever both
SMTP and Resend settings are present). To run without email, set `email: false` (or omit `email`)
and `core: { requireEmailVerification: false }`; the four email-dependent routes are then not
mounted.

## How it works

A request passes through the mounted router:

```text
request
  -> @cred-kit/express router
     -> request-id middleware (X-Request-Id)
     -> no-store/security headers + optional trustProxy application
     -> origin protection for unsafe methods
     -> optional /health route (before CSRF; sets no cookies)
     -> signed/bound CSRF middleware
     -> /auth/* or /profile/*
        -> broad rate limiter
        -> strict cookie parser (duplicate cookie names rejected)
        -> route-specific rate limiter
        -> requireAuth on protected routes
        -> express.json({ limit }) and Zod validation where a body is accepted
        -> controller
           -> @cred-kit/core service
              -> storage adapters and optional email adapter
  -> error handler
```

Routes are relative to the mount point. With the default `basePath: '/api'`, the full paths are:

| Method   | Path                              | Access         | Description                                                                 |
| -------- | --------------------------------- | -------------- | --------------------------------------------------------------------------- |
| `POST`   | `/api/auth`                       | Public         | Register with a neutral response; sends verification asynchronously; `201` |
| `POST`   | `/api/auth/login`                 | Public         | Log in with email or username plus password; sets cookies                  |
| `POST`   | `/api/auth/logout`                | Refresh cookie | Verify the refresh token, delete its whole family, and clear cookies        |
| `POST`   | `/api/auth/refresh`               | Refresh cookie | Rotate the refresh token and issue a new access token                      |
| `GET`    | `/api/auth/csrf-token`            | Public         | Return the signed CSRF token in the envelope (cookies are set by middleware) |
| `GET`    | `/api/auth/verify-email/:token`   | Public         | Email-gated. Verify an email address; always redirects to the client       |
| `POST`   | `/api/auth/resend-verification`   | Public         | Email-gated. Resend a verification email if eligible; generic response     |
| `POST`   | `/api/auth/forgot-password`       | Public         | Email-gated. Request a reset link; always returns the same message         |
| `POST`   | `/api/auth/reset-password`        | Public         | Email-gated. Reset a password with `{ token, password }` in the body       |
| `GET`    | `/api/auth/google`                | Public         | Start Google OAuth login                                                    |
| `GET`    | `/api/auth/google/link`           | Access cookie  | Start explicitly linking a Google identity to the signed-in account        |
| `GET`    | `/api/auth/google/callback`       | Public         | Finish Google OAuth login or explicit link                                  |
| `GET`    | `/api/auth/github`                | Public         | Start GitHub OAuth login                                                    |
| `GET`    | `/api/auth/github/link`           | Access cookie  | Start explicitly linking a GitHub identity to the signed-in account        |
| `GET`    | `/api/auth/github/callback`       | Public         | Finish GitHub OAuth login or explicit link                                  |
| `GET`    | `/api/profile/me`                 | Access cookie  | Return the current profile without the password                            |
| `PUT`    | `/api/profile/me`                 | Access cookie  | Partially update username, bio, phone number, or gender                    |
| `DELETE` | `/api/profile/me`                 | Access cookie  | Re-authenticated delete (`{ password }` for local, `{ confirm: true }` for social); revoke refresh tokens, clear/rotate cookies |
| `POST`   | `/api/profile/me/change-password` | Access cookie  | Change the password using the current password                             |
| `GET`    | `/api/profile/me/audit-logs`      | Access cookie  | Return paginated audit logs, newest first                                  |
| `GET`    | `/api/health`                     | Public         | Readiness check for bundled storage/mail (3s timeout, 5s cache); no CSRF cookies |

Unmatched paths fall through to the host application's 404 handler. In email-less mode the four
email-gated routes above are not mounted and also fall through.

### Response format

Successful JSON responses use:

```json
{ "success": true, "message": "Logged in successfully", "data": {}, "requestId": "..." }
```

Errors use the same envelope:

```json
{
  "success": false,
  "message": "Invalid Credentials",
  "error": "Invalid Credentials",
  "requestId": "..."
}
```

`requestId` is present when the request carries or receives a valid `X-Request-Id` (safe
`[A-Za-z0-9._:-]{1,128}` value) or generated UUID; the same id is returned in the `X-Request-Id`
response header. Zod validation failures are the exception and return
`400 { "errors": [ ...issues ] }`. Rate-limit responses return the configured message string with
status `429`, not the JSON envelope.

### CSRF and origin protection

Every unsafe request (`POST`, `PUT`, `PATCH`, `DELETE`) is checked against the exact origins of
`clientUrl` and `backendUrl`. Missing `Origin`/`Referer` headers are allowed for `strict`/`lax`
cookies; malformed or mismatched headers return `403 Invalid origin` (and record an
`authorization_failure` audit event). With `cookies.sameSite: 'none'`, a verifiable matching origin
header is required.

Unsafe requests must also echo the current signed CSRF token in the `X-CSRF-Token` header. The
token cookie (`csrfToken` / `__Host-csrfToken`) holds `<bindingId>.<expiresAt>.<hmac>` signed with
`jwtSecret` and is paired with an `httpOnly` binding cookie (`credCsrfBinding` /
`__Host-credCsrfBinding`); both are scoped to `/` and expire after
`cookies.csrfTokenMaxAgeMs` (default 2 hours, capped at the refresh-cookie lifetime). The router
rotates the token and binding on login, logout, refresh, account deletion, and OAuth
login/link completion. The only exemptions are `POST /auth`, `POST /auth/login`,
`POST /auth/forgot-password`, `POST /auth/resend-verification`, and
`POST /auth/reset-password`; logout, refresh, profile changes, and OAuth link starts are protected.
Requests that repeat a cookie name are rejected with `400 Duplicate cookie names are not allowed`.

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
| `email`         | Conditional | —                    | Email service options or a prebuilt `EmailAdapter`; optional (`false`/`null`/omitted) only when `core.requireEmailVerification: false` |
| `jwtSecret`     | Yes      | —                       | HS256 signing secret; at least 32 characters                                         |
| `clientUrl`     | Yes      | —                       | Absolute URL used for verification and OAuth redirects; HTTPS required in production |
| `backendUrl`    | Yes      | —                       | Absolute public API URL used to build OAuth callback URLs; HTTPS required in production; do not include `basePath` |
| `basePath`      | No       | `/api`                  | Public mount path; must match the path passed to `app.use(...)`                      |
| `oauth`         | No       | `{}`                    | Optional Google and GitHub `clientId` / `clientSecret` pairs                         |
| `cookies`       | No       | see below               | Cookie names, paths, lifetimes, `secure`, `sameSite`, `domain`, encryption key/version/previous keys, `csrfTokenName`/`csrfTokenMaxAgeMs` |
| `rateLimits`         | No       | `defaultCredRateLimits` | Partial overrides for any limiter                                                 |
| `rateLimitStoreFactory` | No    | in-memory store         | Builds one store per limiter from a unique `keyPrefix`; required in production unless `dangerouslyAllowMemoryRateLimit` |
| `core`               | No       | core defaults           | Token lifetimes, JWT issuer/audience, rotation grace, verification/local-auth toggles, bcrypt rounds, lockout policy, resend/reset cooldowns and hourly caps, unverified TTL, `passwordResetPageUrl`, audit page/limit/retention |
| `jsonBodyLimit`      | No       | `10kb`                  | JSON body limit for the mounted router (maximum `1mb`)                            |
| `logger`             | No       | `console`               | Object with `error(...args)` (and optional `info(...args)`); forwarded to core, security audit, and email providers |
| `health`             | No       | enabled                 | Health-route toggle, optional async check (default readiness ping/verify with 3s timeout and 5s cache), and rate-limit override |
| `trustProxy`         | No       | unset                   | Applies Express `trust proxy` for the router (boolean, non-negative hop count, or non-empty string) |
| `dangerouslyAllowInsecureCookies` | No | `false`               | Escape hatch allowing `cookies.secure: false` in production (local testing only)   |
| `dangerouslyAllowMemoryRateLimit` | No | `false`               | Escape hatch allowing the in-memory rate-limit store in production                 |
| `dangerouslyAllowParentDomainCookies` | No | `false`            | Escape hatch allowing `cookies.domain` in production; logs a warning               |

In production (`NODE_ENV === 'production'`) startup also requires HTTPS `clientUrl`, `backendUrl`,
`core.passwordResetPageUrl`, and `email.BACKEND_URL`; rejects insecure cookies, a missing
`rateLimitStoreFactory`, and parent-domain cookies unless the matching `dangerouslyAllow*` flag is
explicitly set. Outside production, plain `http` URLs are accepted only for loopback hosts.

`database` accepts exactly one shape:

```ts
// Build the bundled MongoDB adapter. Optional `mongooseOptions` apply to the
// uri form; `auditRetentionMs` controls the audit TTL (default 90 days).
database: {
  uri: process.env.MONGO_URI!,
  mongooseOptions: {},
  auditRetentionMs: 90 * 24 * 60 * 60 * 1000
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

`email` accepts either the bundled email service options, a prebuilt core `EmailAdapter`, or
`false`/`null`/omitted for email-less mode (requires `core.requireEmailVerification: false`):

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
connection is not already secure; `requireTLS: false` is rejected for credentialed or production
non-loopback hosts. `SMTP_USER` and `SMTP_PASS` must be set together. `provider` is required in
production and whenever both `SMTP_HOST` and `RESEND_API_KEY` are configured; otherwise the provider
is auto-selected only in development (`resend` when `RESEND_API_KEY` is set, else `smtp`). Resend
base URLs must be HTTPS except loopback hosts. `EMAIL_FROM` must be a single valid mailbox. Set
`verifyOnStart: true` if you want startup to fail when the email credentials are invalid; it
defaults to `false`.

`authPathPrefix` is derived from `basePath` as `${basePath}/auth` (so `/api` → `/api/auth`).
Email verification links are built from `BACKEND_URL` plus that prefix. If `email.authPathPrefix`
is supplied it must match the derived value; mismatches fail at startup. `email.resetTokenTtlMs`
must also match `core.resetTokenTtlMs` when supplied.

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
| `verificationMaxSendsPerHour` | `5` | Maximum verification emails per rolling hour per account           |
| `passwordResetCooldownMs` | `60000` (1 minute) | Minimum delay between password-reset emails            |
| `passwordResetMaxSendsPerHour` | `5` | Maximum password-reset emails per rolling hour per account      |
| `unverifiedAccountTtlMs` | `604800000` (7 days)  | Retention before an unverified account becomes reclaimable       |
| `passwordResetPageUrl`   | `${clientUrl}/reset-password` | Absolute client page for reset links; token goes in `#token=` |
| `auditMaxLimit`          |                 `100` | Maximum audit-log page size                                      |
| `auditDefaultLimit`      |                  `20` | Default audit-log page size                                      |
| `auditMaxPage`           |                 `100` | Maximum accepted 1-based audit-log page number                   |
| `auditRetentionMs`       | `7776000000` (90 days) | Audit-log retention (Mongo TTL index)                           |
| `jwtIssuer`              | `'cred-kit'`          | Expected/issued access-token `iss` claim                         |
| `jwtAudience`            | `'cred-kit'`          | Expected/issued access-token `aud` claim                         |
| `refreshRotationGraceMs` | `10000` (0–5 minutes) | Idempotent grace window for a just-rotated refresh token        |
| `requireEmailVerification` | `true`              | Require verification before local login; `false` enables email-less mode |
| `localAuthEnabled`       | `true`                | Allow local register/login; `false` returns `403 LOCAL_AUTH_DISABLED` |

Core validates overrides strictly: unknown keys, explicit `undefined` values, and out-of-range
bounds fail at startup with descriptive `cred-kit: ...` errors.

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
| `profileUpdate`  | 15 min |  50 | `PUT /profile/me`, `DELETE /profile/me`, and `POST /profile/me/change-password` |
| `health`         | 60 sec |  30 | `GET /health` (configured via `health.rateLimit`)        |

Each rule accepts a partial override:

```ts
rateLimits: {
  login: { max: 10, windowMs: 10 * 60 * 1000 },
  register: { message: 'Registration is temporarily limited.' },
}
```

A route passes through the broad group limiter and its route-specific limiter, so the tighter
budget wins. The limiters use `express-rate-limit`'s default in-memory store; counters are per
process and are not shared across instances. Production startup requires a `rateLimitStoreFactory`
(one store per limiter from a unique `keyPrefix`) unless `dangerouslyAllowMemoryRateLimit` is set.

### Environment variables

The packages read only `process.env.NODE_ENV`; it determines the default value of
`cookies.secure` (`NODE_ENV === 'production'`) and enables the production configuration guards.
Everything else — MongoDB credentials, the JWT secret, SMTP or Resend credentials, URLs, and OAuth
client secrets — is read by the host application and passed into `credExpress`.

## Security model

| Area               | Implemented behavior                                                                                                 |
| ------------------ | -------------------------------------------------------------------------------------------------------------------- |
| Passwords          | bcrypt with 10 rounds by default; NFKC-normalized, 8–72 chars/bytes, uppercase + digit, local common-password screen; never returned in API responses |
| Access token       | HS256 JWT, 15 minutes by default, payload `{ id, email, username, tokenType: 'access', tokenVersion, iss, aud, jti }`; `verifyAccessToken` checks issuer/audience/`jti`; guards reject missing, deleted, unverified, or stale-version users |
| JWT secret         | Must be a non-empty string of at least 32 characters; checked before signing                                         |
| Refresh token      | Opaque `lookupId.secret`, 7 days by default; only the secret is bcrypt-hashed at rest; bound to `tokenVersion`       |
| Rotation           | Refresh atomically claims the old token with compare-and-set, stores an encrypted successor, and issues a successor in the same family (not a cross-collection transaction); a replayed predecessor inside `refreshRotationGraceMs` (default 10s) returns the same successor idempotently |
| Replay detection   | Presenting a consumed refresh token outside the grace window revokes the entire family and sends a best-effort session-revoked notice |
| Email verification | Required by default (`requireEmailVerification`); single-use, 24 hours by default, bcrypt-hashed token secret; registration sends off the request path and never throws `EMAIL_SEND_FAILED`; resend cooldown/hourly cap and 7-day unverified-account expiry; same-token replay is idempotent. Email-less mode sets `requireEmailVerification: false` and creates verified accounts |
| Password reset     | Single-use, 1 hour by default, bcrypt-hashed token secret; token sent in `#token=` fragment, never a path/query; cooldown/hourly cap; all refresh tokens revoked and `tokenVersion` incremented before the password changes |
| Session revocation | Password reset/change, explicit OAuth linking, and account deletion invalidate access and refresh tokens |
| Account deletion   | Requires the current password for local accounts or `confirm: true` for social accounts; deletes refresh tokens and audit logs best-effort, writes an anonymized tombstone, and notifies the owner |
| Login lockout      | 5 failed attempts trigger a 15-minute lock and a best-effort lockout notification; an active lock is not extended by further failures |
| Enumeration        | Unknown, locked, expired-unverified, and wrong-password logins all return `Invalid Credentials` with a dummy bcrypt path; registration returns a neutral `201` for existing accounts (optional `sendAccountExists` notice); forgot-password and resend-verification return canonical messages; identifier hashes are audited |
| OAuth state        | Random 32-byte state plus PKCE S256 verifier, both in `httpOnly` cookies and checked on callback                        |
| OAuth linking      | Explicit authenticated link flow only; signed link state binds user/provider/expiry/nonce, no automatic email linking, local `provider` preserved, user notified |
| Origins            | Unsafe requests require an exact allowed origin when `Origin`/`Referer` is present (required for `sameSite: none`); malformed or mismatched origins return `403` |
| CSRF               | Signed, session-bound token (`<bindingId>.<expiresAt>.<hmac>` in the readable cookie plus an `httpOnly` binding cookie), rotated on login/logout/refresh/delete/OAuth completion; unsafe requests require `X-CSRF-Token` on every non-exempt route |
| Cookie integrity   | Strict cookie parser rejects duplicate cookie names with `400`; `__Host-` names/paths are enforced when secure; production requires secure cookies and rejects parent-domain cookies by default |
| Response headers   | Every router response carries `Cache-Control: no-store`, `Pragma: no-cache`, `Vary: Cookie`, and `Referrer-Policy: no-referrer`; JSON is written without ETags |
| Audit logs         | Bounded fire-and-forget queue (1000 pending events, dropped with stats if full); failures never break the audited operation; metadata redacted/capped; retention configurable (90-day default TTL in MongoDB); account deletion removes audit logs best-effort |
| Transport          | Cookies, CSRF, CORS, HTTPS, and rate limiting are split between the adapter and the host as described below          |

### Cookies

| Cookie              | Default name (`secure: true`) | Path                                    | Max-Age | Flags                                                                                                    |
| ------------------- | ----------------------------- | --------------------------------------- | ------: | -------------------------------------------------------------------------------------------------------- |
| Access token        | `token` / `__Host-token`      | `${basePath}` (`/` at root; `/` for `__Host-`) | 15 min | `httpOnly`, configured `sameSite` (`strict` default), `secure` in production by default              |
| Refresh token       | `refreshToken` / `__Host-refreshToken` | `${basePath}/auth` (or `/` for `__Host-`) | 7 days | `httpOnly`, configured `sameSite` (`strict` default), `secure` in production by default, encrypted value |
| CSRF token          | `csrfToken` / `__Host-csrfToken` | `/`                                 |  2 hours (default, capped at refresh max-age) | not `httpOnly`, configured `sameSite` (`strict` default), `secure` in production by default              |
| CSRF binding        | `credCsrfBinding` / `__Host-credCsrfBinding` | `/`                     |  2 hours (same as CSRF token) | `httpOnly`, configured `sameSite`, `secure` in production by default                                     |
| OAuth state         | `oauth_state` / `__Host-oauth_state` | `${basePath}/auth` (or `/` for `__Host-`) | 10 min | `httpOnly`, `sameSite=lax`, `secure` in production by default                                            |
| OAuth PKCE verifier | `oauth_code_verifier` / `__Host-oauth_code_verifier` | `${basePath}/auth` (or `/` for `__Host-`) | 10 min | `httpOnly`, `sameSite=lax`, `secure` in production by default                                            |

When `cookies.secure` is `true` (the production default), default names use the `__Host-` prefix,
which requires `Path=/` and no `Domain`; configured `__Host-` names require `cookies.secure: true`,
no `cookies.domain`, and `cookies.accessTokenPath: '/'`. The refresh-token cookie value is encrypted
with AES-256-GCM as `v${cookieKeyVersion}.${iv}.${tag}.${ciphertext}` (base64url). The key is
HKDF-SHA256 derived from `cookies.cookieEncryptionKey` if supplied, otherwise from `jwtSecret` with a
cookie-specific context. Legacy 3-part cookies decrypt with the old SHA-256-derived key. Rotate with
`cookieKeyVersion` plus `cookiePreviousEncryptionKeys`; previous key versions may not reuse the
current version. The access token and refresh token lifetimes are configured separately: the JWT
expiry comes from `core.accessTokenExpiry`, while cookie lifetimes come from
`cookies.accessTokenMaxAgeMs` and `cookies.refreshTokenMaxAgeMs` and may not exceed core token
lifetimes. `cookies.accessTokenPath` defaults to `basePath` (`/` when mounted at root or using
`__Host-` names). Cross-site `clientUrl`/`backendUrl` deployments must set `sameSite: 'none'` and
`secure: true`; both origins are the exact allowed origins for origin protection.

### Host responsibilities

cred-kit does not add CORS or helmet. Configure those in the host application, or pass `trustProxy`
to `credExpress` (or set `app.set('trust proxy', ...)`) when the API runs behind a proxy so rate
limits and audit IPs see the client address. Serve the API over HTTPS and set `cookies.secure: true`
outside production when you do.

## Known limitations

- **No CORS or helmet.** These remain host responsibilities; proxy trust is configurable via
  `trustProxy`.
- **Rate-limit stores are in-memory by default.** Counters are per process. Pass
  `rateLimitStoreFactory` to share them across processes (required in production unless
  `dangerouslyAllowMemoryRateLimit` is set); the factory receives a distinct key prefix per limiter.
- **Email is optional only without verification.** Omitting `email` requires
  `core.requireEmailVerification: false`; the verify-email, resend-verification, forgot-password,
  and reset-password routes are then not mounted.
- **ESM-only.** The packages publish `dist/index.mjs` and `dist/index.d.mts` with no CommonJS
  `require` condition.
- **`basePath` must match the mount path.** A mismatch scopes cookies to the wrong path and builds
  the wrong OAuth callback URL. Verification-link `authPathPrefix` is derived as
  `${basePath}/auth` and mismatched `email.authPathPrefix` values fail startup. Password-reset links
  use `core.passwordResetPageUrl` instead.
- **No cross-store transactions or durable email outbox.** Storage contracts require atomic
  compare-and-set and uniqueness, not multi-collection transactions. Some notifications and
  forgot-password delivery are asynchronous/best-effort, and audit writes can be dropped when the
  bounded queue is full; see [SECURITY.md](SECURITY.md) for guarantees and non-guarantees.
- **No built-in CORS, security headers, or shared rate-limit store.** See
  [SECURITY.md](SECURITY.md) and configure them in the host; production startup enforces HTTPS,
  secure cookies, and a shared limiter store by default.
- **Password policy uses a bundled common-password list**, not an external breached-password feed.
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
| `@cred-kit/core`                | Vitest with in-memory fakes                                     |     9 |   230 | Neutral registration/async verification, resend/verification caps, unverified expiry, password policy/username rules, password-first login/lockout/notifications, JWT claims, refresh rotation/grace/revocation, password reset async/rollback, explicit OAuth linking/PKCE, re-authenticated deletion/tombstone, audit queue/sanitization/pagination, log redaction, token helpers, config validation, in-memory/no-op adapters, validators |
| `@cred-kit/mongo-storage`       | Vitest + `mongodb-memory-server`                                |    10 |   228 | User, refresh-token, and audit models/adapters, indexes, TTLs, write allowlists, sensitive omission/`includeSensitive`, fail-closed filters/`allowEmptyFilter`, update validation, TLS/connection rules, model collisions, atomic updates, `ping()`, startup initialization, and adapter conformance |
| `@cred-kit/smtp`                | Vitest                                                          |     6 |   118 | SMTP transport options and TLS guard, Resend HTTP behavior/HTTPS rules, bounded errors, retries, idempotency keys, sender validation, link construction, reliability queue/circuit breaker, and 10 email templates |
| `@cred-kit/express`             | Vitest with Supertest and in-memory adapter fakes               |     9 |   115 | Neutral registration/async verification, login, email-less mode, resend, refresh, logout, reset, OAuth PKCE/link, request IDs, origin/CSRF (signed binding/rotation/duplicate cookies), rate-limit/security auditing, cookie encryption/rotation/`__Host-` naming, production config guards/`trustProxy`, health readiness, auth guard/session revocation, store factory, error mapping, and profiles |
| `@cred-kit/adapter-conformance` | Vitest with broken/fake adapters                                |     1 |    10 | Executable checks for atomic compare-and-set, query operators, duplicate-key translation, sensitive omission/`includeSensitive`, fail-closed filters, and safe deletion                                                               |
| `apps/cred-testing`             | none                                                            |     0 |     0 | No tests                                                                                                                                                                   |

That is **701 tests across 35 files**. The first DB-backed run downloads a MongoDB binary for
`mongodb-memory-server`; CI caches it under `.mongodb-binaries`.


## Contributing

Open an issue or pull request at [github.com/NehanAhmed/cred-kit](https://github.com/NehanAhmed/cred-kit).
Before submitting, run `pnpm build`, `pnpm lint`, `pnpm typecheck`, and `pnpm test`, and keep
changes scoped to the affected package.

## License

MIT. See [LICENSE](./LICENSE).

Copyright © 2026 Nehan Ahmed — cred-kit
