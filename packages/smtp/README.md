# @cred-kit/smtp

Email delivery for [cred-kit](https://github.com/NehanAhmed/cred-kit) authentication flows. This package
implements core's `EmailAdapter` contract over either **SMTP (Nodemailer)** or the **Resend HTTP
API**, so switching transports is a configuration change rather than a code change.

ESM only · Node.js 22+ · MIT

---

## Table of contents

- [Why this package](#why-this-package)
- [Features](#features)
- [Installation](#installation)
- [Quick start](#quick-start)
- [Choosing a transport](#choosing-a-transport)
- [What gets sent](#what-gets-sent)
- [Configuration reference](#configuration-reference)
  - [Service options](#service-options)
  - [SMTP options](#smtp-options)
  - [Resend options](#resend-options)
- [Lifecycle](#lifecycle)
- [Error handling](#error-handling)
- [Security notes](#security-notes)
- [Using it with `@cred-kit/core`](#using-it-with-cred-core)
- [Public API](#public-api)
- [Scope and non-goals](#scope-and-non-goals)
- [Project layout](#project-layout)
- [Development](#development)
- [Troubleshooting](#troubleshooting)
- [License](#license)

---

## Why this package

cred-kit needs to send ten transactional/security emails: address verification, password reset,
OAuth account-linked notice, password changed, password reset completed, account deleted, account
exists, account locked, sessions revoked, and new-login notification. The messages themselves —
subjects, HTML, expiry copy, and the link builders — belong to `@cred-kit/core`. The transport that
actually delivers them is an operational decision: a self-hosted SMTP relay in one deployment, a
hosted API in another.

`@cred-kit/smtp` keeps that decision at the edge:

- **One contract in.** It returns core's `EmailAdapter`, including the required
  `sendEmailVerification` and `sendPasswordReset` methods and all eight optional notification methods
  (`sendOAuthAccountLinked`, `sendPasswordChanged`, `sendPasswordResetCompleted`,
  `sendAccountDeleted`, `sendNewLogin`, `sendAccountExists`, `sendAccountLocked`,
  `sendSessionRevoked`).
- **Two transports out.** SMTP via Nodemailer, or Resend over HTTPS.
- **No drift.** Both transports share the same adapter, so link handling, subjects and expiry
  formatting are identical regardless of provider.
- **Fail loudly at construction, not at 3 a.m.** Invalid configuration throws while the service is
  being built, with messages that name the exact option. Provider selection is explicit in
  production and when both transports are configured, so a typo or stray environment variable
  cannot silently switch providers.

## Features

| Area | Behavior |
| --- | --- |
| Transports | SMTP (pooled Nodemailer) and Resend (`POST /emails`) |
| Message intents | Verification link, client password-reset link, OAuth linked, password changed, reset completed, account deleted, account exists, account locked, sessions revoked, and new-login notices |
| Provider selection | Explicit `provider` wins; required in production and when both `SMTP_HOST` and `RESEND_API_KEY` are configured; development auto-detects Resend when a key is present, else SMTP |
| Validation | Options, `EMAIL_FROM` (single address, no control characters), `BACKEND_URL`, Resend base URL, and reset URLs require HTTPS in production (loopback HTTP allowed only outside production); TLS combinations are validated at construction/send time |
| SMTP hardening | TLS 1.2 floor, `requireTLS` by default (rejects `false` with credentials or production non-loopback hosts), pooled connections, finite timeouts (5s connect/greeting, 15s socket) |
| Resend hardening | HTTPS in production except non-production loopback HTTP endpoints, 5s per-attempt timeout default, bounded retries with jitter, `Retry-After`, bounded error response reading (8 KB) and 300-char provider detail, sanitized `Idempotency-Key` limited to 128 characters |
| Reliability guard | Process-local bounded concurrency and queue (default 5 concurrent, 50 queued) plus a circuit breaker after 5 consecutive failures with a 30s cooldown |
| Observability | Optional logger reports the selected provider; failures carry the transport error as `cause`; recipient addresses are omitted and the API key is redacted from messages; `emailService` returns the selected `provider` |
| Runtime footprint | `@cred-kit/core` is a dependency and `nodemailer` is a peer; the only Node built-in used is `node:crypto` |
| Types | Full TypeScript declarations, ESM output |

## Installation

`@cred-kit/smtp` is a public package. `@cred-kit/core` is a regular dependency and is installed with
the adapter; `nodemailer` is declared as a **peer dependency**, so the host application owns that
copy:

```bash
pnpm add @cred-kit/smtp nodemailer
```

```bash
npm install @cred-kit/smtp nodemailer
```

> **Note**
> `nodemailer` is a required peer dependency even when you use the Resend provider. The package
> entry point imports the SMTP transport statically, so Nodemailer is loaded whenever
> `@cred-kit/smtp` is imported.

## Quick start

### SMTP

```ts
import { emailService } from '@cred-kit/smtp';

const { EMAIL, provider, verify, close } = await emailService({
  EMAIL_FROM: 'no-reply@example.com',
  BACKEND_URL: 'https://api.example.com',
  provider: 'smtp',
  SMTP_HOST: 'smtp.example.com',
  SMTP_PORT: 587,
  SMTP_USER: process.env.SMTP_USER,
  SMTP_PASS: process.env.SMTP_PASS,
});

// Optional: check credentials/connectivity before serving traffic.
await verify();
```

### Resend

```ts
import { emailService } from '@cred-kit/smtp';

const { EMAIL, provider, close } = await emailService({
  EMAIL_FROM: 'no-reply@example.com',
  BACKEND_URL: 'https://api.example.com',
  provider: 'resend', // explicit in production; optional auto-detect in development
  RESEND_API_KEY: process.env.RESEND_API_KEY,
});
```

### Sending

```ts
// Required methods from core's EmailAdapter contract.
await EMAIL.sendEmailVerification('user@example.com', rawVerificationToken);
await EMAIL.sendPasswordReset(
  'user@example.com',
  'https://app.example.com/reset-password#token=rawResetToken'
);

// Optional notification methods (implemented by this package, called best-effort by core).
await EMAIL.sendOAuthAccountLinked?.('user@example.com', 'google');
await EMAIL.sendPasswordChanged?.('user@example.com', { idempotencyKey: 'req-1:password-changed' });
await EMAIL.sendPasswordResetCompleted?.('user@example.com');
await EMAIL.sendAccountDeleted?.('user@example.com');
await EMAIL.sendNewLogin?.('user@example.com', { ip: '203.0.113.10', userAgent: 'Mozilla/5.0' });
await EMAIL.sendAccountExists?.('user@example.com');
await EMAIL.sendAccountLocked?.('user@example.com', { lockoutUntil: new Date(Date.now() + 900_000) });
await EMAIL.sendSessionRevoked?.('user@example.com');
```

`sendPasswordReset` receives the **complete client reset URL** built by core from the configured
`clientUrl` and `passwordResetPageUrl`. The adapter validates that it is an absolute `http(s)` URL
whose fragment carries `token=`, embeds it unchanged in the HTML, and never builds a reset link from
`BACKEND_URL`. Verification links are still built by this package from `BACKEND_URL` and
`authPathPrefix`.

Each call resolves only after the transport has accepted the message. Rejections propagate, which
lets core handle failures deliberately: registration keeps a pending account with cleared resend
timestamps so the user can retry, and password-reset delivery is scheduled asynchronously by core
with best-effort rollback of the pending token/counters rather than surfacing a delivery error to
the client. Notification sends (OAuth linked, password changed, reset completed, account deleted,
new login, account exists, account locked, sessions revoked) are best-effort: core swallows their
rejections so a delivery failure never undoes the completed operation.

`EmailSendOptions` accepts an optional `idempotencyKey`. Core passes
`${requestId}:${operation}` so retries can be correlated across logs and providers. Resend forwards
the sanitized key as the `Idempotency-Key` header; SMTP ignores it because Nodemailer has no
equivalent header.

### Shutdown

```ts
process.once('SIGTERM', () => {
  close(); // releases pooled SMTP connections; no-op for Resend
});
```

## Choosing a transport

`provider` is optional only in development with one transport configured. `resolveProvider`
applies these rules in order:

| Condition | Result |
| --- | --- |
| `provider: 'smtp'` | `smtp` (explicit wins, even if a Resend key is also present) |
| `provider: 'resend'` | `resend` (explicit wins, even if SMTP options are also present) |
| Unknown `provider` value | Throws `@cred-kit/smtp: "provider" must be one of smtp, resend, received "..."` |
| No `provider`, both `SMTP_HOST` and `RESEND_API_KEY` are non-blank | Throws `@cred-kit/smtp: "provider" is required when both SMTP_HOST and RESEND_API_KEY are configured` |
| No `provider`, `NODE_ENV === 'production'` | Throws `@cred-kit/smtp: "provider" must be set explicitly to "smtp" or "resend" in production` |
| No `provider` (development), `RESEND_API_KEY` is a non-blank string | `resend` |
| No `provider` (development), no usable `RESEND_API_KEY` | `smtp` |

An explicit `provider` always wins — including when it contradicts the environment:

```ts
// Resend key present, but SMTP is still selected. SMTP options are then required.
await emailService({ ...baseOptions, provider: 'smtp', RESEND_API_KEY: 're_...' });
```

Pin `provider` explicitly in production and whenever both sets of credentials may be present.
Only the selected transport's settings are validated. The selected provider is returned on the
service result (`{ EMAIL, provider, verify, close }`) and reported through an optional `logger`
via `logger.info(\`@cred-kit/smtp: selected email provider "${provider}"\`)`. `resolveProvider` is
exported if you need the same decision logic elsewhere.

## What gets sent

Both transports send exactly one HTML part. All ten templates come from `@cred-kit/core`
(`emailVerification`, `passwordReset`, `oauthAccountLinked`, `passwordChanged`,
`passwordResetCompleted`, `accountDeleted`, `accountExists`, `accountLocked`, `sessionRevoked`,
`newLogin`); this package supplies the verification link, the reset expiry line, validates the
caller's reset URL, and supplies the new-login/lockout details.

| Adapter method | Subject | Content |
| --- | --- | --- |
| `sendEmailVerification(email, rawToken, options?)` | `Email Verification` | Link `${BACKEND_URL}${authPathPrefix}/verify-email/${encodeURIComponent(rawToken)}` |
| `sendPasswordReset(email, resetUrl, options?)` | `Password Reset Link` | The supplied absolute `http(s)` URL, unchanged, with its `#token=...` fragment |
| `sendOAuthAccountLinked(email, provider)` | `OAuth Account Linked` | Security notice naming `google` or `github`; no link |
| `sendPasswordChanged(email, options?)` | `Password Changed` | Security notice that the password was changed |
| `sendPasswordResetCompleted(email, options?)` | `Password Reset Completed` | Security notice that the reset completed |
| `sendAccountDeleted(email, options?)` | `Account Deleted` | Security notice that the account was deleted |
| `sendAccountExists(email, options?)` | `Account Already Exists` | Neutral notice that an account exists for the address; no link |
| `sendAccountLocked(email, details, options?)` | `Account Locked` | Security notice with optional `details.lockoutUntil` timestamp |
| `sendSessionRevoked(email, options?)` | `Sessions Revoked` | Security notice that reuse detection revoked sessions |
| `sendNewLogin(email, details, options?)` | `New Login` | Alert showing optional IP `details.ip` and user agent `details.userAgent` |

Details:

- `EMAIL_FROM` is validated as a single address, at most 320 characters, with no control characters
  (including CR/LF). A display name in `Name <address@example.com>` form is allowed when it contains
  no invalid characters; multiple addresses or malformed brackets are rejected. The validated string
  is used verbatim.
- `BACKEND_URL` must be an absolute `http(s)` URL with no query string or fragment, and must use
  `https` in production (plain `http` is accepted only for loopback hosts outside production). It is
  normalized once: trailing slashes are stripped, so both `https://api.example.com` and
  `https://api.example.com/` produce a single-slash URL.
- `authPathPrefix` defaults to `/api/auth` and applies **only to verification links**. Set it when
  your host mounts the auth router somewhere else. It must start with `/`, must not end with `/`,
  cannot be `/`, and must not contain a query string, fragment, whitespace, or quote characters.
- Verification tokens are URL-encoded before they are embedded.
- `sendPasswordReset` rejects a reset URL that is relative, uses a scheme other than `http`/`https`,
  uses plain `http` in production (or on a non-loopback host outside production), or does not carry
  a non-empty `token` parameter in its fragment. The URL is otherwise passed through verbatim — the
  token stays in the fragment and is never placed in a path or query string.
- The reset email states when the link expires, formatted in `timeZone` (default `UTC`) with an
  explicit zone suffix, for example `Nov 19, 2026, 9:15 AM UTC`.
- The package never places a raw verification token or reset token in an error message; wrapper
  errors name only the subject (`@cred-kit/smtp: failed to send "<subject>"`) and never include the
  recipient address. Invalid reset URLs are rejected before any transport call.
- `options.idempotencyKey` is forwarded to the transport; Resend sanitizes it to
  `[A-Za-z0-9._:-]`, truncates to 128 characters, and substitutes a UUID when nothing usable
  remains. With no key, Resend generates a UUID per logical send and reuses it across retries.
  SMTP does not send an idempotency header.
- Notification templates contain no links or tokens; `sendNewLogin` renders stored IP/user agent
  values from `NewLoginDetails`.

## Configuration reference

### Service options

Passed to `emailService(options)`.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `EMAIL_FROM` | `string` | **required** | Single envelope sender for every message (max 320 chars, no control characters, valid address or `Name <address>`). Used verbatim after validation. |
| `BACKEND_URL` | `string` | **required** | Absolute `https` base URL used to build verification links (`http` only for loopback outside production). Must not contain a query string or fragment. |
| `authPathPrefix` | `string` | `'/api/auth'` | Public path prefix for the auth routes, used in verification links only. Must start with `/`, must not be `/` or end with `/`, and must not contain a query string, fragment, whitespace, or quote characters. |
| `provider` | `'smtp' \| 'resend'` | required in production; dev auto-detects | Forces a transport. Required when `NODE_ENV=production` or when both `SMTP_HOST` and `RESEND_API_KEY` are configured. |
| `logger` | `EmailServiceLogger` | none | Optional logger object. `info` receives `@cred-kit/smtp: selected email provider "<provider>"` at startup. |
| `timeZone` | `string` | `'UTC'` | IANA time zone used for the reset-link expiry. Invalid zones throw. |
| `resetTokenTtlMs` | `number` | `3_600_000` (1 hour) | Lifetime shown in the reset email's expiry line. Must be a positive integer. |
| `verifyOnStart` | `boolean` | `false` | Runs `verify()` during construction and throws if it fails. |
| `maxConcurrentSends` | `number` | `5` | Maximum sends in flight at once (`1`–`1000`); additional sends wait in the queue. |
| `maxQueuedSends` | `number` | `50` | Maximum sends waiting for a slot (`1`–`10_000`); excess sends reject with `email send queue is full`. |
| `circuitBreaker.failureThreshold` | `number` | `5` | Consecutive provider failures before the circuit opens (`1`–`1000`). |
| `circuitBreaker.cooldownMs` | `number` | `30_000` | How long the open circuit rejects sends before one probe is allowed (`1`–`3_600_000`). |

`emailService` is `async`, but it performs no network I/O unless `verifyOnStart` is `true`. It
resolves to `{ EMAIL, provider, verify, close }`; `provider` is the selected `'smtp' | 'resend'`.

### SMTP options

Used only when the SMTP provider is selected. `SMTP_HOST` is required; everything else has a safe
default.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `SMTP_HOST` | `string` | **required** | Relay hostname. |
| `SMTP_PORT` | `number \| string` | `587` | Integer between `1` and `65535`. |
| `SMTP_SECURE` | `boolean \| string` | `true` when port is `465` | Implicit TLS (SMTPS). |
| `SMTP_USER` | `string` | — | Must be provided together with `SMTP_PASS`. |
| `SMTP_PASS` | `string` | — | Must be provided together with `SMTP_USER`. Leading/trailing whitespace is preserved. |
| `requireTLS` | `boolean \| string` | `true` unless SMTPS | Starts with `STARTTLS` and refuses plaintext. Ignored when `secure` is enabled. Setting it to `false` is rejected when credentials are configured or when `NODE_ENV=production` and the host is not loopback (`localhost`, `127.0.0.1`, `::1`, `[::1]`). |
| `maxConnections` | `number` | `5` | Pooled connections, `1`–`100`. |
| `maxMessages` | `number` | `100` | Messages per connection before reconnecting. |
| `timeouts.connection` | `number` | `5_000` ms | Time allowed to establish the TCP connection. |
| `timeouts.greeting` | `number` | `5_000` ms | Time allowed for the server greeting. |
| `timeouts.socket` | `number` | `15_000` ms | Socket inactivity tolerated. |

Behavioral notes:

- The transport is **pooled** (`pool: true`) and connections open lazily on the first send or on
  `verify()`. Building the service never blocks startup.
- The minimum TLS version is fixed at **TLSv1.2**.
- `auth` is omitted entirely when neither `SMTP_USER` nor `SMTP_PASS` is set. Supplying only one
  of them is an error.
- Plaintext SMTP (`SMTP_SECURE=false` with `requireTLS=false`) is rejected for credentialed
  connections and, in production, for every non-loopback host.
- Environment-style strings are parsed defensively. Booleans accept `true/1/yes/on` and
  `false/0/no/off` (case-insensitive); anything else throws. So `SMTP_SECURE="false"` really
  means `false`.
- Sending disables Nodemailer's file and URL access, so an HTML body can never be used to read
  local files or fetch remote resources.

### Resend options

Used only when the Resend provider is selected.

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `RESEND_API_KEY` | `string` | **required** | Bearer token. Redacted from every error message. |
| `RESEND_BASE_URL` | `string` | `https://api.resend.com` | Absolute URL without query or fragment; must use `https` in production (plain `http` allowed only on loopback hosts outside production); trailing slashes are stripped. |
| `requestTimeoutMs` | `number` | `5_000` ms | Per-attempt timeout, `1`–`120_000`. |
| `retry.maxAttempts` | `number` | `3` | Total attempts including the first, `1`–`10`. `1` disables retries. |
| `retry.initialDelayMs` | `number` | `500` ms | Base delay before the first retry, `1`–`60_000`. |
| `retry.maxDelayMs` | `number` | `5_000` ms | Upper bound for any single delay, `1`–`60_000`. |
| `fetchImpl` | `FetchLike` | global `fetch` | Injection point for tests or custom HTTP stacks. |
| `sleep` | `(ms: number) => Promise<void>` | timer-based | Injection point for tests. |

Endpoints used:

| Operation | Request |
| --- | --- |
| `send` | `POST /emails` with `{ from, to, subject, html }` and `Idempotency-Key` |
| `verify()` | `GET /domains` (read-only credential check) |

Retry policy:

- Retried: `408`, `429`, `500`, `502`, `503`, `504`, plus network errors and timeouts.
- Not retried: every other `4xx` (such as `400`, `401`, `403`, `404`, `422`) and non-JSON success
  bodies. A failure with a non-retryable status is reported immediately.
- Backoff is exponential with equal jitter:
  `min(initialDelayMs × 2^(attempt − 1), maxDelayMs)`, randomized between half and the full value.
- `Retry-After` is honored when present, either as seconds or an HTTP date, and capped by
  `maxDelayMs`.
- Every request that sends a body includes an `Idempotency-Key`. A caller-supplied
  `options.idempotencyKey` is sanitized to `[A-Za-z0-9._:-]` and truncated to 128 characters; if
  nothing remains, a UUID v4 is generated per logical request. The key is reused across retries.
  Requests without a body (`GET`) send neither a body, `Content-Type`, nor `Idempotency-Key`.
- Error response bodies are read with an 8 KB byte bound, and the provider's `message` / `error` /
  `name` detail (or raw body fallback) is truncated to 300 characters before inclusion in an
  `EmailApiError`. Bodies are never logged wholesale.
- Timeouts are enforced per attempt with an `AbortController`; a timed-out attempt is retried and
  finally reported as `... timed out after <n>ms`.

> **Deployment note**
> Resend only accepts a `from` address on a domain verified in your Resend account. A rejected
> sender usually surfaces as a `422` and is not retried.

## Lifecycle

```ts
const { EMAIL, provider, verify, close } = await emailService(options);
```

| Member | Type | Behavior |
| --- | --- | --- |
| `EMAIL` | `EmailAdapter` | Core's contract: required `sendEmailVerification` and `sendPasswordReset`, plus optional `sendOAuthAccountLinked`, `sendPasswordChanged`, `sendPasswordResetCompleted`, `sendAccountDeleted`, `sendNewLogin`, `sendAccountExists`, `sendAccountLocked`, and `sendSessionRevoked`. |
| `provider` | `'smtp' \| 'resend'` | The selected transport. |
| `verify()` | `() => Promise<void>` | SMTP: opens a connection and authenticates. Resend: `GET /domains`. Rejects on failure. |
| `close()` | `() => void` | SMTP: closes the pool. Resend: no-op (stateless HTTP). |

- `verifyOnStart: false` (default) means a temporary provider outage cannot prevent application
  startup. `verify()` can still be called later.
- `verifyOnStart: true` verifies during construction. If it fails, the transport is closed before
  the error is rethrown so a half-initialized connection pool is never leaked.
- `close()` is synchronous. Call it once during shutdown; it is safe for both providers.

## Error handling

Configuration errors are thrown while building the service — plain `Error` for service/SMTP
options, `EmailApiError` for HTTP-client options. All messages are prefixed with `@cred-kit/smtp:` and
name the offending option, for example:

```text
@cred-kit/smtp: "SMTP_HOST" is required for the SMTP provider
@cred-kit/smtp: "SMTP_USER" and "SMTP_PASS" must be configured together for the SMTP provider
@cred-kit/smtp: "provider" is required when both SMTP_HOST and RESEND_API_KEY are configured
@cred-kit/smtp: "provider" must be set explicitly to "smtp" or "resend" in production
@cred-kit/smtp: "EMAIL_FROM" must contain a valid single email address
@cred-kit/smtp: "EMAIL_FROM" must not contain control characters
@cred-kit/smtp: "BACKEND_URL" must not contain a query string or fragment
@cred-kit/smtp: "authPathPrefix" must start with "/", received "api/auth"
@cred-kit/smtp: "requireTLS" cannot be false when SMTP credentials are configured
@cred-kit/smtp: "requireTLS" cannot be false in production for non-loopback SMTP host "smtp.example.com"
@cred-kit/smtp: base URL must use https (http is allowed only for localhost test endpoints), received "http:"
@cred-kit/smtp: "BACKEND_URL" must use https in production, received "http:"
@cred-kit/smtp: email delivery temporarily paused after repeated provider failures
@cred-kit/smtp: email send queue is full
@cred-kit/smtp: invalid "timeZone" "Mars/Olympus"
@cred-kit/smtp: reset URL must be an absolute URL
@cred-kit/smtp: reset URL must use http or https
@cred-kit/smtp: reset URL must carry the token in a #token= fragment
```

Reset URL validation happens per `sendPasswordReset` call, so an invalid caller-built URL rejects
that promise without invoking the transport.

Delivery failures are wrapped once, so the original transport error stays inspectable:

```ts
try {
  await EMAIL.sendPasswordReset(email, resetUrl);
} catch (error) {
  // error.message: @cred-kit/smtp: failed to send "Password Reset Link"
  // error.cause:   transport error (Nodemailer error or EmailApiError)
}
```

The wrapper error message omits the recipient address and any raw token. Use the subject plus
`error.cause` for diagnostics.

`EmailApiError` is exported and carries structured context:

| Property | Description |
| --- | --- |
| `name` | Always `EmailApiError`. |
| `provider` | Provider label used in messages, for example `Resend`. |
| `status` | HTTP status, when the failure came from a response. |
| `cause` | Underlying error, when there is one. |

Messages include the failing method and path, the status and status text, and the provider's own
`message` / `error` / `name` field (truncated to 300 characters; response bodies read up to 8 KB).
Any occurrence of the API key is replaced with `[redacted]`.

## Security notes

- **No secret leakage.** API keys never appear in error messages; provider error bodies are read
  with an 8 KB bound and detail is truncated to 300 characters. The only optional logging is the
  startup line naming the selected provider through `logger.info`; failures omit recipient addresses.
- **No body-driven I/O.** SMTP sends use `disableFileAccess` and `disableUrlAccess`.
- **No token leakage.** Raw verification and reset tokens appear only in the email HTML, never in
  the package's own error text. Reset links are validated to keep the token in the fragment.
- **Transport TLS.** SMTP requires TLS unless implicit TLS is enabled, pins TLS 1.2 as the minimum
  version, and rejects plaintext (`requireTLS: false`) for credentialed or production non-loopback
  hosts. Resend base URLs must be HTTPS except loopback test endpoints.
- **Header safety.** `EMAIL_FROM` is validated as a single address with no control characters, and
  Resend `Idempotency-Key` values are sanitized to a safe character set and bounded length.
- **Input validation at the boundary.** `BACKEND_URL`, `RESEND_BASE_URL`, reset URLs, time zones,
  ports, integer bounds and booleans are all validated before any I/O happens.
- **Bounded egress.** HTTP attempts are timeout-bounded, response error bodies are byte-bounded,
  retries are capped in count and delay, concurrent/queued sends are bounded per process, and a
  circuit breaker fails fast during provider outages.

## Using it with `@cred-kit/core`

```ts
import { emailService } from '@cred-kit/smtp';

const { EMAIL, close } = await emailService({
  EMAIL_FROM: process.env.EMAIL_FROM!,
  BACKEND_URL: process.env.BACKEND_URL!,
  SMTP_HOST: process.env.SMTP_HOST,
  SMTP_USER: process.env.SMTP_USER,
  SMTP_PASS: process.env.SMTP_PASS,
});

// `EMAIL` is core's EmailAdapter; hand it to core wherever it accepts one.
```

Notes:

- `BACKEND_URL` must be the **public base URL of your API**, because verification links point at
  `authPathPrefix` (default `/api/auth`) on that origin. Password-reset links are built by core
  from `clientUrl` and `passwordResetPageUrl`; this adapter receives the finished URL and does not
  use `BACKEND_URL` for them.
- `authPathPrefix` is derived and validated by `@cred-kit/express` from `basePath` (explicit
  mismatches fail startup). When you build `emailService` directly, set it yourself if your router is
  mounted somewhere other than `/api`:

  ```ts
  // Router mounted at /v1, so verification links must use /v1/auth.
  email: { EMAIL_FROM: '...', BACKEND_URL: 'https://api.example.com', authPathPrefix: '/v1/auth' }
  ```

  Password-reset links are unaffected because they use the client reset page URL.
- Because `sendEmailVerification` and `sendPasswordReset` reject on transport failure, core handles
  failures deliberately: registration keeps the pending account, clears
  `verificationSentAt`/send-window counters, and throws `EMAIL_SEND_FAILED` so the user can retry;
  forgot-password persists the token then schedules delivery asynchronously, rolls back the token and
  counters best-effort if the send rejects, and still returns the generic response; resend
  verification handles delivery failure without surfacing it. Do not swallow rejections from direct
  calls.
- The notification methods (`sendOAuthAccountLinked`, `sendPasswordChanged`,
  `sendPasswordResetCompleted`, `sendAccountDeleted`, `sendNewLogin`, `sendAccountExists`,
  `sendAccountLocked`, `sendSessionRevoked`) are optional on core's `EmailAdapter`. This package
  implements all of them; core calls each when present and treats failures as best-effort so a
  delivery problem never undoes the completed operation.
- Core passes `EmailSendOptions.idempotencyKey` as `${requestId}:${operation}` for retry
  correlation where the adapter accepts options.
- The package does not read `process.env` or load dotenv. Read environment variables in your
  application and pass them in explicitly.

## Public API

```ts
import {
  emailService,
  resolveProvider,
  EmailApiError,
  type EmailProvider,
  type EmailService,
  type EmailServiceLogger,
  type emailServiceOptions,
  type smtpOptions,
  type smtpTimeouts,
  type resendOptions,
  type ResendSender,
  type EmailSender,
  type OutboundEmail,
  type EmailSendOptions,
  type NewLoginDetails,
  type FetchLike,
  type HttpClient,
  type RetryOptions,
  type EmailCircuitBreakerOptions,
  type EmailSendGuardOptions,
} from '@cred-kit/smtp';
```

| Export | Kind | Purpose |
| --- | --- | --- |
| `emailService(options)` | function | Builds `{ EMAIL, provider, verify, close }`. |
| `resolveProvider(options)` | function | Applies the transport-selection rules without building anything. |
| `EmailApiError` | class | Structured HTTP-provider failure. |
| `EmailProvider` | type | `'smtp' \| 'resend'`. |
| `EmailService` | type | Return type of `emailService`. |
| `EmailServiceLogger` | type | Optional startup logger (`info?`, `error?`). |
| `emailServiceOptions` | type | Accepted service options. |
| `smtpOptions`, `smtpTimeouts` | types | SMTP configuration. |
| `resendOptions`, `ResendSender` | types | Resend configuration and sender shape. |
| `EmailSender`, `OutboundEmail` | types | Transport-neutral message and send function. |
| `EmailSendOptions`, `NewLoginDetails` | types | Re-exported core options for idempotency keys and new-login details. |
| `EmailCircuitBreakerOptions`, `EmailSendGuardOptions` | types | Reliability guard and circuit-breaker configuration. |
| `FetchLike`, `HttpClient`, `RetryOptions` | types | HTTP client contracts used by the Resend adapter. |

The transport factories (`getTransporter`, `smtpSend`, `createResendSender`, `createHttpClient`,
`createEmailAdapter`) are internal implementation details and are not exported from the package
entry point.

## Scope and non-goals

This package is deliberately narrow. It does **not**:

- render or customize email templates (copy lives in `@cred-kit/core`);
- send plain-text alternatives, attachments, `cc`, `bcc`, or `replyTo`;
- queue, schedule, or persist outbound messages;
- handle inbound email, bounces, or webhooks;
- manage Resend domains or sender verification;
- read environment variables or configuration files.

It only turns the ten core email intents (verification, password reset, and the eight optional
security notifications) into messages and hands them to a transport.

## Project layout

```text
src/
  index.ts                  Public entry: provider resolution, service assembly, exports
  helpers/
    email.helper.ts         EmailAdapter implementation, link building, option validation
  lib/
    transporter.ts          Nodemailer transport factory, defaults, smtpSend
    resend.ts               Resend sender (POST /emails, GET /domains)
    http.ts                 JSON HTTP client, retries, idempotency, EmailApiError
    reliability.ts          Process-local concurrency/queue guard and circuit breaker
  __tests__/
    http-fakes.ts           Fetch harness and response helpers used by tests
  *.test.ts                 Vitest suites colocated with the modules they cover
```

Import boundaries are enforced by ESLint: Express, Mongoose, Passport, JWT, bcrypt, rate-limit,
helmet, CORS and cookie-parser imports are rejected because they belong in the application or in
`@cred-kit/core`, not in the email adapter.

## Development

Run commands from `packages/smtp`, or target the package from the repository root:

```bash
pnpm --filter @cred-kit/smtp build
```

| Script | Command | Description |
| --- | --- | --- |
| `build` | `tsdown` | Builds `dist/index.mjs` and `dist/index.d.mts` (ESM + declarations, target `node22.0.0`). |
| `dev` | `tsdown --watch` | Rebuilds on change. |
| `typecheck` | `tsc --noEmit` | Type-checks the sources. |
| `lint` | `eslint .` | Lints with `typescript-eslint` and the import-boundary rules. |
| `lint:fix` | `eslint . --fix` | Applies autofixable lint changes. |
| `test` | `vitest run` | Runs the suite once. |
| `test:watch` | `vitest` | Runs in watch mode. |

The suite currently contains **118 tests across 6 files** (`index`, `email.helper`, `transporter`,
`resend`, `http`, `reliability`). None of them require network access or a real provider: SMTP is
exercised through transport construction and a mocked `sendMail`, and Resend through an injected
`fetch`. Coverage includes provider-resolution rules, `EMAIL_FROM`/URL validation, all ten email
intents, TLS guards, idempotency-key sanitization, bounded provider error bodies, retry behavior,
and concurrency/queue/circuit-breaker protection.

The package builds to a single ESM entry point with `sideEffects: false`, so bundlers can
tree-shake it. It targets Node.js 22 and newer (`engines.node: ">=22"`).

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| `"provider" must be set explicitly ... in production` | Production build omitted `provider`. Set `'smtp'` or `'resend'`. |
| `"provider" is required when both SMTP_HOST and RESEND_API_KEY are configured` | Both transports look configured and no explicit provider was supplied; pin `provider`. |
| `"SMTP_HOST" is required for the SMTP provider` | SMTP was selected (explicitly or by development auto-detect with no `RESEND_API_KEY`), but no host was supplied. |
| `"SMTP_USER" and "SMTP_PASS" must be configured together` | Only one half of the credential pair was set. |
| `"SMTP_PORT" must be an integer between 1 and 65535` | A non-numeric or out-of-range port string was passed through from the environment. |
| `"requireTLS" cannot be false ...` | Plaintext SMTP was requested with credentials or in production on a non-loopback host. Use TLS. |
| `"EMAIL_FROM" must contain a valid single email address` / `exactly one address` | `EMAIL_FROM` is multi-address, malformed, or has an invalid display name. |
| `"EMAIL_FROM" must not contain control characters` | CR/LF or another control character was found in the sender. |
| `"BACKEND_URL" must be an absolute URL` | A bare host such as `api.example.com` was supplied; include the scheme. |
| `"BACKEND_URL" must use https ...` / `reset URL must use https ...` | Plain HTTP was used in production (or on a non-loopback host outside production). |
| `base URL must use https ...` | `RESEND_BASE_URL` uses plain HTTP on a non-loopback host, or uses HTTP in production. |
| `email delivery temporarily paused ...` / `email send queue is full` | The send guard's circuit breaker is open after repeated provider failures, or the bounded send queue is saturated. |
| `reset URL must carry the token in a #token= fragment` | A reset URL was built without a `#token=...` fragment, or put the token in the path/query instead. |
| `"RESEND_API_KEY" is required for the Resend provider` | Resend was pinned or auto-selected, but the key is blank. |
| `GET /domains failed with 401` | The Resend key is invalid or revoked. |
| `POST /emails failed with 422` | Resend rejected the payload, commonly an unverified `from` domain. Not retried. |
| `"SMTP connection verification failed"` | `verify()` failed; inspect `error.cause` for the Nodemailer error. |

## License

MIT © 2026 Nehan Ahmed — cred-kit. See the repository [LICENSE](https://github.com/NehanAhmed/cred-kit/blob/main/LICENSE).
