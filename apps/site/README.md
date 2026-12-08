# cred-site

Marketing site for cred-kit. A single-page Next.js App Router app (Tailwind CSS v4, shadcn/ui,
GSAP) inside the repo's Turborepo as the private workspace package `cred-site`. It is a static
marketing page: no API routes, no database, no auth.

## Run

From the repository root:

```bash
pnpm install
pnpm --filter cred-site dev      # http://localhost:3100
pnpm --filter cred-site build
pnpm --filter cred-site start    # http://localhost:3100
pnpm --filter cred-site lint
pnpm --filter cred-site typecheck
```

The production server is the only one used for Lighthouse and audit runs. There is no test suite
for this app; correctness is checked with `build`, `lint`, `typecheck`, and the manual passes in
`prd.md §7`.

## Environment

Copy `.env.example` to `.env.local` and adjust:

| Variable                        | Purpose                                                                  |
| ------------------------------- | ------------------------------------------------------------------------ |
| `NEXT_PUBLIC_SITE_URL`          | Canonical origin for metadata, sitemap, robots and OG images             |
| `NEXT_PUBLIC_ANALYTICS`         | `none` (default), `plausible` or `google`; anything else is no-op        |
| `NEXT_PUBLIC_PLAUSIBLE_DOMAIN`  | Required only when `NEXT_PUBLIC_ANALYTICS=plausible`                     |
| `NEXT_PUBLIC_GA_MEASUREMENT_ID` | GA4 measurement ID (`G-…`), required when `NEXT_PUBLIC_ANALYTICS=google` |

`NEXT_PUBLIC_*` values are inlined at **build time**. To launch on the real domain, set
`NEXT_PUBLIC_SITE_URL=https://your-domain` in the hosting environment and rebuild/redeploy — every
canonical URL, OG/Twitter URL, `robots.txt` sitemap and `sitemap.xml` entry follows it. Until then,
`siteUrl` falls back to `http://localhost:3100`.

### Analytics

- `none` — no script, no cookies, no requests.
- `google` — GA4 via gtag.js. Needs `NEXT_PUBLIC_GA_MEASUREMENT_ID`. Scripts are injected in
  `<head>`; `track()` in `src/lib/analytics.ts` forwards every typed event with its props.
- `plausible` — loads `https://plausible.io/js/script.js` and forwards events to `window.plausible`.

No consent banner is implemented. GA4 sets `_ga` cookies, so a consent solution may be required
depending on where the site is launched (owner/legal decision).

## Layout

| Path                     | Contents                                                                                                                                           |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/app/`               | `layout.tsx`, `page.tsx`, `not-found.tsx`, and metadata routes (`robots.ts`, `sitemap.ts`, `icon.tsx`, `opengraph-image.tsx`, `twitter-image.tsx`) |
| `src/components/site/`   | Page sections and primitives; server components unless a browser API or animation needs a client boundary                                          |
| `src/components/motion/` | `MotionProvider` (reveal system) and `HeroIntro`                                                                                                   |
| `src/components/ui/`     | shadcn/ui primitives (`button`, `tabs`, `tooltip`)                                                                                                 |
| `src/content/`           | Every string and data table on the page                                                                                                            |
| `src/fonts/`             | Instrument Serif (wordmark) + its OFL licence                                                                                                      |
| `src/lib/`               | Analytics, links, clipboard, install store, Shiki highlighting, site URL, GSAP/motion helpers                                                      |

## Where to change things

- **Copy and data** — `src/content/*.ts`: `hero.ts`, `site.ts`, `features.ts`, `code.ts`,
  `architecture.ts`, `scope.ts`, `install.ts`, `adapters.ts`, `facts.ts`. No page copy belongs in a
  component.
- **External URLs** — `src/lib/links.ts` only. Do not inline URLs in components.
- **Metadata** — title/description in `src/content/site.ts`, consumed by `src/app/layout.tsx`.
  Canonical origin comes from `src/lib/site-url.ts` (`siteUrl`, `absoluteUrl`) and is shared with
  `robots.ts` and `sitemap.ts`.
- **Brand** — there is no logo mark. The wordmark `cred-kit` set in Instrument Serif **is** the
  logo: `src/components/site/logo.tsx` in the UI, `src/app/icon.tsx` for the favicon (the `c`
  glyph), and the header of `src/app/opengraph-image.tsx`. The font is self-hosted from
  `src/fonts/` (OFL, `OFL.txt`), loaded with `next/font/local` in the root layout.
- **OG / Twitter image** — `src/app/opengraph-image.tsx`; `twitter-image.tsx` re-exports it so both
  routes serve the same PNG. It reads Geist TTFs from `node_modules/geist` and Instrument Serif
  from `src/fonts/`.
- **Facts strip** — `src/content/facts.ts`, with a `verify:` comment above each value.
- **Analytics** — `src/lib/analytics.ts` (typed `track` + Plausible/GA4 providers) and the
  scripts in `src/app/layout.tsx`. Event names/props are mapped in `structure.md §14`.

## Motion architecture

- One `MotionProvider` owns all scroll reveals. Server components only add `data-reveal`,
  `data-reveal-group`, or `data-rule`; the provider batches them with `ScrollTrigger.batch`.
- Elements start hidden only when the inline script has added `.motion-ok`, which it skips for
  `prefers-reduced-motion: reduce`. Reduced motion, no JS, and the 3-second safety net all render
  everything visible.
- `HeroIntro` runs a small GSAP timeline after fonts are ready (≤ 400 ms wait). The hero subhead is
  deliberately **not** animated: it is the above-the-fold LCP element, so it paints immediately.
- `src/lib/motion.ts` holds the shared durations/eases; code tab and architecture animations read
  from it. `will-change` is not used.
- Shiki runs on the server only; highlighted HTML is passed into the client tab component as
  `ReactNode` panels.

## Verifying facts

Run these from the repository root before launch and update `src/content/facts.ts`/comments:

```bash
pnpm test                                              # test suites + file totals
git grep -n "app\.\(get\|post\|put\|patch\|delete\)" -- packages/express/src/router.ts
npm view @cred-kit/core version                        # repeat for express, mongo-storage, smtp
git grep -n -i -E "better.?auth|trusted by|testimonial|sha-256|all sessions|stars|downloads" -- apps/site/src
```

The page must not print package versions. Publish status belongs in the launch report, not the UI.

## Security and SEO

- Security headers are set in `next.config.ts` for all routes: `X-Content-Type-Options`,
  `Referrer-Policy`, `X-Frame-Options`, `Permissions-Policy`. Production also sends a
  `Content-Security-Policy`: `default-src 'self'`, `object-src 'none'`, `base-uri 'self'`,
  `frame-ancestors 'none'`, with explicit allowlists for GA4/Plausible. `script-src` includes
  `'unsafe-inline'` because the page is statically prerendered and ships inline scripts (motion
  bootstrap, JSON-LD, gtag init); a nonce/hash policy requires dynamic rendering and remains a
  follow-up. CSP is omitted in development so Turbopack HMR keeps working.
- `robots.ts` allows all crawlers and links the sitemap; `sitemap.ts` contains the single page.
  The root layout owns canonical/OG/Twitter metadata; the 404 page sets `noindex` via Next and a
  `null` canonical.
- Analytics defaults to the no-op provider, which makes zero network requests and sets no cookies.

## Known follow-ups / owner decisions

- Production domain (`NEXT_PUBLIC_SITE_URL`) and the GA4 measurement ID.
- GA4 consent banner if the launch jurisdiction requires opt-in cookies.
- Strict CSP with nonces/hashes (would need dynamic rendering).
- A real docs site; "Docs" currently links to the package README on GitHub.
- Performance: first-load JS is ~231 kB gzipped (target ~130 kB) and Lighthouse mobile TBT is above
  150 ms. The LCP element is the hero subhead; simulated Lighthouse adds a font-swap penalty on top
  of first paint. Track these as follow-ups rather than silently declaring the PRD numbers met.

## Specs

The product, structure, design, and phased build instructions live next to this README:

- `prd.md` — goals, constraints, content-integrity rules, owner questions
- `structure.md` — page structure, order, and verbatim copy
- `design.md` — tokens, typography, components, motion, accessibility
- `../../specs/02-building-second-part.md` — phases for the code/architecture/scope/CTA work
