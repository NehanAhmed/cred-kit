# Design System — cred-kit

> The single source of truth for **tokens, typography, components, motion and voice** of the cred-kit website.
> Layout, content and section order live in `structure.md`. Goals live in `prd.md`.
> Dark only. Shadcn-compatible semantic tokens. Tailwind v4 (CSS-first). Fonts: **Geist** + **Geist Mono**.

**Character:** precise, quiet, editorial. Minimal radii, hairline borders, mono for metadata, almost no color. The design must feel *engineered*, never decorative.

---

## 1. Principles & intentional differences

1. **Contrast by value, not hue.** Hierarchy comes from near-white vs. stone grays on black.
2. **Hairlines over surfaces.** 1px borders structure the page; shadows are rare; cards stay flat.
3. **Mono for metadata.** Labels, indices, chips, tabs, status — Geist Mono, uppercase where it's a label.
4. **Dashed = a slot you fill.** Dashed borders mean "extension point" (your adapter, more adapters).
5. **One accent, rarely.** `--brand` appears in ≤ 6 places (see §2.3).
6. **Motion explains, never decorates** (§9).

### Deliberate differences from the visual reference (must be preserved)

| Area | Reference | cred-kit |
|---|---|---|
| Accent | none | **`--brand` olive-lime**, strictly limited (§2.3) |
| Base radius | 0.2rem | **0.25rem** |
| Section header | `Title ——— rule` | `Title ——— rule ——— 0N/05` (mono section index on the right) |
| Headings | period-terminated ("Works with your stack.") | **No trailing periods** on titles |
| Grid/intersection decoration | crosshair `+` marks | **None.** Plain 1px grid via the `gap-px` trick |
| Hero visual | 3D noisy glyph | **Request trace panel** (own, informational) |
| Navigation | README/DOCS/PRODUCTS tab bar | Scroll-spy section tabs + indicator in `--brand` |
| Secondary-button chrome | dashed crosshair frame | Plain outline button |
| Logo | pixel-block mark, uppercase wordmark | Own bracket mark + lowercase mono wordmark (§7.9) |
| Information contrast | dim decorative text | Informational text ≥ 4.5:1 via `--text-faint` (§2.2) |

Never use the reference's logo, wordmark, copy or imagery.

---

## 2. Color

### 2.1 Semantic tokens (`src/app/globals.css`)

```css
@import "tailwindcss";
@import "tw-animate-css";

@custom-variant dark (&:is(.dark *)); /* kept for shadcn compatibility; site is dark-only */

:root {
  color-scheme: dark;

  /* Surfaces */
  --background: #000000;
  --foreground: #FAFAF9;
  --card: #000000;
  --card-foreground: #FAFAF9;
  --popover: #0C0A09;
  --popover-foreground: #FAFAF9;
  --code: #0C0A09;                 /* code & trace surfaces (derived) */

  /* Actions */
  --primary: #FAFAF9;
  --primary-foreground: #1C1917;
  --secondary: #292524;
  --secondary-foreground: #FAFAF9;
  --accent: #292524;               /* shadcn hover surface (not the brand accent) */
  --accent-foreground: #FAFAF9;
  --destructive: #82181A;          /* fill only; never as text on black */

  /* Text */
  --muted: #292524;
  --muted-foreground: #A6A09B;     /* body/secondary text  (≈ 8.6:1 on #000) */
  --text-faint: #8A837D;           /* indices, labels that carry meaning (≈ 5.6:1) */

  /* Lines & focus */
  --border: #292524;               /* passive hairlines */
  --border-strong: #44403C;        /* interactive outlines, hover borders */
  --input: #292524;
  --ring: #79716B;                 /* focus ring, decoration only */

  /* Brand accent (cred-kit) */
  --brand: #C2CB6E;
  --brand-foreground: #1C1917;
  --brand-muted: rgb(194 203 110 / 0.14);

  /* Callout accents */
  --info: #2B7FFF;
  --warn: #FF6900;
  --error: #FB2C36;
  --success: #00C950;

  /* Radius */
  --radius: 0.25rem;

  /* Shadows (derived; used only on interactive/floating elements) */
  --shadow-xs: 0 1px 2px 0 rgb(0 0 0 / 0.6);
  --shadow-sm: 0 1px 3px 0 rgb(0 0 0 / 0.6), 0 1px 2px -1px rgb(0 0 0 / 0.6);
  --shadow-md: 0 4px 8px -2px rgb(0 0 0 / 0.7), 0 2px 4px -2px rgb(0 0 0 / 0.6);
  --shadow-lg: 0 10px 20px -4px rgb(0 0 0 / 0.75), 0 4px 8px -4px rgb(0 0 0 / 0.6);
  --shadow-xl: 0 20px 40px -8px rgb(0 0 0 / 0.8), 0 8px 16px -6px rgb(0 0 0 / 0.6);
}

@theme inline {
  --color-background: var(--background);
  --color-foreground: var(--foreground);
  --color-card: var(--card);
  --color-card-foreground: var(--card-foreground);
  --color-popover: var(--popover);
  --color-popover-foreground: var(--popover-foreground);
  --color-code: var(--code);
  --color-primary: var(--primary);
  --color-primary-foreground: var(--primary-foreground);
  --color-secondary: var(--secondary);
  --color-secondary-foreground: var(--secondary-foreground);
  --color-accent: var(--accent);
  --color-accent-foreground: var(--accent-foreground);
  --color-destructive: var(--destructive);
  --color-muted: var(--muted);
  --color-muted-foreground: var(--muted-foreground);
  --color-faint: var(--text-faint);
  --color-border: var(--border);
  --color-border-strong: var(--border-strong);
  --color-input: var(--input);
  --color-ring: var(--ring);
  --color-brand: var(--brand);
  --color-brand-foreground: var(--brand-foreground);
  --color-brand-muted: var(--brand-muted);
  --color-info: var(--info);
  --color-warn: var(--warn);
  --color-error: var(--error);
  --color-success: var(--success);

  --font-sans: var(--font-geist-sans), ui-sans-serif, system-ui, sans-serif;
  --font-mono: var(--font-geist-mono), ui-monospace, "SF Mono", Menlo, monospace;

  --radius-sm: calc(var(--radius) - 2px);
  --radius-md: calc(var(--radius) - 1px);
  --radius-lg: var(--radius);
  --radius-xl: calc(var(--radius) + 4px);

  --shadow-xs: var(--shadow-xs);
  --shadow-sm: var(--shadow-sm);
  --shadow-md: var(--shadow-md);
  --shadow-lg: var(--shadow-lg);
  --shadow-xl: var(--shadow-xl);
}

@layer base {
  * { @apply border-border outline-ring/50; }
  html { scroll-padding-top: 3rem; }
  body { @apply bg-background text-foreground antialiased; font-family: var(--font-sans); }
  ::selection { background: var(--brand); color: var(--brand-foreground); }
}
```

### 2.2 Palette summary & usage

The real palette is six values: `#000000`, `#292524`, `#79716B`, `#A6A09B`, `#FAFAF9`, `#1C1917` — every other token is an alias or derived.

| Token | Use |
|---|---|
| `background` / `card` | Page, flat cards |
| `foreground` | Headings, active text, key phrases |
| `muted-foreground` | Body copy, descriptions |
| `faint` (`#8A837D`) | Indices, mono labels, placeholders **that carry meaning** (≥ 4.5:1) |
| `ring` (`#79716B`) | Focus ring and purely decorative marks only (≈ 4.4:1 — not for text) |
| `border` | Passive hairlines, dividers, grid |
| `border-strong` | Outline buttons, hover borders, tab separators on hover |
| `primary` | The single filled-light CTA surface |
| `destructive` | Button fill only; error **text** uses `error` |
| `code` | Code block, trace panel background |

### 2.3 Where `--brand` may appear (exhaustive)

1. Tab-bar scroll-spy indicator (§7.4)
2. Install-tab indicator + the package-manager token in the command (§7.4, structure §4)
3. Active row marker (2px left border) in the code tab list (structure §7)
4. Feature index numeral on cell hover (structure §6)
5. Blinking caret in the request trace (structure §2.7)
6. Text selection background (§2.1) and function names in syntax theme (§8)

Anything else with `--brand` is a bug. The primary CTA stays near-white.

---

## 3. Typography

Fonts via the `geist` package (`geist/font/sans`, `geist/font/mono`) assigned to `--font-geist-sans` / `--font-geist-mono` on `<html>`. No runtime font fetch.

| Role | Classes | Notes |
|---|---|---|
| H1 (hero) | `text-4xl font-normal tracking-tight leading-[1.1] 2xl:text-[2.5rem]` | Regular weight, tight tracking |
| H2 (section) | `text-xl font-medium tracking-tight` | `text-3xl` for the final CTA |
| H3 / card title | `text-sm font-medium text-foreground` | |
| Lead paragraph | `text-base leading-7 text-muted-foreground` with `<strong class="font-medium text-foreground">` for key phrases | |
| Body | `text-sm leading-6 text-muted-foreground` | |
| Label (mono) | `font-mono text-[11px] uppercase tracking-wider text-faint` | Tabs/nav use `text-xs` |
| Code | `font-mono text-[13px] leading-6` | |
| Chip | `font-mono text-[11px] leading-none` | |
| Stat value | `font-mono text-lg text-foreground` | |

Rules: sentence case everywhere except mono labels; no trailing periods on titles; max line length for paragraphs ≈ 65ch; never use font weights above 500.

---

## 4. Radius, borders, shadows

- **Base radius `0.25rem`.** Scale: `sm` = base−2px, `md` = base−1px, `lg` (default) = base, `xl` = base+4px.
- **Radius 0 ("sharp")** for code blocks, trace panel, callouts, the features grid, adapters strip, install block frame. Everything that reads as a *document surface* is square.
- **Pills** (`rounded-full`) only for the hero pill.
- **Borders:** 1px solid `--border`. Dashed borders (`border-dashed`) for extension slots and the footers of cards. Interactive outlines use `--border-strong`; hover raises to `--ring`.
- **Shadows:** `shadow-xs/sm` on primary buttons only; popovers/tooltips `shadow-md`. Code blocks, cards, sections: **no shadow**.

---

## 5. Motifs

```css
@layer utilities {
  .bg-grid {
    background-image:
      linear-gradient(to right, color-mix(in oklab, var(--border) 60%, transparent) 1px, transparent 1px),
      linear-gradient(to bottom, color-mix(in oklab, var(--border) 60%, transparent) 1px, transparent 1px);
    background-size: 32px 32px;
  }
  .bg-grid-small {
    background-image:
      linear-gradient(to right, color-mix(in oklab, var(--border) 40%, transparent) 1px, transparent 1px),
      linear-gradient(to bottom, color-mix(in oklab, var(--border) 40%, transparent) 1px, transparent 1px);
    background-size: 8px 8px;
  }
  .bg-dot {
    background-image: radial-gradient(circle, var(--border-strong) 1px, transparent 1px);
    background-size: 16px 16px;
  }
  .mask-fade-radial {
    mask-image: radial-gradient(ellipse at center, #000 30%, transparent 75%);
  }
  .mask-fade-y {
    mask-image: linear-gradient(to bottom, #000 60%, transparent);
  }
  .scrollbar-none { scrollbar-width: none; }
  .scrollbar-none::-webkit-scrollbar { display: none; }
}
```

Usage: hero pane → `.bg-dot` + `.mask-fade-radial` at ~60% opacity; final CTA → `.bg-grid` + `.mask-fade-radial`. Nowhere else. Motifs never sit under body text at full strength.

---

## 6. Layout metrics

| Token | Value |
|---|---|
| Shell max width | `1600px` |
| Pane / column ratio | `minmax(360px,40fr) / minmax(0,60fr)` |
| Right column content max width | `880px` |
| Right column padding | `px-6` mobile · `md:px-10` |
| Pane padding | `p-8` · `xl:p-10` |
| Tab bar height | `h-12` desktop · `h-11` mobile chips · top bar `h-14` |
| Section vertical rhythm | `py-16` (mobile) · `md:py-20`; sections separated by `border-t` |
| Header → content gap | `mb-6` |
| Feature cell | `p-5`, `min-h-[208px]` |
| Spacing unit | 4px Tailwind default; prefer multiples of 8 for block gaps |

---

## 7. Components

Shadcn components (`button`, `tabs`, `badge`, `tooltip`, `separator`) are **restyled to these tokens** in `src/components/ui/*`; site-specific components live in `src/components/site/*`.

### 7.1 Button

Six variants × four sizes (`class-variance-authority`):

| Variant | Style |
|---|---|
| `default` | `bg-primary text-primary-foreground hover:bg-primary/90 shadow-xs` |
| `secondary` | `bg-secondary text-secondary-foreground hover:bg-secondary/80` |
| `outline` | `border border-border-strong bg-transparent text-foreground hover:bg-accent hover:border-ring` |
| `ghost` | `text-foreground hover:bg-accent` |
| `link` | `text-foreground underline-offset-4 hover:underline` |
| `destructive` | `bg-destructive text-foreground hover:bg-destructive/90` (unused on page) |

| Size | Style |
|---|---|
| `sm` | `h-8 px-3 text-xs` |
| `default` | `h-9 px-4 text-sm` |
| `lg` | `h-10 px-6 text-sm` |
| `icon` | `size-9` |

Common: `rounded-lg font-medium transition-[background-color,border-color,color,transform] duration-150`, `active:scale-[0.98]`, focus `focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background`. **Mono variant** (docs bar, tab-bar GitHub cell): add `font-mono text-xs uppercase tracking-wider`. Trailing arrow icons (`IconArrowRight`, `IconArrowUpRight`) nudge `translate-x-0.5` on hover (`M3`).

### 7.2 Chips, badge, pill

- **Chip** (mono tag): `inline-flex items-center gap-1 border border-border px-1.5 py-1 font-mono text-[11px] text-muted-foreground rounded-sm`. Optional **category label** after the name: `text-[9px] uppercase tracking-wider text-faint`.
- **Dashed chip** (extension slot): `border-dashed text-faint`.
- **Status chip:** same shape; color tint `bg-{success|error|warn|info}/10 text-{…} border-{…}/30`.
- **Badge** (shadcn): `default` (primary), `secondary`, `destructive`, `outline`.
- **Hero pill:** `rounded-full bg-secondary px-3 py-1.5 text-sm text-foreground` with leading icon and trailing `↗`; hover `bg-secondary/70`.

### 7.3 Card

Flat: `border border-border bg-card`, no shadow, radius 0 for grid cells. Optional footer with `border-t border-dashed border-border` carrying mono meta.

### 7.4 Tabs

All tabs are shadcn/Radix Tabs (roles, arrow keys, `aria-selected` built in).
- **Line variant:** mono `text-xs uppercase tracking-wider`, `text-muted-foreground hover:text-foreground data-[state=active]:text-foreground`, no background. Indicator is a separate 1px element (`--brand`) moved by GSAP (`M2`/`M6`) — not a CSS border — so it slides.
- **Install tabs:** non-uppercase sentence-case labels (`pnpm`, `npm`, `yarn`), `text-sm`.
- **Code tab list (vertical):** rows `px-4 py-3`, active row `border-l-2 border-brand text-foreground`, inactive `border-l-2 border-transparent text-muted-foreground`.
- **Tab bar:** equal-width cells with 1px separators; final cell is the filled GitHub link.

### 7.5 Code block

`bg-code border border-border rounded-none`; header strip (`h-9`, `border-b`, mono 12px filename in `text-faint`); body `p-4 overflow-x-auto`; line numbers `text-faint select-none w-8`. No shadow, no rounded corners, no fade-truncation. Copy button top-right (§7.7). Highlighted by Shiki on the server with the theme in §8.

### 7.6 Callout & alert

`border-l-2 border-dashed pl-4 py-3 rounded-none bg-{color}/5`, left stripe color = type (`info`, `warn`, `error`, `success`). Title `text-sm font-medium` in foreground; body `text-sm text-muted-foreground`. The pre-1.0 notice uses `warn`.
Alert (shadcn-style) variants `default` and `destructive` exist for completeness; the page uses callouts only.

### 7.7 Copy button (`M1`)

Icon button (`size-8`, `ghost`). States: idle `IconCopy` → copied `IconCheck` (icon crossfade + 0.8→1 scale, 180ms) for 1.6s, then back. Visually hidden `aria-live="polite"` region announces "Copied". Tooltip "Copy" / "Copied". Uses `navigator.clipboard.writeText` with a hidden-textarea fallback. Must be focusable and have an `aria-label`.

### 7.8 Section header

```
Features ──────────────────────────── 02/05
```
`flex items-center gap-4`: `<h2>` (§3 H2) · `<span data-rule class="h-px flex-1 bg-border">` (rule draws in, `R4`) · `<span>` mono 11px `text-faint tabular-nums`. The index is `aria-hidden`.

### 7.9 Logo (placeholder — replace when a real brand mark exists)

- **Mark:** 24×24 SVG, two square brackets with a center dot, `stroke="currentColor"`, `stroke-width="2"`, `stroke-linecap="square"`:
  `<path d="M8 4H4v16h4M16 4h4v16h-4"/><circle cx="12" cy="12" r="2" fill="currentColor" stroke="none"/>`
- **Wordmark:** `cred-kit` in Geist Mono, 15px, `tracking-tight`, lowercase, no trailing dot. Mark + wordmark gap `8px`. Minimum mark size 24px.
- Same SVG (colors baked in) is `src/app/icon.svg` and used in the OG image.

### 7.10 Inputs

Not used on the page. If ever added: `h-9 border border-input bg-transparent px-3 text-sm rounded-lg`, focus `ring-2 ring-ring`; because `#292524` on black is only ≈ 1.4:1, **a visible focus ring is mandatory**.

---

## 8. Syntax theme (Shiki, custom `cred-dark`)

Defined in `src/lib/shiki.ts`, dark only, transparent background (the block supplies `--code`):

| Scope | Color |
|---|---|
| default / variable | `#FAFAF9` |
| comment | `#8A837D` (italic off) |
| keyword (`import`, `const`, `await`, `from`) | `#F0A5B3` |
| function / call | `#C2CB6E` (brand) |
| string | `#A5C8FF` |
| number / boolean / constant | `#F5B97A` |
| property / object key | `#D6D3D1` |
| type / class | `#E7D3A8` |
| punctuation / operator | `#A6A09B` |
| `process.env` members | `#A5C8FF` |

Line height 24px; tab size 2; no line highlighting; language `ts`.

---

## 9. Motion system (GSAP)

### 9.1 Principles

1. **Explain, don't decorate.** Every animation either reveals structure, confirms an action, or guides attention.
2. **Small, fast, quiet.** Distances ≤ 24px, durations ≤ 0.9s, intro total ≤ 1.2s.
3. **Transform + opacity (+ clip/translate masks) only.** Never animate layout properties (`width`, `height`, `top`, `margin`).
4. **Once.** Scroll reveals play once per element. No scrub, no pinning, no parallax.
5. **CSS for state, GSAP for sequence.** Hover/focus color and border changes: CSS transitions ≤ 180ms. GSAP: intro, scroll reveals, indicators, spotlight, code crossfade, diagram draw, trace.
6. **Progressive enhancement.** Content is visible without JS. Hidden-until-revealed states only exist under `.motion-ok` (§9.3).
7. **No scroll hijacking.** No Lenis, no custom wheel handling.

### 9.2 Tokens (`src/lib/motion.ts`)

```ts
export const motion = {
  duration: { fast: 0.18, base: 0.45, slow: 0.7, hero: 0.9 },
  ease: { out: 'power3.out', inOut: 'power2.inOut', expo: 'expo.out' },
  stagger: { tight: 0.04, base: 0.07 },
  distance: { sm: 8, md: 16, lg: 24 },
  start: 'top 88%'
} as const;
```

### 9.3 Reveal architecture

- Inline script in `<head>` adds `motion-ok` to `<html>` **only** when `prefers-reduced-motion` is not `reduce`. `<html>` uses `suppressHydrationWarning`.
- CSS (global):

```css
.motion-ok [data-reveal] { opacity: 0; transform: translateY(12px); }
.motion-ok [data-rule]   { transform: scaleX(0); transform-origin: left center; }
.motion-ok [data-hero-line] { transform: translateY(105%); }   /* inside overflow-hidden wrappers */
```

- A single client `MotionProvider` (mounted once) registers `ScrollTrigger`, waits for `document.fonts.ready`, then wires all `data-reveal` / `data-rule` elements declaratively. Server components only add data attributes:
  - `data-reveal` (fade-up) · `data-reveal-group` on a parent whose `data-reveal` children stagger as a batch.
- **Safety net:** if the provider hasn't initialized within **3 s**, remove `motion-ok` so everything becomes visible. Call `ScrollTrigger.refresh()` after fonts load.
- Under `prefers-reduced-motion: reduce`, `motion-ok` is never added and the provider performs no tweens.

### 9.4 Catalog

**Reveals**

| ID | Name | Trigger | Target | Motion | Timing |
|---|---|---|---|---|---|
| R1 | Intro | page load (after fonts ready, ≤ 400ms wait) | Hero pane | Timeline: logo fade → pill fade-up (12px) → H1 lines slide up through masks (`yPercent 105→0`) → subhead fade-up → CTAs fade-up (stagger 0.06) → trace panel fade-up | `hero` 0.9 for H1, others `base`; total ≤ 1.2s; ease `expo` for H1, `out` rest |
| R2 | Fade-up | `data-reveal` enters at `top 88%` | any | `opacity 0→1`, `y 12→0` | `base`, `out` |
| R3 | Batch stagger | `data-reveal-group` children | feature cells, facts, chips | R2 with `stagger.base` | `base` |
| R4 | Rule draw | `data-rule` enters | section header rules | `scaleX 0→1` origin left | `slow`, `inOut` |

**Micro-interactions**

| ID | Name | Where | Behavior |
|---|---|---|---|
| M1 | Copy | install block, code panel, final CTA | Icon crossfade `IconCopy`→`IconCheck` with scale 0.8→1 (180ms), tooltip + live region "Copied", reverts after 1.6s |
| M2 | Install tab indicator | install tabs | 1px `--brand` line slides under active tab (`x` + `scaleX`, 0.25s `power2.inOut`); command text crossfades 120ms |
| M3 | Button | all buttons | CSS: color/border 150ms; press `scale .98`; trailing arrow nudges 2px right on hover |
| M4 | Spotlight | feature cells (fine pointers only) | A 280px radial-gradient (`rgba(250,250,249,0.06)`) follows the cursor via `gsap.quickTo` (`x`,`y`, 0.35s); opacity 0→1 on enter, →0 on leave; cell border → `--border-strong`; index → `--brand`; chips lift 1px |
| M5 | Code crossfade | code tabs | Panel out (opacity→0, 0.12s) → swap → in (opacity→1, y 4→0, 0.24s); description crossfades in sync; focus stays on tab |
| M6 | Tab-bar indicator | scroll-spy | Indicator slides to active cell (`x`+`scaleX`, 0.35s `power2.inOut`); mobile: active chip scrolls into view |
| M7 | Request trace | hero | Rows reveal sequentially (stagger 0.35s, each: opacity + `y 6→0`); status chip pops `scale .9→1`; caret (CSS blink 1.1s steps) follows last row; **Replay** button re-runs timeline |
| M8 | Diagram draw | architecture | Boxes fade up in layer order (0.08 stagger); connectors draw via `strokeDashoffset` (0.6s `inOut`); once |
| M9 | Link underline | text links | CSS: underline `scaleX 0→1` origin left, 160ms |

### 9.5 Reduced motion

`@media (prefers-reduced-motion: reduce)`: no GSAP tweens, no spotlight, no caret blink (static caret), no smooth scrolling, trace shows all rows immediately, diagram fully drawn. Transitions ≤ 0.01ms. Verify by toggling the OS/DevTools setting.

### 9.6 Performance rules

- GSAP + ScrollTrigger + `@gsap/react` only; import from `src/lib/gsap.ts` which registers plugins once (client-only).
- Use `useGSAP({ scope })` for cleanup; use `gsap.matchMedia()` for `(hover:hover) and (pointer:fine)` (M4) and reduced-motion branches.
- Use `will-change: transform` **only** on elements while animating (set/unset in the tween callbacks), never permanently.
- Use `ScrollTrigger.batch` for groups; no per-element triggers for lists.
- No animation may delay LCP: the H1 is server-rendered visible text and its intro uses a **translate mask**, not `opacity:0`. If Lighthouse reports LCP regression, fall back to a CSS keyframe intro for the hero only and note it in the report.

---

## 10. Iconography

`@tabler/icons-react`, `stroke={1.5}`, sizes `16` (inline/chips), `18` (buttons), `20` (standalone). Color via `currentColor`. Used icons: `IconCopy`, `IconCheck`, `IconArrowRight`, `IconArrowUpRight`, `IconBrandGithub`, `IconBrandNpm`, `IconBrandGoogle`, `IconRefresh`, `IconShieldCheck`, `IconFileTypeTs`. Decorative icons get `aria-hidden`. Import named icons (tree-shakable); never import the whole set.

---

## 11. Voice & copy rules

- **Clear over clever.** Name things what they are: session, token, router, adapter.
- **Terse but warm.** Short sentences. No marketing fluff. Sound like a thoughtful engineer.
- **Show the code.** A well-named snippet beats a paragraph.
- **Sharp, not loud.** No exclamation marks, no emoji, no superlatives ("best", "most", "revolutionary"), no unverifiable claims (`prd §8`).
- Sentence case for titles; no trailing periods on titles; periods on full-sentence body copy; mono labels uppercase.
- Say "token family", "replay detection", "verified email" — consistent terms across the page.

---

## 12. Accessibility rules

- Informational text contrast ≥ **4.5:1**; UI-boundary/ focus indicators ≥ **3:1** (`--ring` on black ≈ 4.4:1). Decorative text may be dimmer but never carries meaning.
- Visible focus on every interactive element (`ring-2 ring-ring ring-offset-2 ring-offset-background`). Skip link as first focusable element.
- Tabs use Radix (roles, arrow-key support). Copy buttons have `aria-label` and a live region. Decorative visuals `aria-hidden`; the trace and diagram have text alternatives.
- Targets ≥ 44px on touch. No information conveyed by color alone (status chips include the number/word).
- All animations respect `prefers-reduced-motion`; nothing flashes; no autoplay beyond the one-time intro/trace.

---

## 13. Don'ts

Light theme · gradients (except motif masks) · glow/neon · glassmorphism · shadows on cards · rounded > `xl` except the hero pill · emoji · stock imagery or illustrations · fake logos/stats · custom cursor · parallax/pinning · autoplay video · looping animations other than the caret · more than one accent color · weights > 500.
