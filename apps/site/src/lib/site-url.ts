const FALLBACK_SITE_URL = 'http://localhost:3100';

/**
 * Canonical origin for metadata, sitemap and robots. The production domain is
 * owner-supplied through `NEXT_PUBLIC_SITE_URL` (see `.env.example`).
 */
export const siteUrl = (process.env.NEXT_PUBLIC_SITE_URL?.trim() || FALLBACK_SITE_URL).replace(
  /\/+$/,
  ''
);

export function absoluteUrl(path = '/'): string {
  return new URL(path, `${siteUrl}/`).toString();
}
