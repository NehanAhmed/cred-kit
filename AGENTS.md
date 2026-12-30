# AGENTS.md — cred-kit

Adapter-based authentication library for Node.js: a framework-agnostic core plus Express 5,
MongoDB/Mongoose, SMTP/Resend, and a storage-adapter conformance suite. pnpm + Turborepo monorepo,
ESM-only, Node >= 22, pnpm 10.33.2. Published packages are pre-1.0; `apps/*` are private.

Verified against the working tree on 2026-12-28.

## Commands

Run from the repository root:

```bash
pnpm install --frozen-lockfile
pnpm build        # turbo: tsdown packages + demo, next build for cred-testing
pnpm lint
pnpm typecheck    # tsc --noEmit per package
pnpm test         # vitest in core, adapter-conformance, mongo-storage, smtp, express
pnpm turbo run build lint typecheck test   # full gate CI uses
pnpm changeset    # add one when a published package's behavior/API/deps change
```

Single package, file, or test name:

```bash
pnpm --filter @cred-kit/express test
pnpm --filter @cred-kit/core exec vitest run src/services/auth.service.test.ts
pnpm --filter @cred-kit/express exec vitest run src/__tests__/guard.test.ts -t "<test-name>"
```

`pnpm dev` starts the Next.js tester on :5173 and `tsx watch` for the demo. `pnpm start` needs
`pnpm build` first. The demo needs `apps/demo/.env.local` (copy `.env.example`); keep secrets there,
never in tracked files.

`turbo.json` makes `test`, `lint`, and `typecheck` depend on `^build`. A bare
`pnpm --filter <pkg> ...` skips that; tests or typechecks that import workspace packages then
resolve their `dist/`. After changing `@cred-kit/core`, run `pnpm --filter @cred-kit/core build`
before testing or typechecking a package that imports it, or you may validate stale code. `dist/`
is gitignored.

## Layout and boundaries

| Path | Role |
|---|---|
| `packages/core` | Auth services, adapter interfaces/contracts, config defaults, errors, Zod schemas, email templates |
| `packages/express` | Express 5 router, controllers, middleware, config resolution, bundled-adapter construction |
| `packages/mongo-storage` | Mongoose models/adapters; owns indexes and TTLs |
| `packages/smtp` | Nodemailer SMTP and Resend email adapter |
| `packages/adapter-conformance` | Reusable storage-adapter conformance checks (test-time package) |
| `apps/cred-testing` | Private Next.js 16 manual API tester; has its own strict `AGENTS.md` |
| `apps/demo` | Scratch Express host; not production, and has no lint/typecheck/test scripts |

`packages/shared` and `packages/config` no longer exist; ignore references to them in older docs.

Layering is enforced by per-package `eslint.config.js`:

- `core` imports no HTTP, DB, mail, or limiter library and never reads `process.env`.
- `express` is the composition layer; it must not import `mongoose`, `nodemailer`, `jsonwebtoken`,
  `bcryptjs`, Passport, CORS, or Helmet directly.
- `mongo-storage` owns Mongoose only; `smtp` owns Nodemailer/Resend only.
- `adapter-conformance` imports core types/errors only; it is runner-agnostic and must not import
  Vitest, MongoDB, or Express.

`@cred-kit/express` depends on `@cred-kit/core`, `@cred-kit/mongo-storage`, and `@cred-kit/smtp` at
runtime. `express`, `mongoose`, `nodemailer`, `cookie-parser`, and `express-rate-limit` are
host-owned peer dependencies; do not bundle them. `@cred-kit/mongo-storage` uses
`@cred-kit/adapter-conformance` as a dev dependency only.

Public types and Zod schemas belong in `packages/core/src` and are re-exported from its
`src/index.ts`; import them via `@cred-kit/core`. Do not duplicate validators in `express`.
`req.user` is augmented once in `packages/express/src/types.ts`; do not redeclare it.

Relative imports in package source must end in `.js` even from `.ts` (ESM + NodeNext). Do not add a
CommonJS build. Follow nearby naming rather than inventing a new pattern: `auth.controller.ts`,
`user.model.ts`, `rate-limit.middleware.ts`, `auditLog.adapter.ts`, `refresh-token.model.ts`.
Keep the route → controller → service/model/helper split.

Toolchain quirk: the root uses TypeScript 6.0.3, while `packages/core` aliases its compiler packages
(`typescript: npm:@typescript/typescript6`, `@typescript/native: npm:typescript@7`). Do not
"normalize" those aliases unless the task is a compiler upgrade.

## Runtime wiring

- `credExpress()` validates config at startup and throws descriptive errors for bad `database`
  (including `mongooseOptions` / `auditRetentionMs` types), `email`, `jwtSecret` (< 32 chars),
  `clientUrl`, `backendUrl`, `basePath`, cookie settings (`sameSite`/`secure`, max ages, key
  version/rotation), body limit, `passwordResetPageUrl`, or mismatched email prefix/reset TTL. It
  builds the bundled Mongo/SMTP adapters unless prebuilt core adapters are supplied; `close()`
  releases only resources it created. Storage adapters must declare and satisfy
  `REQUIRED_ADAPTER_CAPABILITIES` (`contractVersion: 1`, `atomicCompareAndSet: true`,
  `uniqueConstraints: true`, `queryOperators: true`); core/Express assert the storage contract at
  startup. Email adapters only need the two required send methods (others are optional). The host
  logger is forwarded to core, security auditing, and the SMTP service.
- `basePath` must equal the path passed to `app.use(...)`: it scopes the refresh/OAuth cookies,
  defaults the access cookie path, and builds OAuth callback URLs. `authPathPrefix` is derived as
  `${basePath}/auth` and a mismatched `email.authPathPrefix` fails startup. Password-reset links are
  direct client URLs built by core from `clientUrl` + `core.passwordResetPageUrl` (default
  `${clientUrl}/reset-password`) with the token in `#token=...`; configure that path consistently
  with the frontend. `allowedOrigins` is the exact origin set of `clientUrl` and `backendUrl`;
  cross-site pairs require `cookies.sameSite: 'none'` with `cookies.secure: true`.
- Router order: request-id middleware → JSON/cookie parsing → optional `/health` → origin
  protection → CSRF → `/auth` → `/profile` → error handler. Request IDs accept a safe trimmed
  `X-Request-Id` (`/^[A-Za-z0-9._:-]{1,128}$/`) or generate a UUID, set `req.credRequestId` /
  `res.locals.credRequestId`, echo `X-Request-Id`, and appear as `requestId` in JSON envelopes
  (not in Zod `400 { errors }` or plain-text 429 bodies). `GET /auth/csrf-token` exists. Audit logs
  are `/profile/me/audit-logs` — there is no `/audit` prefix. `GET /auth/verify-email/:token`
  redirects to the client with `Cache-Control: no-store` and `Referrer-Policy: no-referrer`;
  `POST /auth/reset-password` sets `Cache-Control: no-store` and accepts `{ token, password }` (the
  client reads the token from the URL fragment and sends it in the JSON body).
- Origin protection rejects malformed/mismatched `Origin`/`Referer` on unsafe methods with
  `403 Invalid origin` and audits `authorization_failure`. Missing headers are allowed for
  `strict`/`lax` cookies; `sameSite: 'none'` requires a verifiable header. CSRF failures, rate-limit
  blocks, missing/invalid access tokens, auth failures, and OAuth state/verifier failures record
  best-effort security audit actions (`recordSecurityAudit`) without changing response shapes.
- Only `NODE_ENV` is read by the packages (it defaults `cookies.secure`); every other value comes
  from the host. Use `sendSuccess` / `sendError`; Zod failures return `400 { errors }`; rate-limit
  responses are plain text, not the JSON envelope.
- Rate-limit defaults live in `defaultCredRateLimits` in `packages/express/src/config.ts`; health
  has separate 60-second/30-request defaults. Broad `auth`/`profile` limiters stack with
  route-specific ones. `createRateLimiters` creates 12 route limiters and `createHealthLimiter`
  creates the health limiter (13 store-factory calls when health is enabled); `rateLimitStoreFactory`
  receives a unique key prefix (`auth`, `login`, `register`, `forgot-password`, `refresh`,
  `verify-email`, `resend-verification`, `reset-password`, `logout`, `oauth`, `profile`,
  `profile-update`, `health`). Do not share one store instance between limiters. Rate-limit keys and
  counts are unchanged by security auditing.

## Invariants to preserve

- Access token: `token` cookie (path defaults to `cookies.accessTokenPath`, which defaults to
  `basePath`, or `/` at root), HS256 JWT, 15 minutes, payload `tokenType: 'access'` and
  `tokenVersion`; the guard rejects refresh tokens and missing/invalid cookies with 401, and also
  checks that the user still exists, is verified, and has a matching `tokenVersion`.
  `createAuthGuard` requires either a `userDatabase` adapter or a custom `verifySession`; if both
  are supplied, `verifySession` wins.
- Refresh token: `refreshToken` cookie, 7 days, AES-256-GCM encrypted as
  `v${cookieKeyVersion}.${iv}.${tag}.${ct}` (base64url) with HKDF-SHA256 key derivation from
  `cookies.cookieEncryptionKey` (>= 32 chars) or `jwtSecret` with a cookie-specific context; legacy
  3-part SHA-256-derived cookies still decrypt. Previous keys live in
  `cookiePreviousEncryptionKeys` keyed by positive integer version and may not reuse the current
  version. Storage is an opaque `lookupId.secret` value with a **bcrypt hash of the secret** (not
  SHA-256), plus `lookupId`, `family`, `consumed`, `tokenVersion`, and a TTL. Rotation claims the
  predecessor with atomic compare-and-set then creates the successor (not a cross-collection
  transaction); replaying a consumed token revokes the whole family. Logout requires only the
  refresh cookie (no access token), verifies the secret, deletes the whole `{ family, user }` set,
  is idempotent, and remains CSRF-protected. Password reset/change and account deletion delete all
  user tokens; password reset/change and explicit OAuth linking increment `tokenVersion`,
  invalidating existing access tokens too. Account deletion then best-effort deletes audit logs via
  `deleteMany({ user })`, writes an anonymized tombstone (`user: null`, `{ anonymized: true }`), and
  sends an optional notification.
- Verification and reset tokens are also opaque lookup + bcrypt; verification lasts 24 hours, reset
  1 hour and is single-use. Same-token verification replay is idempotent for the original token
  while unknown/expired/different tokens still fail. Reset links point at the client with the token
  in `#token=...`; the API receives it in a JSON body. Unverified accounts carry
  `verificationSentAt`, `verificationSendCount`, `verificationSendWindowAt`, and
  `unverifiedExpiresAt` (TTL partial index for `isVerified: false`); they enforce a resend cooldown
  (1 minute) and hourly cap (5) and can be atomically reclaimed by a fresh registration once
  expired. Reset requests enforce `resetPasswordSentAt` / send-count / window fields with a 1-minute
  cooldown and 5/hour cap, persist the token, send asynchronously, and roll back best-effort on
  rejection; forgot-password never throws `EMAIL_SEND_FAILED` and returns the same generic message.
- Password policy is NFKC-normalized: 8–72 characters and UTF-8 bytes, uppercase letter + digit,
  and a local common-password screen (including `password` + 0–6 digits and canonical forms).
  Usernames are NFKC-normalized, trimmed, lowercased, `[a-z0-9_.-]{3,30}`, and reject
  `RESERVED_USERNAMES`; `profile.updateProfile` and OAuth account creation apply the same rules.
  `User` is the storage/service record; every public auth/profile/OAuth service returns
  `PublicUser` (also aliased as deprecated `UserWithoutPassword`) and never exposes password or
  token fields. Passwords are bcrypt-hashed (10 rounds); profile responses use the `toPublicUser`
  allowlist, so new user fields are not exposed automatically.
- Auth cookies (access, refresh, OAuth state, PKCE verifier) are `httpOnly`; the CSRF cookie is
  intentionally not. `secure` follows config (defaults to `NODE_ENV === 'production'`). Standard
  auth cookies and CSRF use configured `sameSite` (default `strict`), including OAuth callback
  login cookies (no hard-coded override); `oauth_state` and `oauth_code_verifier` use `lax`.
  Cross-site `clientUrl`/`backendUrl` requires `sameSite: 'none'` + `secure: true`. Do not loosen
  these casually.
- CSRF is double-submit: the non-httpOnly `csrfToken` cookie is echoed in `X-CSRF-Token`. Exemptions
  are exactly `POST /auth`, `/auth/login`, `/auth/forgot-password`, `/auth/resend-verification`, and
  `/auth/reset-password`; logout, refresh, and profile changes are protected.
- Local login checks a supplied `email` + `username` pair resolve to the same account, requires
  `isVerified`, uses a dummy bcrypt path for unknown/locked/expired-unverified/oversized/mismatched
  cases, returns generic `Invalid Credentials`, and locks after 5 failures for 15 minutes. Forgot-
  password and resend-verification must return the same response whether the account exists
  (forgot: `'If an account exists, a password reset link has been sent'`; resend:
  `'If an account exists and is unverified, a verification email has been sent'`). Login audits an
  identifier hash and sends best-effort `sendNewLogin` on first login or new IP.
- OAuth uses a random 10-minute `oauth_state` plus PKCE S256 (`oauth_code_verifier` cookie; verifier
  included in Google/GitHub auth URLs and token exchange). State is checked first with a
  timing-safe comparison, then state/verifier cookies are cleared; a missing verifier redirects
  `oauth_state_mismatch` (link flow uses `oauth_link_failed`). Existing accounts are never
  auto-linked by email: collisions return `OAUTH_ACCOUNT_EXISTS` (callback redirects
  `?error=oauth_account_exists`). Explicit authenticated linking uses signed HMAC link state bound
  to userId/provider/expiry/nonce, adds the provider identity without flipping `provider` or
  disabling password login, increments `tokenVersion`, revokes refresh tokens, clears auth cookies
  after linking, and sends a best-effort `sendOAuthAccountLinked` notification. `oauthCallback`
  treats the user object as a hint, reloads/validates the stored provider-linked identity, and
  returns `PublicUser`; new OAuth accounts require a provider-verified email (`EMAIL_NOT_VERIFIED`
  otherwise). Link failures redirect `oauth_link_failed` except state mismatch.
- Audit logging is fire-and-forget and must never fail the audited request. Actions come from
  `AUDIT_ACTIONS` in core (16 actions, including `csrf_failure`, `rate_limit_blocked`,
  `oauth_state_mismatch`, `invalid_token`, `authorization_failure`). Each adapter has a sequential
  bounded queue (`MAX_AUDIT_QUEUE_SIZE = 1000` pending events) that drops excess events and exposes
  `getAuditQueueStats`; failures log sanitized errors with request id. Audit metadata redacts
  sensitive keys, truncates strings to 256 chars, bounds depth/keys/array items, caps IP/UA/request
  id, and `hashAuditIdentifier` yields deterministic 32-char SHA-256 identifier prefixes. Logs
  expire after 90 days by default via configurable `auditRetentionMs` in MongoDB; the Mongo
  adapter also implements `deleteMany(filter)`.
- Email notifications are optional methods on `EmailAdapter` (`sendOAuthAccountLinked`,
  `sendPasswordChanged`, `sendPasswordResetCompleted`, `sendAccountDeleted`, `sendNewLogin`), with
  `EmailSendOptions { idempotencyKey? }` and `NewLoginDetails { ip?, userAgent? }`; core passes
  `${requestId}:${operation}` idempotency keys. Templates are the 7 exports in
  `email.templates.ts`. SMTP requires explicit `provider` in production or when both SMTP and Resend
  are configured (auto-detect only in development), requires HTTPS Resend URLs except loopback,
  rejects `requireTLS: false` with credentials or production non-loopback hosts, validates
  `EMAIL_FROM` as a single address, bounds provider error bodies (8 KB read, 300-char detail), and
  sanitizes Resend `Idempotency-Key` values. Errors omit recipient addresses from messages and
  preserve `cause`.
- Mongo storage production connection defaults (`serverSelectionTimeoutMS`/`connectTimeoutMS`
  10s, `socketTimeoutMS` 45s, `maxPoolSize` 10, `bufferCommands: false) are applied for `uri`
  connections; production remote URIs require TLS and insecure TLS options are rejected. Models
  reject host collisions when an existing model lacks the `credKitModel` schema marker; user
  writes use explicit writable-field allowlists, update validators/`runValidators`, and a
  `pre('findOneAndUpdate')` empty-password guard. The user model enforces username min/max/regex and
  lowercase `en` strength-2 collation; audit logs include `requestId` and a configurable TTL.
- Only credentials safe for logging appear in sanitized error logs (`sanitizeErrorForLog`,
  `redactLogMessage`); do not add raw recipient addresses, token values, passwords, cookies, or
  connection strings to logs or errors.

## Testing notes

- Verified counts: core 216 / 8, adapter-conformance 10 / 1, mongo-storage 213 / 10, smtp 104 / 5,
  express 99 / 7 — 642 total across 31 files. The suites are authoritative.
- Core, express, and conformance suites use in-memory fakes, so they need no MongoDB or SMTP. Core
  and conformance fakes must mimic the adapter contract: declare `capabilities`, support `$gt`,
  `$gte`, `$lt`, `$lte`, `$ne`, return `null` on no match, throw `DuplicateKeyError` on uniqueness
  violations, and implement `audit.deleteMany`. Express config/cookie/request-id/origin tests are
  under `src/__tests__/` (`config.test.ts`, `cookie.helper.test.ts`, `router.test.ts`). Core has
  focused helper tests (`audit.helper.test.ts`, `log.helper.test.ts`) and service tests for the
  hardened flows.
- The mongo-storage suite uses `mongodb-memory-server`, runs files serially (`fileParallelism:
  false`), and allows 120-second hooks. It includes `src/adapters/conformance.test.ts`, which runs
  `@cred-kit/adapter-conformance` against the bundled adapters. The first run downloads MongoDB
  8.2.6 to `%USERPROFILE%\.cache\mongodb-binaries` (on Windows); later runs are fast.
- The express suite mounts the real router with fakes; add externally visible behavior there
  (including request IDs, origin/CSRF denials, cache headers, and security audit events). It has 7
  test files: `auth.test.ts`, `guard.test.ts`, `rate-limit.test.ts`, `router.test.ts`,
  `config.test.ts`, `cookie.helper.test.ts`, and the fake helpers. The smtp suite injects `fetch`
  and transport fakes. `adapter-conformance` tests its checks with deliberately broken fakes.
- `src/__tests__/rate-limit.test.ts` is the limiter/store-factory suite (not `rate-limiter`).

## Docs, CI, and releases

- CI exists at `.github/workflows/ci.yml`: PRs and `workflow_call`, Ubuntu/Windows × Node 22/24,
  `pnpm turbo run build lint typecheck test --affected`, plus a package `pack` dry-run. Release
  runs from `main` through Changesets.
- Pending changesets live in `.changeset/`. Add one for published behavior/API/runtime-dependency
  changes; never hand-edit `CHANGELOG.md`, bump versions, or publish without being asked.
- Docs drift: `API.md` and `specs/` describe older layouts; treat package READMEs and code as
  authoritative. `apps/site/prd.md` / `structure.md` are private product docs and may lag the test
  counts. `FIXING.md` is a historical task list, not current instructions.
- Each package README ships in its npm tarball; update it when that package's public behavior
  changes. Package READMEs: root `README.md`, `packages/core/README.md`,
  `packages/express/README.md`, `packages/mongo-storage/README.md`, `packages/smtp/README.md`, and
  `packages/adapter-conformance/README.md`.
- Add a changeset for published behavior/API/runtime-dependency changes, including the initial
  release of `@cred-kit/adapter-conformance` (`0.0.0` → `0.1.0`). Do not hand-edit `CHANGELOG.md`,
  bump package versions, or publish unless asked.

## Working rules

- Prefer the smallest complete change; do not reformat unrelated files. `pnpm format:check` is not a
  clean gate — it currently flags only the generated, gitignored
  `apps/cred-testing/next-env.d.ts` and `apps/site/next-env.d.ts`, plus the pre-existing
  `apps/site/src/components/site/section-header.tsx`. Format touched files individually with
  `pnpm exec prettier --write <file>`.
- Preserve route paths, cookie names, JWT payload shape, audit action strings, Zod exports, response
  envelopes, limiter keys, and adapter interfaces unless the task explicitly changes them.
- Before finishing, run the affected package tests and the relevant build/lint/typecheck; report any
  blocker instead of claiming success.
- No destructive git operations, force pushes, history rewrites, publishing, or version bumps
  without being asked. Never print secrets from `.env` / `.env.local`.
- Read `apps/cred-testing/AGENTS.md` before touching that app; it has strict Next.js, shadcn, and
  design-token rules that override generic conventions.
