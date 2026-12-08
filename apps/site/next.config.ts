import type { NextConfig } from 'next';

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' }
];

// Default production CSP. `unsafe-inline` is required because the site is
// statically prerendered and ships inline scripts (motion bootstrap, JSON-LD,
// gtag init). A nonce-based policy needs dynamic rendering, so it is a
// follow-up rather than a launch blocker. Dev is exempt so Turbopack HMR
// (eval + websockets) keeps working.
const contentSecurityPolicy = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://www.google-analytics.com https://plausible.io",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://www.google-analytics.com https://www.googletagmanager.com",
  "font-src 'self' data:",
  "connect-src 'self' https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com https://plausible.io",
  'frame-src https://www.googletagmanager.com',
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'"
].join('; ');

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  async headers() {
    const headers =
      process.env.NODE_ENV === 'development'
        ? securityHeaders
        : [...securityHeaders, { key: 'Content-Security-Policy', value: contentSecurityPolicy }];

    return [{ source: '/:path*', headers }];
  }
};

export default nextConfig;
