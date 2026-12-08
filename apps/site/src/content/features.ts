export type FeatureVisual = 'routes' | 'flow' | 'lockout' | 'oauth' | 'limits' | 'audit';

export type FeatureChip =
  | { readonly kind: 'text'; readonly label: string; readonly tone?: 'success' | 'error' }
  | { readonly kind: 'icon'; readonly icon: 'google' | 'github'; readonly label: string }
  | { readonly kind: 'dashed'; readonly label: string };

export type Feature = {
  readonly index: string;
  readonly title: string;
  readonly description: string;
  readonly visual: FeatureVisual;
  readonly chips: readonly FeatureChip[];
};

export const features: readonly Feature[] = [
  {
    index: '01',
    title: 'Verified-email signup',
    description:
      "Single-use verification tokens, bcrypt-hashed passwords, and a rollback if the email can't be sent.",
    visual: 'routes',
    chips: [
      { kind: 'text', label: 'POST /auth' },
      { kind: 'text', label: '201', tone: 'success' },
      { kind: 'text', label: 'email' }
    ]
  },
  {
    index: '02',
    title: 'Rotating refresh tokens',
    description:
      'Every refresh rotates the token. Replaying an old one revokes the whole token family.',
    visual: 'flow',
    chips: [
      { kind: 'text', label: 'rotate' },
      { kind: 'text', label: 'family' },
      { kind: 'text', label: '401', tone: 'error' }
    ]
  },
  {
    index: '03',
    title: 'Lockout without leaks',
    description:
      'Five failed attempts lock the account for 15 minutes. Errors stay generic — no user enumeration.',
    visual: 'lockout',
    chips: [
      { kind: 'text', label: '5×' },
      { kind: 'text', label: '15 min' },
      { kind: 'text', label: 'Invalid Credentials' }
    ]
  },
  {
    index: '04',
    title: 'Google and GitHub OAuth',
    description:
      'Authorization-code flow on plain fetch. State-checked, verified-email account linking. No Passport.',
    visual: 'oauth',
    chips: [
      { kind: 'icon', icon: 'google', label: 'Google' },
      { kind: 'icon', icon: 'github', label: 'GitHub' },
      { kind: 'dashed', label: '+ yours' }
    ]
  },
  {
    index: '05',
    title: 'CSRF and rate limits',
    description:
      'Double-submit CSRF tokens and 12 tunable limiters, with a pluggable shared store.',
    visual: 'limits',
    chips: [
      { kind: 'text', label: 'X-CSRF-Token' },
      { kind: 'text', label: '429', tone: 'error' }
    ]
  },
  {
    index: '06',
    title: 'Audit trail',
    description:
      'Structured, fire-and-forget events for every auth action, with a paginated endpoint and 90-day retention.',
    visual: 'audit',
    chips: [{ kind: 'text', label: 'GET /profile/me/audit-logs' }]
  }
];
