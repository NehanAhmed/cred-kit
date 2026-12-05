# Structure — cred-kit Website

> Defines **what exists, where it sits, what it says, and how it behaves** — section by section.
> Visual tokens, components and motion live in `design.md` (referenced as `design §N`). Goals live in `prd.md`.
> Section numbers below are stable; the build specs refer to them.

---

## 0. Page map

| § | Section | DOM id | Funnel stage | Tab | Built in |
|---|---|---|---|---|---|
| 1 | Global layout | — | — | — | 01 |
| 2 | Hero pane (left, fixed) | `hero` | Attention | — | 01 |
| 3 | Tab bar (right, sticky) | — | Navigation | — | 01 |
| 4 | README + install | `readme` | Interest → Action | README | 01 |
| 5 | Facts strip | (in `readme`) | Trust | — | 01 |
| 6 | Features | `features` | Desire | FEATURES | 01 |
| 7 | Mount it (code) | `code` | Proof | CODE | 02 |
| 8 | Adapters strip | (in `code`) | Proof / objection | — | 02 |
| 9 | Architecture | `architecture` | Objection | ARCHITECTURE | 02 |
| 10 | Scope & status | `scope` | Objection / honesty | SCOPE | 02 |
| 11 | Docs bar | (in `scope`) | Next step | — | 02 |
| 12 | Final CTA | `install` | Action | — | 02 |
| 13 | Responsive matrix | — | — | — | 01 + 02 |
| 14 | Conversion & analytics map | — | — | — | 02 |
| 15 | SEO & metadata | — | — | — | 02 |
| 16 | Content source (verbatim) | — | — | — | 01 + 02 |

Section numbering shown in headers (`01/05` …) counts **tab sections only**: README 01, FEATURES 02, CODE 03, ARCHITECTURE 04, SCOPE 05.

---

## 1. Global layout

### 1.1 Desktop (≥ 1024px) — split screen

```
┌──────────────────────────────┬──────────────────────────────────────────┐
│ HERO PANE  (fixed, 100svh)   │ TAB BAR (sticky, 48px)                   │
│  logo                        │ README  FEATURES  CODE  ARCHITECTURE  SCOPE │ GITHUB ↗
│                              ├──────────────────────────────────────────┤
│  pill                        │ README ───────────────────────── 01/05   │
│  H1 (2 lines)                │ paragraph                                │
│  subhead                     │ install tabs + command                   │
│  [Get started] [GitHub]      │ facts strip                              │
│                              │ Features ─────────────────────── 02/05   │
│  request trace (3 lines)     │ 3×2 grid                                 │
│                              │ Mount it ─────────────────────── 03/05   │
│  GitHub · npm · Security …   │ …                                        │
└──────────────────────────────┴──────────────────────────────────────────┘
```

- Shell: CSS grid `lg:grid-cols-[minmax(360px,40fr)_minmax(0,60fr)]`, `max-w-[1600px]`, centered; beyond 1600px the outer area is plain `--background` with `border-x border-border` on the shell.
- **Document scroll** (no nested scroll container). Left pane: `lg:sticky lg:top-0 lg:h-svh`. Right column flows normally. This keeps native scroll, keyboard behavior and ScrollTrigger defaults.
- Right column inner container: `max-w-[880px]`, horizontal padding `px-10`, left-aligned.
- Pane and column are separated by a 1px `--border` vertical rule.

### 1.2 Tablet & mobile (< 1024px) — stacked

1. **Top bar** (sticky, `h-14`): logo left, GitHub icon-button right.
2. **Hero block** (not 100svh; `py-16 px-6`): same content as §2, same order.
3. **Tab bar** (sticky, `top-14`, `h-11`): horizontally scrollable chips (`overflow-x-auto`, `scrollbar-none`), scroll-spy active state auto-scrolls the active chip into view.
4. Content sections, single column, `px-6` (`md:px-10`).

No hamburger/Sheet. The tab bar *is* the mobile navigation.

### 1.3 Landmarks & order (a11y)

`<a skip link>` → `<header>` (top bar on mobile / logo in pane) → `<main id="main">` containing hero pane `<section aria-labelledby="hero-title">` and the right column sections → `<footer>` is the pane footer (`role="contentinfo"` via `<footer>` inside `<main>`'s parent; keep one landmark).
DOM order = reading order = left pane first, then right column. Do not reorder with CSS `order`.

---

## 2. Hero pane (`#hero`)

Vertical stack, `flex h-full flex-col justify-between p-8 xl:p-10`:

| # | Element | Spec |
|---|---|---|
| 2.1 | **Logo** (top-left) | Placeholder mark + wordmark `cred-kit` (see `design §7.9`). Links to `#hero` / page top. |
| 2.2 | **Pill** | `Open source · MIT licensed` + `↗`, links to the GitHub repo (new tab, `rel="noopener noreferrer"`). Rounded-full chip, `design §7.2`. |
| 2.3 | **H1** | Two explicit lines (each in its own `<span class="block">` for the line-mask intro): **"One router."** / **"Complete authentication."** `design §3`. No trailing period on the second line. |
| 2.4 | **Subhead** | `Registration, verified email, rotating refresh tokens, OAuth, profiles and audit logs for Express 5 — on your MongoDB, through your mailer.` Max 2 lines at 40% pane width, `text-base text-muted-foreground`. |
| 2.5 | **CTAs** | Primary **Get started** (`#install-block` → smooth-scrolls to the install command in README; fires `cta_click` `{id:'hero_get_started'}`). Secondary outline **GitHub** with `IconBrandGithub` (external; fires `github_click` `{id:'hero'}`). |
| 2.6 | **Request trace** | A 3-line mono panel (illustrative; `aria-hidden="true"` + a visually hidden sentence). See §2.7. Hidden when viewport height < 720px (`[@media(max-height:720px)]:hidden`). |
| 2.7 | **Pane footer** | Left: `GitHub / npm / Security / License` (mono, 12px, `/` separators). Right: `IconBrandGithub` + `IconBrandNpm` icon buttons. No theme toggle (dark only). |

Background of pane: `--background` plus a subtle `.bg-dot` motif masked with a radial fade (`design §5`). No imagery, no 3D, no gradients.

### 2.7 Request trace (the hero visual)

Illustrates cred-kit's differentiator — refresh-token replay detection — as a tiny HTTP log. **Illustrative, not live.**

```
POST /api/auth/login      200   access + refresh cookies set
POST /api/auth/refresh    200   refresh token rotated
POST /api/auth/refresh    401   replay detected — token family revoked
```

- Layout per row: `method path` (foreground) · status chip (200 = `--success`, 401 = `--error`, chips tinted 10%) · note (muted).
- Frame: 1px `--border`, `--code` background, radius 0 (code-like surface, `design §4`), header strip with mono label `TRACE · ILLUSTRATIVE` and a **Replay** icon button (`IconRefresh`, `aria-label="Replay animation"`).
- Plays once on load after the headline settles; rows appear sequentially; a blinking caret follows the last row. Replay re-runs the sequence. Motion IDs `M7` in `design §9.4`.
- Accessible description (visually hidden): "Illustrative request log: a login succeeds with 200, a refresh rotates the token with 200, and replaying the old refresh token returns 401 and revokes the token family."

---

## 3. Tab bar

- Desktop: sticky at the top of the right column, `h-12`, full column width, 1px bottom `--border`.
- Cells: `README · FEATURES · CODE · ARCHITECTURE · SCOPE`, equal-width flex, mono uppercase 12px tracking-wider, 1px vertical separators, muted → foreground on hover, foreground when active.
- Far-right cell: filled `GITHUB ↗` (primary surface: `bg-primary text-primary-foreground`) — external link, fires `github_click` `{id:'tabbar'}`.
- **Active indicator:** 1px `--brand` line along the cell bottom; slides between cells (`M6`). Activation by scroll-spy (ScrollTrigger on section ids; a section is active when its top crosses 40% of the viewport) and by click.
- Click behavior: native anchor to `#id` with `scroll-margin-top` equal to the bar height; smooth scrolling via CSS `scroll-behavior: smooth` inside `@media (prefers-reduced-motion: no-preference)`. Update the URL hash with `history.replaceState` (no router navigation).
- Mobile: see §1.2.3; the GitHub cell becomes the last chip.

---

## 4. README + install (`#readme`)

Order inside the section:

1. **Section header** — `README ───── 01/05` (`design §7.8`).
2. **Intro paragraph** (`text-base`, key phrases `text-foreground`):
   > cred-kit is not an auth server. It's a set of packages you **mount inside your own Node.js app**: a framework-agnostic core that owns the rules, and an **Express 5 router** that exposes them over HTTP. You keep your **database**, your **mailer** and your **domain**.
3. **Install block** (`#install-block`) — bordered container:
   - Tabs: `pnpm` · `npm` · `yarn` (shadcn Tabs, line variant, `M2` indicator).
   - Body: one command line in mono, prefix token (`pnpm`/`npm`/`yarn`) in `--brand`, remaining text foreground, copy button right (`M1`). Commands in §16.1.
   - Footer line (mono 11px, muted, dashed top border): `Node.js 22+ · ESM only · MongoDB`.
   - Copy fires `install_copy` `{pm, placement:'readme'}`.
4. **Facts strip** (§5) directly below, separated by a hairline.

---

## 5. Facts strip

Replaces a "trusted by" logo row. Right-aligned mono label `IN THE REPO`, then a row of 6 stat chips separated by 1px rules; on mobile a 3×2 grid.

| Value | Label | Source (`facts.ts` comment) |
|---|---|---|
| `448` | tests | `pnpm test` totals (core 138, mongo-storage 187, smtp 77, express 46) |
| `4` | packages | `packages/{core,express,mongo-storage,smtp}` |
| `19` | routes | `packages/express/src/router.ts` |
| `ESM` | only | `engines`/exports in each `package.json` |
| `22+` | Node.js | `engines.node` |
| `MIT` | license | `LICENSE` |

Value: `font-mono text-lg text-foreground`; label: `text-xs text-muted-foreground`. Values count up? **No** — static (numbers must be instantly legible and trustworthy); they use the standard fade-up reveal only.

---

## 6. Features (`#features`)

Header: `Features ───── 02/05`.
Container: `grid gap-px border border-border bg-border` with cells `bg-background` (hairlines via gap trick). Columns: 1 (mobile) / 2 (`sm`) / 3 (`lg`). Six cells, each `p-5 min-h-[208px]`, flex column: **index** (mono, `--text-faint`) → **title** → **description** → (pushed to bottom) **visual chip row**.

| # | Title | Description | Visual (chips; all decorative → `aria-hidden`) |
|---|---|---|---|
| 01 | Verified-email signup | Single-use verification tokens, bcrypt-hashed passwords, and a rollback if the email can't be sent. | `POST /auth` · `201` · `email` |
| 02 | Rotating refresh tokens | Every refresh rotates the token. Replaying an old one revokes the whole token family. | `rotate` → `family` → `401` (arrow connectors) |
| 03 | Lockout without leaks | Five failed attempts lock the account for 15 minutes. Errors stay generic — no user enumeration. | `5×` · `15 min` · `Invalid Credentials` |
| 04 | Google and GitHub OAuth | Authorization-code flow on plain `fetch`. State-checked, verified-email account linking. No Passport. | Google icon · GitHub icon · dashed `+ yours` chip |
| 05 | CSRF and rate limits | Double-submit CSRF tokens and 12 tunable limiters, with a pluggable shared store. | `X-CSRF-Token` · `429` |
| 06 | Audit trail | Structured, fire-and-forget events for every auth action, with a paginated endpoint and 90-day retention. | `GET /profile/me/audit-logs` |

Interactions: cell hover spotlight (`M4`, fine pointers only), index turns `--brand` on hover, chips lift 1px. Entrance: grid fades up as a staggered batch (`R3`).
Do **not** add crosshair `+` marks at intersections (`design §1`).

---

## 7. Mount it (`#code`)

Header: `Mount it ───── 03/05`. Sub-line under header: `One config object. One router.`

Layout (desktop): two columns inside one bordered container — **left (≈ 68%)** code panel, **right (≈ 32%)** vertical tab list + description; mobile: tab list becomes a horizontal scrollable row **above** the code.

- **Code panel:** file-name strip (`index.ts`, `IconBrandTypescript` or generic file icon, mono 12px), line numbers (`--text-faint`, `select-none`), Shiki-highlighted code (`design §8`), radius 0, background `--code`. A **copy button** top-right (`M1`; fires `code_copy` `{tab}`).
- **Tab list (right):** mono uppercase 12px rows: `MOUNT · DATABASE · EMAIL · OAUTH · RATE LIMITS · GUARD`. Active row: foreground text, 2px left border `--brand`; inactive muted. Beneath the list, bottom-aligned, the **description** for the active tab (text in §16.3).
- **Behavior:** all six panels are **rendered on the server** and present in the DOM (hidden attribute for inactive) so search engines and screen readers see them. Switching = crossfade `M5` (out 0.12s, in 0.24s with 4px rise). Arrow keys move between tabs (Radix `Tabs`, vertical orientation on desktop). Fire `code_tab_view` `{tab}`.

---

## 8. Adapters strip

Directly below §7, inside `#code`. Header row (mono): `ADAPTERS` left, `WRITE YOUR OWN →` right (links to `CONTRIBUTING.md#writing-a-new-adapter` on GitHub; fires `outbound_click` `{id:'write_adapter'}`).
Chips (name + tiny category label, `design §7.2`): `mongo-storage` DATABASE · `smtp` EMAIL · `resend` EMAIL · **dashed** `your adapter` CUSTOM. Horizontal scroll with edge fade on overflow. Dashed border = "slot you fill" (`design §4`).

---

## 9. Architecture (`#architecture`)

Header: `Architecture ───── 04/05`. Sub-line: `Core owns the rules. Adapters own the edges.`

**Diagram** (inline SVG built in code, responsive, `role="img"` with `aria-label` + `<title>/<desc>`): four layered boxes, top to bottom, with connectors:

```
[ Your Express app ]
        │ app.use('/api', cred)
[ @cred-kit/express ]   router · cookies · CSRF · rate limits
        │
[ @cred-kit/core ]      services · token rules · validators
   │               │
[ @cred-kit/mongo-storage ]   [ @cred-kit/smtp ]
```

Below the diagram, three mono "guarantee" rows (check icon + text), from the core README:
- `core never reads process.env`
- `core never opens a database connection`
- `core never sets a cookie or applies a rate limit`

Motion: connectors draw in (stroke-dashoffset) once on enter, boxes fade up in layer order (`M8`). Static in reduced motion.

---

## 10. Scope & status (`#scope`)

Header: `Scope & status ───── 05/05`.

1. **Two-column comparison** (stacks on mobile), 1px bordered, each a list with `IconCheck` / `IconArrowRight` bullets:
   - **cred-kit handles** — Password hashing and verified email · Token issuance, rotation and replay detection · Cookies, CSRF and rate limiting · OAuth state and account linking · Audit events and profile endpoints
   - **You handle** — HTTPS and `trust proxy` · CORS and security headers · Secrets and database credentials · Your frontend and 404 handling · A shared rate-limit store when you run multiple instances
2. **Status callout** (warn style, dashed left stripe, radius 0; `design §7.6`): **Pre-1.0.** Public APIs may change between minor versions — pin your versions.
3. **Chip row:** `ESM only` · `Node.js 22+` · `Express 5` · `MongoDB (Mongoose 9)` · dashed `more adapters welcome`.

### 11. Docs bar (inside `#scope`)

Bordered bar, flex between: left **Read the package docs** (title) + `Configuration, routes, adapters and security notes live in each package README.` (muted); right outline button, mono uppercase: `VIEW ON GITHUB →` (fires `github_click` `{id:'docs_bar'}`).

---

## 12. Final CTA (`#install`)

Full right-column-width block, centered text, `.bg-grid` motif masked behind (`design §5`), `py-24`.

- H2 (`text-3xl tracking-tight`): **Install it. Mount it. Move on.**
- Sub: `Open source, MIT licensed, built for Express 5.`
- **Install command pill** (same component as §4, pm tabs hidden — uses the last-selected pm, default `pnpm`) with copy button; fires `install_copy` `{pm, placement:'final_cta'}`.
- Buttons: primary **Copy install command** (triggers same copy) + outline **GitHub**.
- **Stats line** (`★ stars · ↓ downloads/week`): **disabled by default** behind `SHOW_LIVE_STATS = false` in `src/content/site.ts`. Do not implement fetching in this project. Render nothing when false.

---

## 13. Responsive matrix

| Breakpoint | Layout changes |
|---|---|
| `< 640` | Single column; features 1-col; facts 3×2; code tab list is a horizontal row above code; hero trace shown; H1 `text-4xl`. |
| `640–1023` | Features 2-col; stacked layout; tab bar sticky chips; content `px-10`, max `640px` centered. |
| `≥ 1024` | Split screen; features 3-col; code two-column; tab bar in right column. |
| `≥ 1536` | H1 `text-[2.5rem]`; pane padding `p-10`. |
| `> 1600` | Shell centered with `border-x`. |
| Height `< 720` (desktop) | Hide request trace. |

Touch targets ≥ 44×44px on mobile. Never horizontal page scroll; only intentional scroll areas (tab chips, adapter chips, code blocks).

---

## 14. Conversion & analytics map

Abstraction: `track(event, props?)` in `src/lib/analytics.ts`. **No-op unless a provider is configured** (`NEXT_PUBLIC_ANALYTICS=plausible|vercel`). No cookies, no banner.

| Event | Props | Fired when |
|---|---|---|
| `install_copy` | `pm`, `placement: readme \| final_cta` | install command copied |
| `code_copy` | `tab` | code panel copied |
| `code_tab_view` | `tab` | code tab changed by user |
| `cta_click` | `id: hero_get_started \| final_cta_copy` | primary CTA activated |
| `github_click` | `id: hero \| pill \| tabbar \| docs_bar \| final_cta \| footer` | GitHub link clicked |
| `npm_click` | `id: footer` | npm link clicked |
| `outbound_click` | `id` | any other external link |
| `section_view` | `id` | section first becomes active (once per session) |

---

## 15. SEO & metadata

- `<html lang="en">`, `viewport`, `theme-color: #000000`, `color-scheme: dark`.
- **Title:** `cred-kit — Drop-in authentication for Express`
- **Description (≤ 160):** `Framework-agnostic auth core with an Express 5 router: verified-email signup, rotating refresh tokens, OAuth, CSRF, rate limits and audit logs. Open source, MIT.`
- Canonical from `NEXT_PUBLIC_SITE_URL` (default `http://localhost:3100`); `robots.ts`, `sitemap.ts` (single URL); Open Graph + Twitter `summary_large_image`.
- **OG image:** generated with `next/og` (`opengraph-image.tsx`), 1200×630, black background, H1 text, install command line, placeholder mark. Fonts loaded from the local `geist` package.
- **JSON-LD** (`SoftwareApplication`): `name`, `applicationCategory: DeveloperApplication`, `operatingSystem: Node.js`, `license: MIT`, `codeRepository`, `programmingLanguage: TypeScript`. No `aggregateRating`, no `offers` price claims.
- Favicon: `icon.svg` (placeholder mark).
- Heading hierarchy: one `<h1>` (hero); each section header is an `<h2>`; feature/card titles `<h3>`.

---

## 16. Content source (verbatim) → `src/content/*`

### 16.1 `install.ts`

```ts
export const installCommands = {
  pnpm: 'pnpm add @cred-kit/express express cookie-parser express-rate-limit mongoose nodemailer',
  npm: 'npm install @cred-kit/express express cookie-parser express-rate-limit mongoose nodemailer',
  yarn: 'yarn add @cred-kit/express express cookie-parser express-rate-limit mongoose nodemailer'
} as const;
```

### 16.2 `code.ts` — snippets (language `ts`)

**mount** (`index.ts`)

```ts
import express from 'express';
import { credExpress } from '@cred-kit/express';

const app = express();
app.set('trust proxy', 1);

const cred = await credExpress({
  database: { uri: process.env.MONGO_URI! },
  email: {
    EMAIL_FROM: 'no-reply@example.com',
    BACKEND_URL: 'https://api.example.com',
    SMTP_HOST: process.env.SMTP_HOST!
  },
  jwtSecret: process.env.JWT_SECRET!, // 32+ characters
  clientUrl: 'https://app.example.com',
  backendUrl: 'https://api.example.com'
});

app.use('/api', cred);
app.listen(3000);
```

**database** (`database.ts`)

```ts
// 1. Let cred-kit connect
database: { uri: process.env.MONGO_URI! }

// 2. Reuse your Mongoose connection
database: { connection: mongoose.connection }

// 3. Bring your own adapters
database: { user, refreshToken, audit }
```

**email** (`email.ts`)

```ts
// SMTP
email: {
  EMAIL_FROM: 'no-reply@example.com',
  BACKEND_URL: 'https://api.example.com',
  SMTP_HOST: 'smtp.example.com',
  SMTP_PORT: 587,
  SMTP_USER: process.env.SMTP_USER,
  SMTP_PASS: process.env.SMTP_PASS
}

// Resend
email: {
  EMAIL_FROM: 'no-reply@example.com',
  BACKEND_URL: 'https://api.example.com',
  RESEND_API_KEY: process.env.RESEND_API_KEY!
}
```

**oauth** (`oauth.ts`)

```ts
oauth: {
  google: {
    clientId: process.env.GOOGLE_OAUTH_CLIENT_ID!,
    clientSecret: process.env.GOOGLE_OAUTH_CLIENT_SECRET!
  },
  github: {
    clientId: process.env.GITHUB_OAUTH_CLIENT_ID!,
    clientSecret: process.env.GITHUB_OAUTH_CLIENT_SECRET!
  }
}
```

**rate limits** (`rate-limits.ts`)

```ts
rateLimits: {
  login: { max: 10, windowMs: 10 * 60 * 1000 },
  register: { message: 'Registration is temporarily limited.' }
},
// Share counters across instances (any express-rate-limit Store)
rateLimitStoreFactory: (keyPrefix) => createStore(keyPrefix)
```

**guard** (`guard.ts`)

```ts
import { createAuthGuard } from '@cred-kit/express';

app.get('/dashboard', createAuthGuard({ jwtSecret: process.env.JWT_SECRET! }), (req, res) => {
  res.json({ id: req.user!.id });
});
```

### 16.3 Tab descriptions

| Tab | Label | Description |
|---|---|---|
| mount | MOUNT | One config object, one router. Mount it at the same path as `basePath`. |
| database | DATABASE | Let cred-kit connect, reuse your Mongoose connection, or plug in your own adapters. |
| email | EMAIL | SMTP through Nodemailer, or Resend over HTTPS. Switch by changing config. |
| oauth | OAUTH | Set a client ID and secret. Callback URLs derive from your backend URL. |
| rate-limits | RATE LIMITS | Override any of the 12 limiters, or share counters across instances with a store. |
| guard | GUARD | Protect your own routes with the same access-token check the router uses. |

### 16.4 `facts.ts`, `features.ts`, `trace.ts`, `site.ts`

Implement from §5, §6, §2.7. `site.ts` holds `name`, `tagline`, `description`, `SHOW_LIVE_STATS = false`, and the section registry:

```ts
export const sections = [
  { id: 'readme', label: 'README' },
  { id: 'features', label: 'FEATURES' },
  { id: 'code', label: 'CODE' },
  { id: 'architecture', label: 'ARCHITECTURE' },
  { id: 'scope', label: 'SCOPE' }
] as const;
```

### 16.5 `lib/links.ts` (do not invent others)

```ts
export const links = {
  repo: 'https://github.com/NehanAhmed/cred-kit',
  npm: 'https://www.npmjs.com/package/@cred-kit/express',
  security: 'https://github.com/NehanAhmed/cred-kit/security/policy',
  license: 'https://github.com/NehanAhmed/cred-kit/blob/main/LICENSE',
  writeAdapter: 'https://github.com/NehanAhmed/cred-kit/blob/main/CONTRIBUTING.md#writing-a-new-adapter',
  packageDocs: 'https://github.com/NehanAhmed/cred-kit/tree/main/packages/express#readme'
} as const;
```
