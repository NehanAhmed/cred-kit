# 00 — Scaffold Project

> **Goal:** create `apps/site` and make it **build, lint, typecheck and run** inside the existing Turborepo. **Build no UI.** The only page is a placeholder. All real work happens in `01-building-first-part.md` and `02-building-second-part.md`.
> **Context:** read `prd.md` first (goals, constraints, repo rules). This file does not repeat them.
> **Package name:** `cred-site` · **Directory:** `apps/site` · **Dev/start port:** `3100`.

---

## 0. Ground rules

- Obey `AGENTS.md` "Agent working rules" 1–9. In particular: smallest complete change; **never** `git push --force`, `reset --hard`, `--no-verify`; do not publish or bump versions; do not reformat the repo.
- Windows/PowerShell is the primary shell. Use `pnpm` commands; avoid bash-only syntax (`&&` chains, `rm -rf`, `cp`). Run commands one per line.
- Do **not** edit `packages/*`, `apps/cred-testing`, `apps/demo`. Allowed repo-level edits: `.changeset/config.json` (add `cred-site` to `ignore`). Touch `turbo.json` **only** if step 9 proves it necessary.
- Prefer commands over hand-editing `package.json` for dependency versions (so versions are current), except where this file says to mirror `apps/cred-testing`.

---

## 1. Preflight (read, don't write)

1. `git status` must be clean. If not, **stop and ask**.
2. `node -v` ≥ 22; `pnpm -v` = `10.33.2` (root `packageManager`).
3. Read: `AGENTS.md`, `CONTRIBUTING.md`, root `package.json`, `turbo.json`, `pnpm-workspace.yaml`, `.changeset/config.json`, `.prettierrc`, `.editorconfig`, `.gitattributes`.
4. Read everything configuration-related in `apps/cred-testing`: `package.json`, `tsconfig.json`, `next.config.*`, `postcss.config.*`, `eslint.config.*`, `components.json` (if present), `.prettierrc*` (if present), `src/app/globals.css`. **This is your reference for Next/React/Tailwind/ESLint versions and Tailwind v4 + Prettier setup.**
5. Check which ports `apps/demo` and `apps/cred-testing` use (`5173` for cred-testing; read `apps/demo/.env.example`). Confirm `3100` is free. If it collides, choose the next free port and use it everywhere (record it).
6. Create branch: `git switch -c feat/site`.

---

## 2. Create the app skeleton

Create `apps/site/` with the following files. (All code files follow the root `.prettierrc`: semicolons, single quotes, no trailing commas, 100 cols, 2 spaces, parens around arrow params. LF line endings.)

### 2.1 `apps/site/package.json`

```json
{
  "name": "cred-site",
  "version": "0.0.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "next dev --port 3100",
    "build": "next build",
    "start": "next start --port 3100",
    "lint": "eslint .",
    "typecheck": "tsc --noEmit"
  }
}
```

Dependencies are added by command in §3 (do not hand-write versions). `next lint` no longer exists in current Next — use the ESLint CLI as above.

### 2.2 `apps/site/tsconfig.json`

Mirror `apps/cred-testing/tsconfig.json` (Next-generated shape: `strict`, `moduleResolution: bundler`, `jsx: preserve`, `incremental`, Next plugin, `paths`). Required: `"paths": { "@/*": ["./src/*"] }` and `include` covering `next-env.d.ts`, `**/*.ts`, `**/*.tsx`, `.next/types/**/*.ts`. Use **TypeScript 5.x** (same as cred-testing), not the root's 6.x.

### 2.3 `apps/site/next.config.ts`

```ts
import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false
};

export default nextConfig;
```

Only add `turbopack.root` if Next warns about workspace-root detection. Security headers come in part 2.

### 2.4 `apps/site/postcss.config.mjs`

```js
const config = { plugins: { '@tailwindcss/postcss': {} } };
export default config;
```

### 2.5 `apps/site/eslint.config.mjs`

Mirror `apps/cred-testing`'s flat config (`eslint-config-next` core-web-vitals + typescript). Ignore `.next/**`, `out/**`, `next-env.d.ts`.

### 2.6 `apps/site/components.json` (shadcn)

```json
{
  "$schema": "https://ui.shadcn.com/schema.json",
  "style": "new-york",
  "rsc": true,
  "tsx": true,
  "tailwind": {
    "config": "",
    "css": "src/app/globals.css",
    "baseColor": "stone",
    "cssVariables": true,
    "prefix": ""
  },
  "iconLibrary": "tabler",
  "aliases": {
    "components": "@/components",
    "utils": "@/lib/utils",
    "ui": "@/components/ui",
    "lib": "@/lib",
    "hooks": "@/hooks"
  }
}
```

Hand-writing this file avoids the interactive `shadcn init` rewriting `globals.css` (design tokens are applied in part 1). If the CLI rejects `"iconLibrary": "tabler"`, set it to the nearest valid value and, after adding components, replace icon imports with `@tabler/icons-react` equivalents.

### 2.7 `apps/site/.env.example`

```
# Canonical origin for metadata, sitemap and OG. Production domain is TBD.
NEXT_PUBLIC_SITE_URL=http://localhost:3100

# Analytics provider: none | plausible | vercel  (default: none → no-op)
NEXT_PUBLIC_ANALYTICS=none
# Required only when NEXT_PUBLIC_ANALYTICS=plausible
NEXT_PUBLIC_PLAUSIBLE_DOMAIN=
```

Ensure `.env*.local` and `.next` are ignored (check root `.gitignore`; add an `apps/site/.gitignore` only if the root one doesn't cover `.next`, `next-env.d.ts`, `.env*.local`).

### 2.8 Placeholder app files

`src/app/layout.tsx` — root layout using Geist fonts, `<html lang="en" className="dark" suppressHydrationWarning>`, body renders `children`.
`src/app/page.tsx` — a `<main>` with the text `cred-site scaffold OK`.
`src/app/globals.css` — **only** `@import "tailwindcss";` and `@import "tw-animate-css";`. (Tokens arrive in part 1.)
`src/lib/utils.ts` — the standard shadcn `cn()` (`clsx` + `tailwind-merge`).

### 2.9 Folder skeleton (empty dirs with a `.gitkeep`)

```
apps/site/src/
  app/
  components/
    ui/          (shadcn output)
    site/        (site components)
    motion/      (motion provider & helpers)
  content/       (all copy & snippets — see structure §16)
  lib/
  hooks/
apps/site/public/
```

### 2.10 `apps/site/README.md`

Short: what the app is, `pnpm --filter cred-site dev`, env vars, link to `prd.md`/`structure.md`/`design.md` (copy the spec files into `apps/site/docs/` **only if the owner asks**; otherwise leave them where they are).

---

## 3. Install dependencies

Run from the repo root, one command per line. **Mirror versions from `apps/cred-testing`** for Next/React/ESLint (it pins `next` and `react`/`react-dom` exactly).

```
pnpm --filter cred-site add --save-exact next@<same as cred-testing> react@<same> react-dom@<same>
pnpm --filter cred-site add gsap @gsap/react @tabler/icons-react shiki geist clsx class-variance-authority tailwind-merge tw-animate-css radix-ui
pnpm --filter cred-site add -D tailwindcss@^4 @tailwindcss/postcss@^4 typescript@^5 @types/node@^20 @types/react@^19 @types/react-dom@^19 eslint@^9 eslint-config-next@<same as cred-testing>
```

Notes:
- `gsap` must be **≥ 3.13** (all plugins incl. ScrollTrigger are included in the package). Confirm the installed version and read its license page link in `node_modules/gsap/package.json`; record the version in your report.
- `radix-ui` is the aggregate package already used by `cred-testing`; shadcn components import from it.
- Do **not** add: Framer Motion, Lenis, Lucide, any CSS-in-JS, any Tailwind plugin not listed, `sharp` (no raster images), `@next/font`.
- Never use `--force`, never delete `pnpm-lock.yaml`. A changed lockfile is expected; commit it.

Prettier: the root already provides `prettier` + `prettier-plugin-tailwindcss`. Check how `apps/cred-testing` points the plugin at its Tailwind v4 stylesheet (`tailwindStylesheet`). If the root config does not already format Tailwind classes correctly for the new app, add a minimal `apps/site/.prettierrc` extending the root options with the correct `tailwindStylesheet: "./src/app/globals.css"`. Verify with `pnpm exec prettier --check apps/site/src` — **never** run `pnpm format` repo-wide.

---

## 4. Add shadcn components (unstyled defaults for now)

From `apps/site`:

```
pnpm dlx shadcn@latest add button tabs badge tooltip separator
```

After the command:
1. `git diff` — if `src/app/globals.css` was modified, **revert it** to the two-import placeholder (tokens come in part 1).
2. Confirm components landed in `src/components/ui/` and import icons from `@tabler/icons-react` (not Lucide).
3. Do not restyle them yet.

---

## 5. Fonts (wiring only)

In `layout.tsx` import `GeistSans` from `geist/font/sans` and `GeistMono` from `geist/font/mono`; apply `GeistSans.variable` and `GeistMono.variable` to `<html>`. The variables resolve to `--font-geist-sans` / `--font-geist-mono`, which `design.md §2.1` maps in `@theme`. No Google font fetching.

---

## 6. Monorepo integration

1. `.changeset/config.json`: add `"cred-site"` to the `ignore` array (alongside `cred-testing`, `demo`, `@cred-kit/shared`, `@cred-kit/config`). Keep valid JSON and the existing order/style. Do **not** create a changeset.
2. `turbo.json`: leave unchanged. Turbo infers `NEXT_PUBLIC_*` for Next apps and the existing `build` outputs already include `.next/**`.
3. Root scripts (`pnpm dev`, `pnpm build`, …) must pick the app up automatically via `apps/*`.

---

## 7. Verification (all must pass before committing)

```
pnpm install
pnpm --filter cred-site typecheck
pnpm --filter cred-site lint
pnpm --filter cred-site build
pnpm turbo run build lint typecheck
pnpm exec changeset status
```

Then manually:

1. `pnpm --filter cred-site dev` → open `http://localhost:3100` → shows "cred-site scaffold OK", dark background not required yet, no console errors. Stop the server.
2. `pnpm --filter cred-site start` after build → same page.
3. `pnpm exec prettier --check apps/site` passes (only your files).
4. `git status` shows changes **only** under `apps/site`, `pnpm-lock.yaml`, `.changeset/config.json`.

If a check fails because of a **pre-existing** repo issue (e.g., another package's lint), reproduce it on a clean checkout of `main` in a separate `git worktree` to prove it, then report it — do not fix unrelated code.

---

## 8. Commit

Single commit after verification:

```
git add apps/site pnpm-lock.yaml .changeset/config.json
git commit -m "chore(site): scaffold Next.js app (apps/site)"
```

---

## 9. Report back (required format)

```
SCAFFOLD REPORT
- Branch / commit:
- Versions: next, react, tailwindcss, typescript, eslint, gsap, @gsap/react, shiki, geist, shadcn CLI
- Port used:
- Files created (tree):
- Deviations from this spec (and why):
- Verification results (each command: pass/fail):
- turbo.json changed? (yes/no, why)
- Issues / questions for the owner:
```

**Stop here.** Do not start `01-building-first-part.md` until the owner confirms the report.
