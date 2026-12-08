# 01 — Building, Part 1 (Foundation + Hero + README + Features)

> **Prerequisite:** `00-scaffold-project.md` is complete, its report was accepted, and you are on branch `feat/site`.
> **This file defines tasks only.** It does not restate goals, structure or the design system — it points to them. When this file says "per `structure §N`" or "per `design §N`", open that section and follow it exactly.

---

## Read first (in this order)

| File | Read |
|---|---|
| `prd.md` | all (esp. §6 constraints, §7 DoD, §8 content integrity, §10 working rules) |
| `structure.md` | §0, §1, §2, §3, §4, §5, §6, §13, §16 |
| `design.md` | §1–§12 (all) |
| Repo | `AGENTS.md` working rules; `apps/site` as left by scaffold |

## Scope of this part

Build: design foundation · content layer · motion foundation · shell & primitives · hero pane · tab bar · README/install · facts strip · features grid. **Part 2 sections** (`#code`, `#architecture`, `#scope`, final CTA, SEO, analytics wiring) are **not** built here — render lightweight stubs (Task 7.4).

## How to work

- Execute **phases in order**. After each phase: run its verification, fix, then commit (Conventional Commits, `feat(site): …`). Do not batch phases into one commit.
- Server Components by default. `"use client"` only where a phase says so.
- No hard-coded copy in components — import from `src/content/*`.
- Format only files you create: `pnpm exec prettier --write apps/site/src`.
- If the spec and reality conflict (library API changed), keep the **intent**, make the smallest adaptation, and note it in the report.

---

## Phase 1 — Design foundation

**Goal:** tokens, fonts, base styles and restyled shadcn primitives.

1. **`src/app/globals.css`** — implement `design §2.1` (tokens + `@theme inline` + base layer) and `design §5` (motif utilities) verbatim. Add the reveal CSS from `design §9.3` and the reduced-motion block from `design §9.5`. Add a caret keyframe (`@keyframes caret { 50% { opacity: 0 } }`, `1.1s steps(1) infinite`) used only by the trace.
2. **`src/app/layout.tsx`** — `<html lang="en" className="dark …font variables" suppressHydrationWarning>`; `<body>` with the base classes; viewport `themeColor: '#000000'`, `colorScheme: 'dark'` (use the Next `viewport` export). Add the `motion-ok` inline script (`design §9.3`) in `<head>`. Add a **skip link** (`<a href="#main">`) styled to appear on focus.
3. **Restyle shadcn primitives** in `src/components/ui/*` per `design §7`:
   - `button.tsx` — variants/sizes from `design §7.1` (+ `mono` boolean variant), focus ring, press scale.
   - `badge.tsx` — variants per `design §7.2`.
   - `tabs.tsx` — line variant per `design §7.4`; **expose the list/trigger refs needed for the animated indicator** (the indicator itself is added in Phase 5).
   - `tooltip.tsx` — popover surface per `design §2.1`, `shadow-md`.
   - `separator.tsx` — 1px `--border`.
4. **`src/lib/shiki.ts`** — server-only. Create a singleton highlighter with the `cred-dark` theme from `design §8`; export `highlight(code: string, lang?: 'ts' | 'bash'): Promise<string>` returning HTML. Add `import 'server-only'` (install `server-only` if missing). Output must include line wrappers so line numbers can be rendered via CSS counters.

**Acceptance:** placeholder page renders on pure black with Geist; selection color is brand; focus ring visible on a test button; no console errors.
**Verify:** `pnpm --filter cred-site typecheck lint build`. **Commit:** `feat(site): design tokens, base styles and primitives`.

---

## Phase 2 — Content layer

**Goal:** all copy/data in typed modules; components never contain literals.

Create in `src/content/` (copy **verbatim** from `structure §16`, `§5`, `§6`, `§2.7`):

- `site.ts` — `name`, `tagline`, `description`, `SHOW_LIVE_STATS = false`, `sections` registry (`structure §16.4`).
- `install.ts` — `installCommands` (`structure §16.1`) + `type PackageManager`.
- `facts.ts` — six facts (`structure §5`); each entry has `value`, `label`, and a `// verify:` source comment. Type: `readonly Fact[]`.
- `features.ts` — six features (`structure §6`): `index`, `title`, `description`, and a typed `visual` discriminator (`'routes' | 'flow' | 'lockout' | 'oauth' | 'limits' | 'audit'`) so Phase 6 renders each cell's chips from data.
- `trace.ts` — three trace rows (`structure §2.7`): `{ method, path, status, note }`.
- `hero.ts` — pill text, H1 lines (`['One router.', 'Complete authentication']`), subhead, CTA labels (`structure §2`).
- `src/lib/links.ts` — verbatim from `structure §16.5`.
- `src/lib/analytics.ts` — typed `track(event, props?)` with the event union from `structure §14`; **no-op implementation** (provider wiring is Part 2). Export `AnalyticsEvent` types now so components can call it today.

**Acceptance:** every content file is `as const`/`readonly` typed; no component imports anything hard-coded; `facts.ts` numbers match `structure §5`.
**Verify:** typecheck + lint. **Commit:** `feat(site): content layer and typed analytics stub`.

---

## Phase 3 — Motion foundation

**Goal:** one declarative reveal system (`design §9`). Build before any animated component.

1. **`src/lib/gsap.ts`** (client-only module): `import gsap`, `ScrollTrigger`, `useGSAP`; `gsap.registerPlugin(ScrollTrigger, useGSAP)` guarded by `typeof window !== 'undefined'`; re-export. This is the **only** place plugins are registered.
2. **`src/lib/motion.ts`** — export the tokens object from `design §9.2` and a `prefersReducedMotion()` helper.
3. **`src/components/motion/motion-provider.tsx`** (`"use client"`) — mounted once in `layout.tsx` (renders `null`):
   - On mount: if `<html>` lacks `motion-ok`, do nothing.
   - Wait for `document.fonts.ready`, then in `gsap.matchMedia()` (`(prefers-reduced-motion: no-preference)`):
     - `R2`: `ScrollTrigger.batch('[data-reveal]:not([data-reveal-manual])', …)` → `gsap.to(batch, { opacity: 1, y: 0, duration, ease, stagger, overwrite: true })`, `start: motion.start`, `once: true`. Clear inline transform props on complete.
     - `R3`: elements inside `[data-reveal-group]` are batched per group so each group staggers independently.
     - `R4`: `[data-rule]` → `scaleX: 1`, `duration.slow`, `ease.inOut`, one `ScrollTrigger` each (`once: true`).
   - **Safety net:** a 3000 ms timer; if initialization hasn't completed, remove `motion-ok` from `<html>`. Clear the timer on success.
   - Call `ScrollTrigger.refresh()` once after fonts are ready and on `load`.
   - Clean up via `useGSAP` / `ctx.revert()` on unmount.
4. Elements that have their **own** timeline (hero intro, trace) opt out with `data-reveal-manual` (they still start hidden via CSS when `motion-ok`, and their component animates them).
5. **`src/hooks/use-prefers-reduced-motion.ts`** — small client hook for components that branch.

**Acceptance (manual):** add a temporary `<div data-reveal>` far below the fold on the placeholder page → it fades up once when scrolled to; with DevTools "prefers-reduced-motion: reduce" it is visible immediately and no tweens run; with JS disabled it is visible. **Remove the temp element.**
**Verify:** typecheck/lint/build; no hydration warnings. **Commit:** `feat(site): motion foundation (reveal system, reduced-motion, safety net)`.

---

## Phase 4 — Shell & primitives

**Goal:** the split-screen frame and reusable building blocks (no section content yet).

1. **`components/site/logo.tsx`** — per `design §7.9` (mark + wordmark; `size` prop; `aria-label="cred-kit"`). Also create `src/app/icon.svg` from the mark (baked colors).
2. **`components/site/section-header.tsx`** (server) — per `design §7.8`; props `{ id, title, index, total }`; renders `<h2 id>`, the rule with `data-rule`, and the `aria-hidden` index. Section wrappers use `scroll-mt-12` (desktop) / `scroll-mt-[6.25rem]` (mobile: top bar 56px + chips 44px).
3. **`components/site/chip.tsx`** — per `design §7.2` (`variant: default | dashed | status`, optional `category`).
4. **`components/site/copy-button.tsx`** (`"use client"`) — per `design §7.7` incl. **M1**: clipboard + fallback, live region, tooltip, icon crossfade with GSAP (`design §9.4 M1`), `onCopy` callback prop for analytics.
5. **`components/site/code-block.tsx`** (server) — per `design §7.5`: filename strip, line numbers, HTML from `highlight()`, optional copy button (client child). Accepts `{ code, lang, filename, copy?: boolean }`.
6. **`components/site/shell.tsx`** — `structure §1`: grid shell, sticky pane (`lg:sticky lg:top-0 lg:h-svh`), right column wrapper (`max-w-[880px]`, paddings from `design §6`), mobile top bar, `border-x` beyond 1600px. Landmarks per `structure §1.3` (single `<main id="main">`).
7. **`app/page.tsx`** — compose `<Shell pane={<HeroPane/>}>` with the right-column sections; for now `HeroPane` can be a stub until Phase 5.

**Acceptance:** at ≥1024px the left pane stays fixed while the right column scrolls with the page scrollbar; at <1024px layout stacks with sticky top bar; no horizontal scroll at 360px; skip link works.
**Verify:** build; visually check 360/768/1024/1440/1920. **Commit:** `feat(site): split-screen shell and shared primitives`.

---

## Phase 5 — Hero pane + tab bar

**Goal:** `structure §2` and `§3`, with motion `R1`, `M6`, `M7`.

1. **`components/site/hero-pane.tsx`** (client wrapper around server-rendered markup where possible): contents per `structure §2.1–2.7`, copy from `content/hero.ts`.
   - H1: each line `<span class="block overflow-hidden"><span data-hero-line class="block">…</span></span>`.
   - Background motif per `design §5` (dot + radial mask), `aria-hidden`.
   - CTAs call `track('cta_click' | 'github_click', …)`. "Get started" smooth-scrolls to `#install-block` and moves focus to the active install tab.
   - Hide the trace when `[@media(max-height:720px)]`.
2. **`components/site/request-trace.tsx`** (`"use client"`) — `structure §2.7`; rows from `content/trace.ts`; status chips use status-chip variant; the Replay button re-runs the GSAP timeline (`M7`); caret via the CSS keyframe; visually hidden description sentence from `structure §2.7`. Rows render **visible** in markup; the timeline hides then reveals them only under `motion-ok`.
3. **`components/motion/hero-intro.tsx`** (`"use client"`) — implements **R1** per `design §9.4` (single timeline over `data-hero-intro` targets). Starts after fonts ready (≤400 ms wait). H1 uses the **translate mask** (no `opacity: 0`) per `design §9.6`. Total ≤ 1.2 s. Mark all hero elements `data-reveal-manual`.
4. **`components/site/tab-bar.tsx`** (`"use client"`) — `structure §3`:
   - Cells from `content/site.ts#sections` + the filled GitHub cell.
   - **Scroll-spy** with ScrollTrigger per section id (active when section top crosses 40% of viewport; handle both scroll directions). Initial state from `location.hash` if present.
   - **Indicator (M6):** a single absolutely positioned 1px `--brand` element animated with `x` + `scaleX` (transform origin `0 50%`, base width 1px) — **do not animate `width`**. Recompute on resize (`ResizeObserver`).
   - Click: native anchor + `history.replaceState`; CSS `scroll-behavior: smooth` only inside `@media (prefers-reduced-motion: no-preference)`.
   - Mobile (<1024px): chips row, `overflow-x-auto scrollbar-none`, active chip `scrollIntoView({ inline: 'center', block: 'nearest' })` (respect reduced motion → `behavior: 'auto'`).
   - Fire `section_view` once per section per session.

**Acceptance:** intro plays once (≈1.1 s) without layout shift; H1 is visible text in the SSR HTML; replay button works; scroll-spy highlights correctly while scrolling both directions and after clicking tabs; reduced motion → everything static, trace fully visible.
**Verify:** build; run Lighthouse on the production build (`pnpm --filter cred-site build` then `start`) and record LCP/CLS; if LCP regresses because of the intro, apply the CSS-keyframe fallback from `design §9.6` and note it. **Commit:** `feat(site): hero pane, request trace and scroll-spy tab bar`.

---

## Phase 6 — README, facts, features

**Goal:** `structure §4`, `§5`, `§6` with `M1`, `M2`, `M4`, `R3`.

1. **`components/site/install-tabs.tsx`** (`"use client"`) — shadcn Tabs (`pnpm`/`npm`/`yarn`), `id="install-block"`, per `structure §4.3`:
   - Command renders prefix token in `--brand`, rest foreground; mono; horizontally scrollable on overflow (never wrap).
   - **M2:** brand indicator slides (`x` + `scaleX`), command text crossfades 120 ms.
   - `CopyButton` copies the full active command; fires `track('install_copy', { pm, placement: 'readme' })`.
   - Persist the last-selected package manager in a module-level store/`useSyncExternalStore` (no `localStorage` required) so Part 2's final CTA can reuse it.
   - Footer meta line (dashed top border): `Node.js 22+ · ESM only · MongoDB`.
2. **`components/site/readme-section.tsx`** (server) — `SectionHeader` (`README`, 1/5), the intro paragraph (`structure §4.2`, key phrases in `<strong>` per `design §3`), `InstallTabs`, then `FactsStrip`. `id="readme"`, `data-reveal` on blocks.
3. **`components/site/facts-strip.tsx`** (server) — `structure §5`; label `IN THE REPO` right-aligned; 6 cells with 1px rules; 3×2 grid on mobile; `data-reveal-group`.
4. **`components/site/feature-grid.tsx`** (server) + **`feature-cell.tsx`** (`"use client"` only for the spotlight):
   - `gap-px bg-border` container, `bg-background` cells; responsive columns (`structure §6`).
   - Visual chip rows rendered from `visual` discriminators in `content/features.ts` (use `Chip`, Tabler icons `IconBrandGoogle`/`IconBrandGithub` for OAuth). All decorative visuals `aria-hidden`.
   - **M4** spotlight, gated by `gsap.matchMedia('(hover:hover) and (pointer:fine)')`; `gsap.quickTo` for `x`/`y`; border/index/chip hover states in CSS.
   - Cells are **not links** (no fake affordance).
5. **`components/site/features-section.tsx`** — `SectionHeader` (`Features`, 2/5), grid, `id="features"`.

**Acceptance:** command text never overflows the layout; switching tabs updates command + copy target; keyboard arrows switch tabs; copy announces "Copied"; feature grid hairlines are 1px with no doubled borders at any breakpoint; spotlight only on fine pointers; everything legible without JS.
**Verify:** build; keyboard-only pass; reduced-motion pass. **Commit:** `feat(site): readme install tabs, facts strip and feature grid`.

---

## Phase 7 — Integration & stubs

1. **7.1 `app/page.tsx`**: compose in order — `ReadmeSection` → `FeaturesSection` → stubs. Ensure only **one** `<h1>` exists.
2. **7.2** `TabBar` mounted inside the right column (sticky) for ≥1024px, in the mobile top area for <1024px.
3. **7.3** Add `scroll-margin-top` correctness: clicking each tab lands the section header just below the bar.
4. **7.4 Stubs for Part 2** — `components/site/part-two-stub.tsx`: renders `<section id={id}>` with `SectionHeader` (correct title/index) and one muted line `Built in part 2`. Used for `code`, `architecture`, `scope`. **Part 2 replaces these; leave a `// PART2:` comment at each use.**
5. **7.5** Remove any temporary code; run `pnpm exec prettier --write apps/site/src`.

---

## Verification (end of Part 1)

```
pnpm --filter cred-site typecheck
pnpm --filter cred-site lint
pnpm --filter cred-site build
pnpm turbo run build lint typecheck
```

Manual checklist:
- [ ] 360 / 390 / 768 / 1024 / 1280 / 1440 / 1920 px: no horizontal scroll, no overlap, nothing clipped.
- [ ] Desktop: left pane fixed, right column scrolls, tab bar sticky, indicator slides, hash updates.
- [ ] Hero: intro ≤ 1.2 s, no CLS, H1 present in the SSR HTML (view-source), trace replay works.
- [ ] Install tabs + copy work with mouse and keyboard; clipboard fallback works over `http://localhost` and non-secure contexts.
- [ ] Reduced motion: no tweens; JS disabled: all content visible.
- [ ] Contrast spot-check (DevTools) for `faint`, `muted-foreground` text; focus ring visible everywhere.
- [ ] No console errors/warnings; no hydration warnings.
- [ ] No Better Auth assets/copy anywhere (`prd §9`).

## Final commit & report

If any fix commits remain, make them separately. Then report in this format and **stop** — do not begin Part 2 until the owner confirms:

```
PART 1 REPORT
- Commits (hash + message):
- Implemented per spec (phase list):
- Deviations from spec (and why):
- Lighthouse (mobile, prod): Perf / A11y / BP / SEO · LCP · CLS · TBT
- First-load JS (gzipped):
- Known issues / TODOs for Part 2:
- Questions for the owner:
```
