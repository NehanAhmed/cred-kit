# cred-site

Marketing site for cred-kit. A single-page Next.js App Router app (Tailwind CSS v4, shadcn/ui,
GSAP) that lives inside the repo's Turborepo as the private workspace package `cred-site`.

## Development

```bash
pnpm --filter cred-site dev      # http://localhost:3100
pnpm --filter cred-site build
pnpm --filter cred-site start    # http://localhost:3100
pnpm --filter cred-site lint
pnpm --filter cred-site typecheck
```

## Environment

Copy `.env.example` to `.env.local` and adjust:

| Variable                       | Purpose                                                       |
| ------------------------------ | ------------------------------------------------------------- |
| `NEXT_PUBLIC_SITE_URL`         | Canonical origin used for metadata, sitemap and OG images     |
| `NEXT_PUBLIC_ANALYTICS`        | `none` \| `plausible` \| `vercel`; defaults to `none` (no-op) |
| `NEXT_PUBLIC_PLAUSIBLE_DOMAIN` | Required only when `NEXT_PUBLIC_ANALYTICS=plausible`          |

## Specs

The product and design specs live outside this app:

- `specs/prd.md` — goals, constraints, content integrity rules
- `specs/structure.md` — page structure and verbatim copy
- `specs/design.md` — design tokens, typography and motion
- `specs/00-scaffold-project.md` — this scaffold phase
