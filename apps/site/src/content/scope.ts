export const scopeHandles = [
  'Password hashing and verified email',
  'Token issuance, rotation and replay detection',
  'Cookies, CSRF and rate limiting',
  'OAuth state and account linking',
  'Audit events and profile endpoints'
] as const;

export const scopeYouHandle = [
  'HTTPS and trust proxy',
  'CORS and security headers',
  'Secrets and database credentials',
  'Your frontend and 404 handling',
  'A shared rate-limit store when you run multiple instances'
] as const;

export const scopeCallout = {
  title: 'Pre-1.0.',
  body: 'Public APIs may change between minor versions — pin your versions.'
} as const;

export type ScopeChip = {
  readonly label: string;
  readonly dashed?: boolean;
};

export const scopeChips: readonly ScopeChip[] = [
  { label: 'ESM only' },
  { label: 'Node.js 22+' },
  { label: 'Express 5' },
  { label: 'MongoDB (Mongoose 9)' },
  { label: 'more adapters welcome', dashed: true }
];

export const docsBar = {
  title: 'Read the package docs',
  body: 'Configuration, routes, adapters and security notes live in each package README.',
  cta: 'VIEW ON GITHUB'
} as const;
