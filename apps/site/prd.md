# PRD — cred-kit Website

> **Audience:** the coding agent that will build the site. **Owner:** Nehan.
> **Read order:** `prd.md` → `structure.md` → `design.md` → `00-scaffold-project.md` → `01-building-first-part.md` → `02-building-second-part.md`.
> **Rule of precedence:** if two files disagree, `structure.md` wins on content and layout, `design.md` wins on visuals and motion, this file wins on goals and constraints. If something is still ambiguous, **stop and ask** — do not guess (see `AGENTS.md` rule 2).

---

## 1. Objective

Build a **single-page, high-converting marketing site** for **cred-kit**, inside the existing Turborepo monorepo at `apps/site`.

A Node/TypeScript developer who lands on the page should:

1. understand what cred-kit is within **5 seconds**,
2. trust it within **60 seconds** (through verifiable facts, real code and honest scope — not invented proof),
3. **copy the install command** before leaving.

| Metric | Definition |
|---|---|
| **Primary conversion** | `install_copy` — the visitor copies the install command (placements: README block, final CTA) |
| **Secondary** | `github_click`, `npm_click` (outbound to the repo / package) |
| **Non-goals** | sign-ups, forms, pricing, accounts, blog, docs site, any backend |

The page must feel like a premium developer-tool site: precise, quiet, fast. The landing page **alone** must be enough to earn attention and a click — no second page is required.

> **Reality check (read this).** A page can remove friction and build trust; it cannot manufacture demand. cred-kit is pre-1.0 with no public social proof yet. Conversion therefore rests on three things only: **clarity of the pitch, real code, and honest facts.** Never fill gaps with fake logos, fake stats, fake testimonials or fake contributor counts. See §8.

---

## 2. Context

### 2.1 What cred-kit is (source of truth: the repo docs)

cred-kit is an **adapter-based authentication library for Node.js**, packaged as a pnpm/Turborepo monorepo. It is **not** an auth server — it is mounted inside the host app.

| Package | Role |
|---|---|
| `@cred-kit/core` | Framework- and storage-agnostic auth rules: registration, verified email, login + lockout, rotating refresh tokens with replay detection, password reset, OAuth linking, profiles, audit events, Zod schemas. Runtime deps: `bcryptjs`, `jsonwebtoken`, `zod`. Never reads `process.env`, opens connections, or sets cookies. |
| `@cred-kit/express` | Mountable **Express 5** router: cookies, CSRF (double-submit), 12 configurable rate limiters, redirects, JSON envelopes, `createAuthGuard` for host routes. 19 routes. |
| `@cred-kit/mongo-storage` | Mongoose 9 adapters for users, refresh tokens, audit logs. |
| `@cred-kit/smtp` | SMTP (Nodemailer) and Resend email adapters. |

Other facts: ESM-only · Node.js ≥ 22 · TypeScript 6 · MIT licensed · **pre-1.0** (public APIs may change between minor versions) · 448 Vitest tests across 26 files · Google + GitHub OAuth on plain `fetch` (no Passport).

One-line pitch: **mount one router, get complete authentication — on your MongoDB, through your mailer.**

### 2.2 Audience

TypeScript/Node developers building on **Express 5** who need real auth (verified email, token rotation, OAuth, CSRF, rate limits, audit trail) and want to **own** their database, mailer and domain rather than rent a hosted service or hand-roll security-critical code.

### 2.3 Repository context

- Monorepo: **pnpm 10.33.2 + Turborepo**, workspaces `apps/*` and `packages/*`. Existing apps: `apps/cred-testing` (Next.js 16 tester, port 5173) and `apps/demo` (Express scratch host).
- Current checkout is on branch `fix/known-limitations`. `AGENTS.md` and `CONTRIBUTING.md` define working rules (some prose in them is stale — **verify commands against `package.json` and the code**).
- Development happens on **Windows** (PowerShell). Do not rely on bash-only syntax. Files are LF (`.gitattributes`, `.editorconfig`).
- Prettier config lives at repo root (single quotes, semicolons, no trailing commas, 100 cols, 2 spaces). `pnpm format:check` is **not clean repo-wide** (136 pre-existing files) — format **only files you create**.

---

## 3. The page's job (funnel)

Single page, one primary action repeated, in this order:

| Stage | Question in the visitor's head | Answered by (see `structure.md`) |
|---|---|---|
| **Attention** | "What is this?" | Hero pane: H1, subhead, request trace (§2) |
| **Interest** | "How hard is it to try?" | README block: install command + prerequisites (§4) |
| **Trust** | "Is this real?" | Facts strip: tests, packages, routes, license (§5) |
| **Desire** | "What do I actually get?" | Features grid (§6) |
| **Proof** | "Show me the code." | Mount-it code tabs + adapters (§7–8) |
| **Objections** | "How does it fit my stack? What's missing?" | Architecture + Scope & status (§9–10) |
| **Action** | "OK — install it." | Final CTA (§12) |

---

## 4. Desired end state

When all six spec files are complete:

1. `apps/site` exists as a private workspace package named **`cred-site`**, built with **Next.js (App Router) + Tailwind CSS v4 + shadcn/ui + GSAP + Tabler icons**.
2. `pnpm turbo run build lint typecheck --filter=cred-site` passes. Root `pnpm build` still passes.
3. `pnpm dev` at the repo root (or `pnpm --filter cred-site dev`) serves the site at `http://localhost:3100`.
4. The page matches `structure.md` section-for-section and `design.md` token-for-token.
5. Motion follows `design.md §9`: minimal, purposeful, `prefers-reduced-motion` respected.
6. All definition-of-done checks in §7 pass.
7. **No changes** to published packages (`packages/*`) or to `apps/cred-testing` / `apps/demo`. Allowed repo-level edits are limited to `.changeset/config.json` (add the app to `ignore`) and, only if verification proves necessary, `turbo.json`.

---

## 5. Scope

**In:** one landing page; SEO metadata; OG image; robots/sitemap; JSON-LD; analytics abstraction (no-op by default); responsive down to 360px; accessibility; performance budget.

**Out (do not build):** docs site, blog, changelog pages, pricing, auth/login UI, CMS, i18n, light theme, theme toggle, cookie banner, newsletter form, live GitHub-stars/npm-downloads widgets (kept behind a disabled flag, see `structure.md §12`), Storybook, E2E suite.

---

## 6. Constraints

| Area | Constraint |
|---|---|
| Stack | Next.js App Router (mirror the version pinned in `apps/cred-testing`), React 19, Tailwind v4 (CSS-first), shadcn/ui, GSAP (+ `@gsap/react`), `@tabler/icons-react`, `shiki` for build-time syntax highlighting, `geist` fonts. No other UI/animation libraries. |
| Rendering | Server Components by default; `"use client"` only for interactive/animated islands. Syntax highlighting happens on the server — zero highlighter JS on the client. |
| Motion | GSAP for orchestrated motion (intro, scroll reveals, indicators, spotlight). CSS transitions for simple hover/focus. **No** Lenis/scroll-hijacking, parallax, pinning, scrub timelines, custom cursor, preloader or page transitions. |
| Theme | **Dark only** (`color-scheme: dark`). |
| Content | All copy and code snippets come from `structure.md §16` and live in `src/content/*` — never hard-coded in components. |
| Links | All external URLs live in `src/lib/links.ts`. **Do not invent URLs** (no docs site exists; the domain is undecided). |
| Hosting | Undecided. Output must be a standard Next.js build with no platform-specific APIs. |
| Repo rules | Follow `AGENTS.md` "Agent working rules" 1–9: smallest complete change, no destructive git, no publishing/version bumps, verify before committing, work in phases and commit after each. |

---

## 7. Definition of done

**Functional**
- [ ] Every section in `structure.md` exists with the specified copy, in the specified order, at all breakpoints.
- [ ] Desktop (≥1024px): fixed left pane + scrolling right column; scroll-spy tab bar highlights the active section; tab clicks scroll to sections.
- [ ] Install tabs and code tabs are keyboard-operable (arrow keys), with correct ARIA (use shadcn/Radix tabs).
- [ ] Copy buttons work (Clipboard API with a fallback), announce "Copied" via `aria-live`, and fire `install_copy`.
- [ ] With JavaScript disabled, all content is visible and readable (animations are enhancement only).

**Quality**
- [ ] Lighthouse (mobile, production build): **Performance ≥ 95, Accessibility 100, Best Practices ≥ 95, SEO 100**. LCP < 2.0 s, CLS < 0.02, TBT < 150 ms.
- [ ] First-load JS ≤ ~130 kB gzipped (excluding fonts). No unused dependencies.
- [ ] `prefers-reduced-motion: reduce` → no transforms/opacity animation; final states render immediately.
- [ ] Contrast: all informational text ≥ 4.5:1 (see `design.md §12`).
- [ ] No console errors/warnings in dev or production build. No hydration warnings.
- [ ] Visually verified at 360, 390, 768, 1024, 1280, 1440, 1920 px.

**Repo**
- [ ] `pnpm turbo run build lint typecheck` green for the whole repo.
- [ ] Only new files formatted with Prettier; no repo-wide reformat.
- [ ] `.changeset/config.json` ignores `cred-site`. No changeset added (private app).
- [ ] One commit per completed phase, Conventional Commit style (`feat(site): …`).

---

## 8. Content integrity rules (non-negotiable)

1. **Only state what the repo docs prove.** If unsure, omit it.
2. **No fabricated proof:** no customer logos, testimonials, download counts, star counts, contributor counts, or benchmarks.
3. **Do not state the refresh-token hashing algorithm.** Repo docs disagree (`AGENTS.md`: SHA-256; core README: bcrypt of the secret). Say "hashed at rest".
4. **Say "revokes the token family"**, not "revokes all sessions" (core revokes the `{family, user}` set; one express message says "All sessions revoked").
5. **Always show the pre-1.0 notice** in Scope & status.
6. Competitors are **never named** or compared on the page.
7. Numbers on the page come from `src/content/facts.ts`, each with a `// verify:` comment pointing to its source.

### Facts the owner must confirm before launch (agent: surface these in the final report)

| Item | Why |
|---|---|
| npm publish status + versions of the 4 packages | Docs conflict: root README says all published at 0.1.0; smtp README says "not published"; `package.json` versions are core 0.1.1, express 0.2.0, mongo-storage 0.1.1, smtp 0.2.0. Run `npm view @cred-kit/<pkg> version` — do not pin versions on the page. |
| Test counts (448 tests / 26 files) | Re-run `pnpm test` before launch; update `facts.ts`. |
| Route count (19) | Re-count from `packages/express/src/router.ts`. |
| Production domain | Needed for canonical URL, OG, sitemap (`NEXT_PUBLIC_SITE_URL`). |
| Logo / brand mark | A **placeholder** mark is specified in `design.md §7.9`. Replace when a real one exists. |
| Docs location | No docs site exists. "Docs" links point to GitHub package READMEs. |

---

## 9. Reference policy

The structure and hierarchy are modeled on the landing page of a leading TypeScript auth library (split-screen desktop layout, README-style intro, numbered feature grid, code-with-tabs, bordered sections with hairline headers). **Borrow architecture and density; do not copy identity.**

- **Never use** the reference's logo, wordmark, copy, 3D glyph, tagline, or section titles verbatim.
- Differences are listed in `design.md §1` and must be preserved.

---

## 10. How the agent must work

1. Read `AGENTS.md`, `CONTRIBUTING.md`, root `package.json`, `turbo.json`, `.changeset/config.json`, `.prettierrc` and `apps/cred-testing/*` config files **before** writing anything.
2. Execute the spec files **in order**. Do not start `01` until `00` verification passes; do not start `02` until `01` verification passes.
3. Work in the phases each spec defines. After each phase: run its verification, then commit. Never use `--no-verify`, `git push --force`, `reset --hard`; never push or publish unless asked.
4. When a spec says "ask", ask. When reality contradicts a spec (a CLI flag changed, a package renamed), prefer the **intent** of the spec, make the smallest adaptation, and record it in your phase report.
5. End every spec with the report format defined there.

---

## 11. Open questions (agent must ask the owner, not guess)

1. Production domain?
2. Is there a real logo/mark, or ship the placeholder?
3. Analytics provider (none / Plausible / Vercel)? Default: none (no-op).
4. Should "Get started" ever point to a docs site once one exists?
