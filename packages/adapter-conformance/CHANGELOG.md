# @cred-kit/adapter-conformance

## 0.1.1

### Patch Changes

- [#63](https://github.com/NehanAhmed/cred-kit/pull/63) [`1669692`](https://github.com/NehanAhmed/cred-kit/commit/16696928c19824718b8dfc05aaacdb246ba90a63) Thanks [@NehanAhmed](https://github.com/NehanAhmed)! - Require patched `cross-spawn`, `follow-redirects`, and `js-yaml` versions through the workspace overrides to clear high-severity advisories.
- Updated dependencies [[`1669692`](https://github.com/NehanAhmed/cred-kit/commit/16696928c19824718b8dfc05aaacdb246ba90a63)]:
  - @cred-kit/core@0.3.1

## 0.1.0

### Minor Changes

- [#54](https://github.com/NehanAhmed/cred-kit/pull/54) [`ccf2beb`](https://github.com/NehanAhmed/cred-kit/commit/ccf2bebf734712256c7c35138292ca000367cd4e) Thanks [@NehanAhmed](https://github.com/NehanAhmed)! - Initial release of the reusable storage-adapter conformance suite.

  - Export `assertAdapterConformance`, `assertUserAdapterConformance`,
    `assertRefreshTokenAdapterConformance`, individual check factories, `AdapterConformanceError`,
    and the conformance option/target types.
  - Check declared capabilities, CRUD behavior, query operators, atomic compare-and-set and login
    counters, duplicate-key translation, and safe refresh-token deletion.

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

### Patch Changes

- Updated dependencies [[`ccf2beb`](https://github.com/NehanAhmed/cred-kit/commit/ccf2bebf734712256c7c35138292ca000367cd4e), [`b5d803c`](https://github.com/NehanAhmed/cred-kit/commit/b5d803ce54aa2cf86bfe997f27e21b9c0054afe4), [`a647f97`](https://github.com/NehanAhmed/cred-kit/commit/a647f9772ca3c9d21246695d7387b2c1c61d6b0c)]:
  - @cred-kit/core@0.3.0
