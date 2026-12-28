---
'@cred-kit/core': minor
'@cred-kit/express': minor
'@cred-kit/mongo-storage': minor
'@cred-kit/smtp': minor
---

Harden medium- and low-severity security, correctness, and observability findings.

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
