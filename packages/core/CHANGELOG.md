# @cred-kit/core

## 0.3.1

### Patch Changes

- [#63](https://github.com/NehanAhmed/cred-kit/pull/63) [`1669692`](https://github.com/NehanAhmed/cred-kit/commit/16696928c19824718b8dfc05aaacdb246ba90a63) Thanks [@NehanAhmed](https://github.com/NehanAhmed)! - Require patched `cross-spawn`, `follow-redirects`, and `js-yaml` versions through the workspace overrides to clear high-severity advisories.

## 0.3.0

### Minor Changes

- [#54](https://github.com/NehanAhmed/cred-kit/pull/54) [`ccf2beb`](https://github.com/NehanAhmed/cred-kit/commit/ccf2bebf734712256c7c35138292ca000367cd4e) Thanks [@NehanAhmed](https://github.com/NehanAhmed)! - Harden authentication flows and session revocation.

  - OAuth accounts are matched by provider id, never auto-linked by email. Existing-account collisions
    return `OAUTH_ACCOUNT_EXISTS`; explicit linking adds the provider id without changing `provider` or
    disabling password login. New OAuth accounts require a provider-verified email.
  - Password-reset links point at the client with the token in a `#token=` fragment, and
    `resetPassword` takes the token in the request body.
  - Logout accepts the refresh cookie alone and revokes the token's whole `{ family, user }` set.
  - Access tokens carry `tokenVersion`; password reset, password change, and explicit OAuth linking
    increment it and revoke refresh tokens.
  - Storage adapters must declare `capabilities`; core validates adapter contracts at runtime.
  - Add resend-verification cooldown and unverified-account expiry/reclaim, plus recovery when the
    initial verification email fails.

- [#56](https://github.com/NehanAhmed/cred-kit/pull/56) [`b5d803c`](https://github.com/NehanAhmed/cred-kit/commit/b5d803ce54aa2cf86bfe997f27e21b9c0054afe4) Thanks [@NehanAhmed](https://github.com/NehanAhmed)! - Harden high-severity authentication, storage, transport, and deployment findings.

  - Core: make registration non-enumerating and email-optional (`requireEmailVerification`,
    `localAuthEnabled`), deliver verification mail off the request path, add `iss`/`aud`/`jti` JWT
    claims (`jwtIssuer`, `jwtAudience`), add a `refreshRotationGraceMs` idempotency window and
    session-revoked notifications, add `sendAccountExists`/`sendAccountLocked`, require
    re-authentication for account deletion (`INVALID_CURRENT_PASSWORD`/`CONFIRMATION_REQUIRED`) with
    audit-log cleanup and tombstone, validate config overrides strictly, and ship
    `createInMemoryDatabase`/`createNoopEmailAdapter` test adapters.
  - Storage contract: adapters now validate filters, fail closed on empty filters unless
    `allowEmptyFilter: true` is passed, restrict allowed operators, omit sensitive fields unless
    `includeSensitive: true` is requested, and use explicit write allowlists. `AdapterReadOptions` is
    added to adapter read methods; `deleteAccountSchema` is exported.
  - Express: require HTTPS URLs, secure/`__Host-` cookies, a shared `rateLimitStoreFactory`, and no
    parent-domain cookies in production (with explicit `dangerouslyAllow*` escape hatches); validate
    and apply `trustProxy`; add a strict duplicate-cookie-rejecting parser; replace CSRF with signed,
    session-bound tokens and an `httpOnly` binding cookie rotated on session changes; apply global
    no-store/security headers; add default health readiness checks with timeout/cache; mount email
    routes only when email is enabled; gate account deletion with `deleteAccountSchema` and the
    `profileUpdate` limiter; load bundled Mongo/SMTP adapters dynamically and make `email` optional;
    remove the `cookie-parser` dependency; export CSRF, rate-limit, and health helpers.
  - Mongo storage: reject unsafe filter keys/operators, fail closed on empty filters, make sensitive
    user/token fields `select: false` and omitted unless `includeSensitive: true`, use explicit write
    allowlists, and add `MongooseStorage.ping()` for health checks.
  - SMTP: enforce HTTPS production URLs, add a process-local concurrency/queue guard with a circuit
    breaker and shorter default timeouts, and implement the new notification intents.
  - Adapter conformance: add checks for filter validation, fail-closed empty filters,
    `allowEmptyFilter`, sensitive-field omission, and `includeSensitive` reads.

- [#56](https://github.com/NehanAhmed/cred-kit/pull/56) [`a647f97`](https://github.com/NehanAhmed/cred-kit/commit/a647f9772ca3c9d21246695d7387b2c1c61d6b0c) Thanks [@NehanAhmed](https://github.com/NehanAhmed)! - Harden medium- and low-severity security, correctness, and observability findings.

  - Core: enforce the NFKC-normalized password and username policies with reserved-name checks,
    constant-work login paths, idempotent verification replays, send cooldowns/caps for verification
    and password reset, best-effort audit writes with bounded queue/sanitized metadata, public-user
    response projections, unknown-account-safe identifier hashing, and a local common-password
    screen. Add `redactLogMessage`, `sanitizeErrorForLog`, `sendBestEffort`, and the optional
    notification email methods (`sendPasswordChanged`, `sendPasswordResetCompleted`,
    `sendAccountDeleted`, `sendNewLogin`) with request-scoped idempotency keys.
  - Express: require validated adapter capabilities and configuration (cookie key rotation and
    versioning, same-origin/cross-site cookie rules, matched `basePath`/`authPathPrefix` and reset
    TTLs, request-size limits); add request IDs to headers, JSON envelopes, audits, and logs; add
    origin protection, security audit events for CSRF/origin/rate-limit/token/OAuth failures;
    encrypt refresh cookies with AES-256-GCM and HKDF-derived rotatable keys; add OAuth PKCE S256
    with timing-safe state checks; scope the access cookie to `basePath` by default; implement the
    relaxed cross-site cookie option; use configured cookie policy on OAuth callbacks; support
    broader refresh-token OAuth providers; and derive verification links from `basePath`.
  - Mongo storage: add configurable `mongooseOptions` and `auditRetentionMs`, fail-fast production
    connection defaults and TLS enforcement with insecure TLS rejection, model collision protection
    via schema markers, user write allowlists with validation and empty-password update guards,
    case-insensitive username collation, audit `requestId` storage, and `auditLogs.deleteMany`.
  - SMTP: require an explicit provider in production and when both transports are configured, log
    provider selection, enforce HTTPS/loopback rules for Resend base URLs, validate `EMAIL_FROM` as a
    single address without control characters, reject plaintext SMTP for credentialed or production
    non-loopback hosts, implement all seven email intents, bound provider error reads to 8 KB and
    details to 300 chars, sanitize Resend idempotency keys, and omit recipients from error messages.

## 0.2.0

### Minor Changes

- [#45](https://github.com/NehanAhmed/cred-kit/pull/45) [`0b86a10`](https://github.com/NehanAhmed/cred-kit/commit/0b86a10ac7374b13035fd54348d64dfccc031d51) Thanks [@NehanAhmed](https://github.com/NehanAhmed)! - d

## 0.1.2

### Patch Changes

- [#37](https://github.com/NehanAhmed/cred-kit/pull/37) [`291d530`](https://github.com/NehanAhmed/cred-kit/commit/291d530243a3d304afd24c1106812233c146d006) Thanks [@NehanAhmed](https://github.com/NehanAhmed)! - Fixed known limitations and documented the others

## 0.1.1

### Patch Changes

- [`b3b19d2`](https://github.com/NehanAhmed/cred-kit/commit/b3b19d20c97edc08c409c8682a717f037160e14d) Thanks [@NehanAhmed](https://github.com/NehanAhmed)! - Testing the OIDC npm trusted publishing.
