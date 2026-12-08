# 02 — Building, Part 2 (Code, Architecture, Scope, Final CTA, SEO, Hardening)

> **Prerequisite:** `01-building-first-part.md` is complete, its report was accepted by the owner, and you are on branch `feat/site`.
> **This file defines tasks only.** Goals, structure and design live in `prd.md`, `structure.md`, `design.md` — follow the referenced sections exactly.

---

## Read first (in this order)

| File | Read |
|---|---|
| `prd.md` | §6, §7 (DoD), §8 (content integrity), §11 (open questions) |
| `structure.md` | §7, §8, §9, §10, §11, §12, §14, §15, §16 |
| `design.md` | §2.3, §4, §5, §7 (esp. 7.4–7.7), §8, §9 (esp. M1, M5, M8), §11, §12 |
| Repo | Part 1 code and its report (known issues / TODOs) |

## Scope of this part

Build the remaining sections (replacing every Part-1 stub), wire analytics, ship SEO, harden, audit, document. After this part the site is launch-ready **except for owner-supplied items** (domain, real logo, fact confirmation).

## How to work

Same rules as Part 1: phases in order · verify then commit per phase (`feat(site): …`) · server components by default · no literals in components · format only your files · `AGENTS.md` rules 1–9. Reuse Part 1 primitives (`SectionHeader`, `Chip`, `CodeBlock`, `CopyButton`, install store, `track`). Do not create parallel versions of them.

---

## Phase 1 — Mount it (`#code`) + Adapters strip

**Spec:** `structure §7`, `§8`; **motion:** `design §9.4 M1, M5`.

1. **`content/code.ts`** — six snippets + tab metadata from `structure §16.2`/`§16.3` (`id`, `label`, `filename`, `lang`, `description`, `code`).
2. **`components/site/code-section.tsx`** (server): `SectionHeader` (`Mount it`, 3/5, sub-line), highlights **all six snippets on the server** with `highlight()` and passes the resulting `ReactNode` panels into the client component below. `id="code"`. Replace the Part-1 stub.
3. **`components/site/code-tabs.tsx`** (`"use client"`): shadcn Tabs with `forceMount` panels so all six are in the DOM (inactive ones `hidden`). Layout per `structure §7`: bordered container; code panel left (~68%), vertical tab list + bottom-aligned description right (~32%); below `lg`, tab list is a horizontal scrollable row above the code.
   - Radix `orientation`: `vertical` ≥1024px, `horizontal` below — set from `matchMedia` in an effect (SSR default `horizontal`; no hydration mismatch).
   - **M5:** on change, GSAP timeline — outgoing panel opacity→0 (0.12s), swap, incoming opacity→1 + `y 4→0` (0.24s); description crossfades in sync; focus remains on the tab trigger; if reduced motion, switch instantly.
   - Active row marker: 2px left `--brand` border (`design §7.4`).
   - `CodeBlock` copy button copies the **active** snippet; fire `code_copy` `{tab}`; fire `code_tab_view` `{tab}` on user-initiated change only (not initial render).
4. **`components/site/adapters-strip.tsx`** (server): `structure §8` — mono header row (`ADAPTERS` / `WRITE YOUR OWN →` linking `links.writeAdapter`, `outbound_click` `{id:'write_adapter'}`), chip row (`mongo-storage`, `smtp`, `resend`, **dashed** `your adapter`), horizontal scroll with edge fade (`mask-image` linear gradient) only when overflowing. Content from `content/adapters.ts`.

**Acceptance:** six tabs work by mouse and arrow keys; inactive snippets are in the HTML source; no layout jump when switching (panel container has a stable height = tallest snippet, via CSS grid stacking, not JS measuring); copy copies the active snippet; reduced motion → instant swap.
**Verify:** typecheck/lint/build + keyboard pass. **Commit:** `feat(site): mount-it code tabs and adapters strip`.

---

## Phase 2 — Architecture diagram

**Spec:** `structure §9`; **motion:** `design §9.4 M8`.

1. **`content/architecture.ts`** — node definitions (`id`, `label`, `sublabel`, layer), edges, and the three guarantee rows (`structure §9`).
2. **`components/site/architecture-diagram.tsx`** (`"use client"` only for the animation): a single inline `<svg>` with `viewBox`, `width="100%"`, `role="img"`, `<title>` + `<desc>` describing the layering in plain text. Boxes: 1px `--border-strong` stroke, `--code` fill, radius 0; labels in Geist Mono (`@cred-kit/express` etc. at 12px) via SVG `<text>` using `currentColor`/CSS variables (no hard-coded hex). Connectors: 1px `--ring`, with `pathLength="1"` so `strokeDasharray: 1` / `strokeDashoffset` animations are length-independent.
   - Must remain legible at 360px: either scale the whole SVG down with a mobile-specific `viewBox`/layout (stack the two storage adapters vertically) or render a CSS-grid fallback below `sm`. Pick one; no horizontal scroll.
   - **M8:** boxes fade up in layer order (stagger 0.08), connectors draw (0.6s `power2.inOut`), triggered once by ScrollTrigger at `top 80%`. Static, fully drawn under reduced motion/no-JS (set initial dash styles **only** under `.motion-ok`).
3. **`components/site/architecture-section.tsx`** (server): `SectionHeader` (`Architecture`, 4/5), sub-line, diagram, then three guarantee rows (`IconCheck` + mono text), `data-reveal-group`. `id="architecture"`.

**Acceptance:** diagram is readable and correct (core sits between express and the two adapters; "Your Express app" on top); the three guarantees match `structure §9` verbatim; screen-reader text conveys the layering.
**Verify:** build + visual at 360/768/1440. **Commit:** `feat(site): architecture diagram`.

---

## Phase 3 — Scope & status + Docs bar

**Spec:** `structure §10`, `§11`; **components:** `design §7.2`, `§7.6`.

1. **`content/scope.ts`** — the two lists, status callout text, chip row (`structure §10`).
2. **`components/site/scope-section.tsx`** (server): `SectionHeader` (`Scope & status`, 5/5); two-column bordered comparison (stack <`md`), list icons `IconCheck` / `IconArrowRight` (`aria-hidden`); `Callout` (create `components/site/callout.tsx` per `design §7.6`, type `warn`) with the **Pre-1.0** notice; chip row. `id="scope"`. Replace the stub.
3. **`components/site/docs-bar.tsx`** (server + a tiny client link wrapper for tracking): bordered bar per `structure §11`; the mono outline button `VIEW ON GITHUB →` links `links.packageDocs`; fires `github_click` `{id:'docs_bar'}`.

**Acceptance:** the pre-1.0 notice is visible without scrolling horizontally on mobile; copy matches `structure §10` verbatim; no claims beyond it.
**Verify:** build. **Commit:** `feat(site): scope & status section and docs bar`.

---

## Phase 4 — Final CTA + pane footer

**Spec:** `structure §12`, `§2.8`; **motifs:** `design §5`.

1. **`components/site/final-cta.tsx`**: `id="install"`; centered; `.bg-grid` + `.mask-fade-radial` behind (absolute, `aria-hidden`, low opacity); H2 + sub (`structure §12`, `text-3xl tracking-tight`); install command pill reusing Part 1's `CommandLine` (extract it from `InstallTabs` into `components/site/command-line.tsx` if not already shared) bound to the **shared package-manager store** (default `pnpm`); primary **Copy install command** button triggers the same copy and fires `cta_click` `{id:'final_cta_copy'}` + `install_copy` `{pm, placement:'final_cta'}`; secondary outline **GitHub** (`github_click` `{id:'final_cta'}`).
2. **Live stats:** render nothing when `SHOW_LIVE_STATS === false` (the default). Do **not** implement fetching.
3. **Pane footer** (`structure §2.8`): verify it is complete — links `GitHub / npm / Security / License` from `links`, icon buttons, `github_click` `{id:'footer'}`, `npm_click` `{id:'footer'}`. Fix gaps from Part 1.
4. Update `app/page.tsx` order: README → Features → Code(+Adapters) → Architecture → Scope(+Docs bar) → Final CTA. **Delete `part-two-stub.tsx` and every `// PART2:` marker.**

**Acceptance:** copying from the final CTA copies the same command the install tabs show for the currently selected package manager; the page ends cleanly (no empty gap); no stubs remain (`git grep -n "PART2\|part-two-stub" -- apps/site` returns nothing).
**Verify:** typecheck/lint/build. **Commit:** `feat(site): final CTA and pane footer; remove part-two stubs`.

---

## Phase 5 — Analytics wiring

**Spec:** `structure §14`. **Default must remain a no-op with zero network requests.**

1. **`lib/analytics.ts`** — implement providers behind `NEXT_PUBLIC_ANALYTICS`:
   - `none` (default): `track` does nothing.
   - `plausible`: render `<Script src="https://plausible.io/js/script.js" data-domain={NEXT_PUBLIC_PLAUSIBLE_DOMAIN} strategy="afterInteractive" defer>` from the layout **only** when the env is set; `track` calls `window.plausible?.(name, { props })`.
   - `vercel`: **do not implement** unless the owner confirms (it adds `@vercel/analytics`). Ask in the report.
2. Audit that **every event** in `structure §14` fires from exactly the places listed. Create a small checklist table in your report (event → component → verified in dev via a temporary `console.debug` in the no-op, removed afterwards).
3. Ensure no analytics code runs during SSR and nothing blocks rendering.

**Acceptance:** with `NEXT_PUBLIC_ANALYTICS=none`, Network tab shows no third-party requests; with `plausible` and a dummy domain, the script tag appears and events call `window.plausible` (verify with a stub).
**Verify:** build both ways. **Commit:** `feat(site): privacy-friendly analytics abstraction`.

---

## Phase 6 — SEO & metadata

**Spec:** `structure §15`.

1. **`app/layout.tsx` metadata** via the Next `metadata` export: `metadataBase` from `NEXT_PUBLIC_SITE_URL`, title, description (`structure §15` verbatim), `alternates.canonical`, `openGraph`, `twitter` (`summary_large_image`), `robots`.
2. **`app/robots.ts`**, **`app/sitemap.ts`** (single URL).
3. **`app/opengraph-image.tsx`** (`next/og` `ImageResponse`, 1200×630, black background, H1 text, install command line in mono, placeholder mark). Fonts: **list `node_modules/geist` to find the actual font files** (do not guess paths); `ImageResponse` needs TTF/OTF/WOFF. If only formats it can't use exist, use the default sans and record it. `export const alt`, `size`, `contentType`.
4. **JSON-LD** (`SoftwareApplication`, `structure §15`) in `page.tsx` via a `<script type="application/ld+json">`; serialize with `JSON.stringify(...).replace(/</g, '\\u003c')`. No ratings/offers.
5. `app/icon.svg` exists from Part 1; add `app/not-found.tsx` (minimal, on-brand: logo + `Page not found` + link home).
6. Validate: view-source shows exactly one `<h1>`, title/description/canonical/OG tags, JSON-LD parses (`JSON.parse` in a quick script).

**Acceptance:** Lighthouse SEO 100 on the production build; OG route `/opengraph-image` returns a PNG.
**Verify:** build; fetch the OG route locally. **Commit:** `feat(site): metadata, OG image, robots, sitemap and JSON-LD`.

---

## Phase 7 — Hardening, audits and docs

1. **Security headers** in `next.config.ts` `headers()` for all routes: `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `X-Frame-Options: DENY`, `Permissions-Policy: camera=(), microphone=(), geolocation=()`. **Do not add a CSP** (inline script + JSON-LD + optional analytics need nonce/hash work); list it as a follow-up in the report.
2. **Content-accuracy audit (`prd §8`).** For every claim on the page, tick it against its source and record the source in your report:
   - Run `pnpm test` (repo root) → confirm 448 tests / 26 files, or update `facts.ts`.
   - Count routes in `packages/express/src/router.ts` → confirm 19.
   - Confirm `engines.node` (22), ESM-only exports, MIT `LICENSE` exists.
   - `npm view @cred-kit/express version` (and the other three) → report publish status; **do not** print versions on the page.
   - Run: `git grep -n -i -E "better.?auth|trusted by|testimonial|sha-256|all sessions|stars|downloads" -- apps/site/src` → every hit must be intentional (the `SHOW_LIVE_STATS` flag is allowed).
3. **Accessibility audit.** Keyboard-only run through the whole page (skip link → tab bar → tabs → copy buttons → links); screen-reader semantics check of tabs, trace and diagram (names/descriptions); contrast spot-checks per `design §12`; zoom 200% and 400% reflow; Lighthouse Accessibility = 100. Run axe if available **without adding a repo dependency** (`pnpm dlx @axe-core/cli` against the running production build); fix every violation.
4. **Performance audit** on the production build (`build` → `start`): Lighthouse mobile ≥ targets in `prd §7`; read **First Load JS** from the `next build` output (gzip) — target ≤ ~130 kB; confirm `gsap` core + ScrollTrigger + `@gsap/react` are the only animation code; confirm Shiki is **not** in the client bundle; confirm no `will-change` left permanently; confirm CLS ≈ 0 across a throttled reload. Fix regressions (e.g., dynamic-import the architecture animation, tighten `ScrollTrigger` usage).
5. **Resilience tests:** reduced-motion on; JS disabled (all content visible); clipboard denied (fallback or graceful message); slow 3G + CPU 4× throttle (no hidden content after 3 s safety net).
6. **Cleanup:** remove dead code and unused dependencies (check each dependency in `apps/site/package.json` against actual imports with `git grep`; do not add a tool for this); then `pnpm exec prettier --check apps/site`.
7. **Docs:** finalize `apps/site/README.md`: how to run, env vars, project layout, **where to change copy/links/facts** (`src/content/*`, `src/lib/links.ts`), motion architecture in 5 lines (`MotionProvider`, `data-reveal*`, safety net), how to verify facts, known follow-ups (CSP, real logo, domain, docs site).
8. **Repo checks:** `.changeset/config.json` still ignores `cred-site`; `pnpm exec changeset status` unaffected; `git status` clean except intended files; no secrets committed.

**Commit:** `chore(site): hardening, audits and docs`.

---

## Final verification (repo root)

```
pnpm install
pnpm turbo run build lint typecheck test
pnpm exec changeset status
pnpm exec prettier --check apps/site
```

Then the full DoD in `prd §7` — tick every box in your report. Visual check at 360 / 390 / 768 / 1024 / 1280 / 1440 / 1920 px (screenshots optional, but describe findings).

---

## Final report (required format)

```
PART 2 REPORT
- Commits (hash + message):
- Phase checklist (1–7): done / partial / skipped (+ why)
- Deviations from spec (and why):
- DoD checklist (prd §7): each item pass/fail, with measured numbers
  - Lighthouse (mobile, prod): Perf / A11y / BP / SEO · LCP · CLS · TBT
  - First-load JS (gzipped):
- Content-accuracy audit: claim → source table; items needing owner confirmation (prd §8)
- Analytics event audit table
- Owner decisions needed: domain · real logo · analytics provider (vercel?) · CSP follow-up · docs site
- Known issues / follow-ups:
```

**Stop after the report.** Do not deploy, push, or publish anything.