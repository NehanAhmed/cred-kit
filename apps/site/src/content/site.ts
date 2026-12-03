export const site = {
  name: 'cred-kit',
  title: 'cred-kit — Drop-in authentication for Express',
  tagline: 'mount one router, get complete authentication — on your MongoDB, through your mailer.',
  description:
    'Framework-agnostic auth core with an Express 5 router: verified-email signup, rotating refresh tokens, OAuth, CSRF, rate limits and audit logs. Open source, MIT.'
} as const;

export const SHOW_LIVE_STATS = false;

export const sections = [
  { id: 'readme', label: 'README' },
  { id: 'features', label: 'FEATURES' },
  { id: 'code', label: 'CODE' },
  { id: 'architecture', label: 'ARCHITECTURE' },
  { id: 'scope', label: 'SCOPE' }
] as const;

export type Section = (typeof sections)[number];
export type SectionId = Section['id'];

/** Temporary copy for the Part 2 placeholders. */
export const partTwoStubText = 'Built in part 2';

/** Sentence-case titles for section headers (tab labels stay uppercase). */
export const sectionTitles: Record<SectionId, string> = {
  readme: 'README',
  features: 'Features',
  code: 'Mount it',
  architecture: 'Architecture',
  scope: 'Scope & status'
};
