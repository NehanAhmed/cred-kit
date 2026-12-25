# AGENTS.md — cred-kit

Adapter-based authentication library for Node.js: a framework-agnostic core plus Express 5,
MongoDB/Mongoose, SMTP/Resend, and a storage-adapter conformance suite. pnpm + Turborepo monorepo,
ESM-only, Node >= 22, pnpm 10.33.2. Published packages are pre-1.0; `apps/*` are private.

Verified against the working tree on 2026-12-25.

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

- `credExpress()` validates config at startup and throws descriptive errors for bad `database`,
  `email`, `jwtSecret` (< 32 chars), `clientUrl`, `backendUrl`, `basePath`, body limit, or
  `passwordResetPageUrl`. It builds the bundled Mongo/SMTP adapters unless prebuilt core adapters
  are supplied; `close()` releases only resources it created. Storage and email adapters must
  declare the required `capabilities`; core/Express assert the adapter contract at startup.
- `basePath` must equal the path passed to `app.use(...)`: it scopes the refresh cookie and builds
  OAuth callback URLs. Verification email links use the separate `email.authPathPrefix` (default
  `/api/auth`). Password-reset links are direct client URLs built by core from `clientUrl` +
  `core.passwordResetPageUrl` (default `${clientUrl}/reset-password`) with the token in
  `#token=...`; configure that path consistently with the frontend.
- Router order: JSON/cookie parsing → optional `/health` (before CSRF) → CSRF → `/auth` →
  `/profile` → error handler. `GET /auth/csrf-token` exists. Audit logs are
  `/profile/me/audit-logs` — there is no `/audit` prefix. `GET /auth/verify-email/:token`
  redirects to the client; `POST /auth/reset-password` accepts `{ token, password }` (the client
  reads the token from the URL fragment and sends it in the JSON body).
- Only `NODE_ENV` is read by the packages (it defaults `cookies.secure`); every other value comes
  from the host. Use `sendSuccess` / `sendError`; Zod failures return `400 { errors }`; rate-limit
  responses are plain text, not the JSON envelope.
- Rate-limit defaults live in `defaultCredRateLimits` in `packages/express/src/config.ts`; health
  has separate 60-second/30-request defaults. Broad `auth`/`profile` limiters stack with
  route-specific ones. `createRateLimiters` creates 12 route limiters and `createHealthLimiter`
  creates the health limiter (13 store-factory calls when health is enabled); `rateLimitStoreFactory`
  receives a unique key prefix (`auth`, `login`, `register`, `forgot-password`, `refresh`,
  `verify-email`, `resend-verification`, `reset-password`, `logout`, `oauth`, `profile`,
  `profile-update`, `health`). Do not share one store instance between limiters.

## Invariants to preserve

- Access token: `token` cookie, HS256 JWT, 15 minutes, payload `tokenType: 'access'` and
  `tokenVersion`; the guard rejects refresh tokens and missing/invalid cookies with 401, and also
  checks that the user still exists, is verified, and has a matching `tokenVersion`.
  `createAuthGuard` requires either a `userDatabase` adapter or a custom `verifySession`; if both
  are supplied, `verifySession` wins.
- Refresh token: `refreshToken` cookie, 7 days, AES-256-GCM encrypted. Storage is an opaque
  `lookupId.secret` value with a **bcrypt hash of the secret** (not SHA-256), plus `lookupId`,
  `family`, `consumed`, `tokenVersion`, and a TTL. Rotation is atomic; replaying a consumed token
  revokes the whole family. Logout requires only the refresh cookie (no access token), verifies the
  secret, deletes the whole `{ family, user }` set, is idempotent, and remains CSRF-protected.
  Password reset/change and account deletion delete all user tokens; password reset/change and
  explicit OAuth linking increment `tokenVersion`, invalidating existing access tokens too.
- Verification and reset tokens are also opaque lookup + bcrypt; verification lasts 24 hours, reset
  1 hour and is single-use. Reset links point at the client with the token in `#token=...`; the API
  receives it in a JSON body. Unverified accounts carry `verificationSentAt` (resend cooldown) and
  `unverifiedExpiresAt` (TTL partial index for `isVerified: false`) and can be atomically reclaimed
  by a fresh registration once expired.
- Auth cookies (access, refresh, OAuth state) are `httpOnly`; the CSRF cookie is intentionally not.
  `secure` follows config (defaults to `NODE_ENV === 'production'`); `sameSite=strict` except OAuth
  cookies, which use `lax`. Do not loosen these casually.
- CSRF is double-submit: the non-httpOnly `csrfToken` cookie is echoed in `X-CSRF-Token`. Exemptions
  are exactly `POST /auth`, `/auth/login`, `/auth/forgot-password`, `/auth/resend-verification`, and
  `/auth/reset-password`; logout, refresh, and profile changes are protected.
- Local login requires `isVerified`, returns generic `Invalid Credentials`, and locks after 5
  failures for 15 minutes. Forgot-password and resend-verification must return the same response
  whether the account exists (forgot: `'If an account exists, a password reset link has been sent'`;
  resend: `'If an account exists and is unverified, a verification email has been sent'`).
- OAuth uses a random 10-minute `oauth_state` cookie. Existing accounts are never auto-linked by
  email: collisions return `OAUTH_ACCOUNT_EXISTS` (callback redirects `?error=oauth_account_exists`).
  Explicit authenticated linking uses signed HMAC link state bound to userId/provider/expiry/nonce,
  adds the provider identity without flipping `provider` or disabling password login, increments
  `tokenVersion`, revokes refresh tokens, and sends a best-effort `sendOAuthAccountLinked`
  notification. New OAuth accounts require a provider-verified email (`EMAIL_NOT_VERIFIED`
  otherwise).
- Audit logging is fire-and-forget and must never fail the audited request. Actions come from
  `AUDIT_ACTIONS` in core; logs expire after 90 days. Passwords are bcrypt-hashed (10 rounds);
  profile responses use an explicit allowlist (`toPublicUser`), so new user fields are not exposed
  automatically.

## Testing notes

- Verified counts: core 173 / 7, adapter-conformance 10 / 1, mongo-storage 195 / 10, smtp 84 / 5,
  express 66 / 5 — 528 total across 28 files. The suites are authoritative.
- Core, express, and conformance suites use in-memory fakes, so they need no MongoDB or SMTP. Core
  and conformance fakes must mimic the adapter contract: declare `capabilities`, support `$gt`,
  `$gte`, `$lt`, `$lte`, `$ne`, return `null` on no match, and throw `DuplicateKeyError` on
  uniqueness violations.
- The mongo-storage suite uses `mongodb-memory-server`, runs files serially (`fileParallelism:
  false`), and allows 120-second hooks. It includes `src/adapters/conformance.test.ts`, which runs
  `@cred-kit/adapter-conformance` against the bundled adapters. The first run downloads MongoDB
  8.2.6 to `%USERPROFILE%\.cache\mongodb-binaries` (on Windows); later runs are fast.
- The express suite mounts the real router with fakes; add externally visible behavior there. The
  smtp suite injects `fetch` and transport fakes. `adapter-conformance` tests its checks with
  deliberately broken fakes.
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
