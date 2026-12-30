---
'@cred-kit/core': minor
'@cred-kit/express': minor
'@cred-kit/mongo-storage': minor
'@cred-kit/smtp': minor
'@cred-kit/adapter-conformance': minor
---

Harden high-severity authentication, storage, transport, and deployment findings.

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
