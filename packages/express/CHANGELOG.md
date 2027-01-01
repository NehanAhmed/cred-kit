# @cred-kit/express

## 0.4.2

### Patch Changes

- [#63](https://github.com/NehanAhmed/cred-kit/pull/63) [`1669692`](https://github.com/NehanAhmed/cred-kit/commit/16696928c19824718b8dfc05aaacdb246ba90a63) Thanks [@NehanAhmed](https://github.com/NehanAhmed)! - Require patched `cross-spawn`, `follow-redirects`, and `js-yaml` versions through the workspace overrides to clear high-severity advisories.
- Updated dependencies [[`1669692`](https://github.com/NehanAhmed/cred-kit/commit/16696928c19824718b8dfc05aaacdb246ba90a63)]:
  - @cred-kit/core@0.3.1

## 0.4.1

### Patch Changes

- [#57](https://github.com/NehanAhmed/cred-kit/pull/57) [`9f3a88d`](https://github.com/NehanAhmed/cred-kit/commit/9f3a88dcfd8b84a70476186e09e7218e961af6df) Thanks [@NehanAhmed](https://github.com/NehanAhmed)! - Require `mongoose` `^9.14.1` so the MongoDB Node.js driver resolves to a patched release.

## 0.4.0

### Minor Changes

- [#54](https://github.com/NehanAhmed/cred-kit/pull/54) [`ccf2beb`](https://github.com/NehanAhmed/cred-kit/commit/ccf2bebf734712256c7c35138292ca000367cd4e) Thanks [@NehanAhmed](https://github.com/NehanAhmed)! - Align the Express adapter with the hardened core contracts.

  - Add `POST /auth/resend-verification` and `core.passwordResetPageUrl` configuration; reset tokens
    are submitted in the JSON body to `POST /auth/reset-password`.
  - Logout no longer requires an access token, and OAuth callback redirects distinguish
    `oauth_account_exists` from `oauth_failed`. Explicit link routes preserve the local provider.
  - Access-token guards verify the user still exists, is verified, and matches `tokenVersion`.
    `createAuthGuard` now requires `userDatabase` or `verifySession`.
  - Validate adapter capabilities/contracts at startup and expose `CredHealthConfig` and
    `CredSessionVerifier` types.
  - Add the resend-verification rate limit and use canonical anti-enumeration responses.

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

### Patch Changes

- Updated dependencies [[`ccf2beb`](https://github.com/NehanAhmed/cred-kit/commit/ccf2bebf734712256c7c35138292ca000367cd4e), [`b5d803c`](https://github.com/NehanAhmed/cred-kit/commit/b5d803ce54aa2cf86bfe997f27e21b9c0054afe4), [`a647f97`](https://github.com/NehanAhmed/cred-kit/commit/a647f9772ca3c9d21246695d7387b2c1c61d6b0c)]:
  - @cred-kit/core@0.3.0

## 0.3.0

### Minor Changes

- [#45](https://github.com/NehanAhmed/cred-kit/pull/45) [`0b86a10`](https://github.com/NehanAhmed/cred-kit/commit/0b86a10ac7374b13035fd54348d64dfccc031d51) Thanks [@NehanAhmed](https://github.com/NehanAhmed)! - d

### Patch Changes

- Updated dependencies [[`0b86a10`](https://github.com/NehanAhmed/cred-kit/commit/0b86a10ac7374b13035fd54348d64dfccc031d51)]:
  - @cred-kit/core@0.2.0
  - @cred-kit/mongo-storage@0.2.0
  - @cred-kit/smtp@0.3.0

## 0.2.1

### Patch Changes

- [#35](https://github.com/NehanAhmed/cred-kit/pull/35) [`ead34f9`](https://github.com/NehanAhmed/cred-kit/commit/ead34f9411bf05a3e930c759e6274c93d4b9e963) Thanks [@NehanAhmed](https://github.com/NehanAhmed)! - Depend on `@cred-kit/core` instead of declaring it a peer dependency.

  All three adapters import core at runtime (token helpers, audit actions, email
  templates), so a strict package manager with `autoInstallPeers=false` previously
  failed with `ERR_MODULE_NOT_FOUND` unless the host installed `@cred-kit/core`
  explicitly. Core is now a regular dependency of each adapter, so installing
  `@cred-kit/express` or `@cred-kit/mongo-storage` pulls the matching core version
  automatically. `express`, `mongoose`, `nodemailer`, `cookie-parser`, and
  `express-rate-limit` stay peer dependencies because the host must own those
  singletons.

- [#37](https://github.com/NehanAhmed/cred-kit/pull/37) [`291d530`](https://github.com/NehanAhmed/cred-kit/commit/291d530243a3d304afd24c1106812233c146d006) Thanks [@NehanAhmed](https://github.com/NehanAhmed)! - Fixed known limitations and documented the others
- Updated dependencies [[`ead34f9`](https://github.com/NehanAhmed/cred-kit/commit/ead34f9411bf05a3e930c759e6274c93d4b9e963), [`291d530`](https://github.com/NehanAhmed/cred-kit/commit/291d530243a3d304afd24c1106812233c146d006)]:
  - @cred-kit/mongo-storage@0.1.2
  - @cred-kit/smtp@0.2.1
  - @cred-kit/core@0.1.2

## 0.2.0

### Minor Changes

- [#25](https://github.com/NehanAhmed/cred-kit/pull/25) [`63725a9`](https://github.com/NehanAhmed/cred-kit/commit/63725a9c1a7d7b586f59ab999573dce5a107056a) Thanks [@NehanAhmed](https://github.com/NehanAhmed)! - Add health route, exported auth guard, req.user augmentation, rate-limit store factory, OAuth state cookie fix

### Patch Changes

- Updated dependencies [[`58f4024`](https://github.com/NehanAhmed/cred-kit/commit/58f4024b60d148616ed311aad3a083f72304f2c6)]:
  - @cred-kit/smtp@0.2.0

## 0.1.1

### Patch Changes

- Updated dependencies [[`b3b19d2`](https://github.com/NehanAhmed/cred-kit/commit/b3b19d20c97edc08c409c8682a717f037160e14d)]:
  - @cred-kit/core@0.1.1
  - @cred-kit/mongo-storage@0.1.1
  - @cred-kit/smtp@0.1.1
