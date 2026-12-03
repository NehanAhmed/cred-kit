# AGENTS.md — cred-kit

Adapter-based authentication library for Node.js: a framework-agnostic core plus Express 5,
MongoDB/Mongoose, and SMTP/Resend adapters. pnpm + Turborepo monorepo, ESM-only, Node >= 22,
pnpm 10.33.2. Published packages are pre-1.0; `apps/*` are private.

Verified against the working tree on 2026-12-03.

## Commands

Run from the repository root:

```bash
pnpm install --frozen-lockfile
pnpm build        # turbo: tsdown packages + demo, next build for cred-testing
pnpm lint
pnpm typecheck    # tsc --noEmit per package
pnpm test         # vitest in core, mongo-storage, smtp, express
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
| `packages/core` | Auth services, adapter interfaces, config defaults, errors, Zod schemas, email templates |
| `packages/express` | Express 5 router, controllers, middleware, config resolution, bundled-adapter construction |
| `packages/mongo-storage` | Mongoose models/adapters; owns indexes and TTLs |
| `packages/smtp` | Nodemailer SMTP and Resend email adapter |
| `apps/cred-testing` | Private Next.js 16 manual API tester; has its own strict `AGENTS.md` |
| `apps/demo` | Scratch Express host; not production, and has no lint/typecheck/test scripts |

`packages/shared` and `packages/config` no longer exist; ignore references to them in older docs.

Layering is enforced by per-package `eslint.config.js`:

- `core` imports no HTTP, DB, mail, or limiter library and never reads `process.env`.
- `express` is the composition layer; it must not import `mongoose`, `nodemailer`, `jsonwebtoken`,
  `bcryptjs`, Passport, CORS, or Helmet directly.
- `mongo-storage` owns Mongoose only; `smtp` owns Nodemailer/Resend only.

`@cred-kit/express` depends on `@cred-kit/core`, `@cred-kit/mongo-storage`, and `@cred-kit/smtp` at
runtime. `express`, `mongoose`, `nodemailer`, `cookie-parser`, and `express-rate-limit` are
host-owned peer dependencies; do not bundle them.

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
  `email`, `jwtSecret` (< 32 chars), `clientUrl`, `backendUrl`, `basePath`, or body limit. It builds
  the bundled Mongo/SMTP adapters unless prebuilt core adapters are supplied; `close()` releases
  only resources it created.
- `basePath` must equal the path passed to `app.use(...)`: it scopes the refresh cookie and builds
  OAuth callback URLs. SMTP links use the separate `email.authPathPrefix` (default `/api/auth`), so
  a custom mount needs to set both consistently.
- Router order: JSON/cookie parsing → optional `/health` (before CSRF) → CSRF → `/auth` →
  `/profile` → error handler. `GET /auth/csrf-token` exists. Audit logs are
  `/profile/me/audit-logs` — there is no `/audit` prefix.
- Only `NODE_ENV` is read by the packages (it defaults `cookies.secure`); every other value comes
  from the host. Use `sendSuccess` / `sendError`; Zod failures return `400 { errors }`; rate-limit
  responses are plain text, not the JSON envelope.
- Rate-limit defaults live in `defaultCredRateLimits` in `packages/express/src/config.ts`; health
  has separate 60-second/30-request defaults. Broad `auth`/`profile` limiters stack with
  route-specific ones. `rateLimitStoreFactory` is called once per limiter with a unique key prefix;
  do not share one store instance between limiters.

## Invariants to preserve

- Access token: `token` cookie, HS256 JWT, 15 minutes, payload `tokenType: 'access'`; the guard
  rejects refresh tokens and missing/invalid cookies with 401.
- Refresh token: `refreshToken` cookie, 7 days, AES-256-GCM encrypted. Storage is an opaque
  `lookupId.secret` value with a **bcrypt hash of the secret** (not SHA-256), plus `lookupId`,
  `family`, `consumed`, and a TTL. Rotation is atomic; replaying a consumed token revokes the whole
  family. Logout deletes only the presented token; password change and account deletion delete all
  user tokens.
- Verification and reset tokens are also opaque lookup + bcrypt; verification lasts 24 hours, reset
  1 hour and is single-use.
- Auth cookies (access, refresh, OAuth state) are `httpOnly`; the CSRF cookie is intentionally not.
  `secure` follows config (defaults to `NODE_ENV === 'production'`); `sameSite=strict` except OAuth
  cookies, which use `lax`. Do not loosen these casually.
- CSRF is double-submit: the non-httpOnly `csrfToken` cookie is echoed in `X-CSRF-Token`. Exemptions
  are `POST /auth`, `/auth/login`, `/auth/forgot-password`, and `/auth/reset-password/:token`;
  logout, refresh, and profile changes are protected.
- Local login requires `isVerified`, returns generic `Invalid Credentials`, and locks after 5
  failures for 15 minutes. Forgot-password must return the same response whether the email exists.
- OAuth uses a random 10-minute `oauth_state` cookie. Linking an existing local account flips its
  `provider`, which disables password login and password change — a documented limitation; do not
  change it without explicit approval.
- Audit logging is fire-and-forget and must never fail the audited request. Actions come from
  `AUDIT_ACTIONS` in core; logs expire after 90 days. Passwords are bcrypt-hashed (10 rounds);
  profile responses use an explicit allowlist (`toPublicUser`), so new user fields are not exposed
  automatically.

## Testing notes

- Verified counts: core 139 tests / 7 files, mongo-storage 187 / 9, smtp 77 / 5, express 46 / 5 —
  449 total. README/CONTRIBUTING still say 448 (and core 138); the suites are authoritative.
- Core and express suites use in-memory fakes, so they need no MongoDB or SMTP. Core fakes must mimic
  the adapter contract: support `$gt`, `$gte`, `$lt`, `$lte`, `$ne`, return `null` on no match, and
  throw `DuplicateKeyError` on uniqueness violations.
- The mongo-storage suite uses `mongodb-memory-server`, runs files serially (`fileParallelism:
  false`), and allows 120-second hooks. The first run downloads MongoDB 8.2.6 to
  `%USERPROFILE%\.cache\mongodb-binaries` (on Windows); later runs are fast.
- The express suite mounts the real router with fakes; add externally visible behavior there. The
  smtp suite injects `fetch` and transport fakes.
- `src/__tests__/rate-limit.test.ts` is the limiter/store-factory suite (not `rate-limiter`).

## Docs, CI, and releases

- CI exists at `.github/workflows/ci.yml`: PRs and `workflow_call`, Ubuntu/Windows × Node 22/24,
  `pnpm turbo run build lint typecheck test --affected`, plus a package `pack` dry-run. Release
  runs from `main` through Changesets.
- Pending changesets live in `.changeset/`. Add one for published behavior/API/runtime-dependency
  changes; never hand-edit `CHANGELOG.md`, bump versions, or publish without being asked.
- Docs drift: README still says 448 tests and 136 formatting failures and lists
  `packages/shared`/`packages/config`, `API.md`, and `specs/`; CONTRIBUTING repeats much of that and
  also says the demo has no build/start scripts. Verify claims against code. `FIXING.md` is a
  historical task list, not current instructions.
- Each package README ships in its npm tarball; update it when that package's public behavior
  changes.

## Working rules

- Prefer the smallest complete change; do not reformat unrelated files. `pnpm format:check` is not a
  clean gate — it currently flags only `apps/cred-testing/next-env.d.ts` (generated, gitignored) and
  `packages/core/src/validators/auth.validators.test.ts`. Format touched files individually with
  `pnpm exec prettier --write <file>`.
- Preserve route paths, cookie names, JWT payload shape, audit action strings, Zod exports, response
  envelopes, limiter keys, and adapter interfaces unless the task explicitly changes them.
- Before finishing, run the affected package tests and the relevant build/lint/typecheck; report any
  blocker instead of claiming success.
- No destructive git operations, force pushes, history rewrites, publishing, or version bumps
  without being asked. Never print secrets from `.env` / `.env.local`.
- Read `apps/cred-testing/AGENTS.md` before touching that app; it has strict Next.js, shadcn, and
  design-token rules that override generic conventions.
