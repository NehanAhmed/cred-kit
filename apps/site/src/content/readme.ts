export type ReadmeIntroSegment = {
  readonly text: string;
  readonly strong?: boolean;
};

export const readmeIntro: readonly ReadmeIntroSegment[] = [
  { text: "cred-kit is not an auth server. It's a set of packages you " },
  { text: 'mount inside your own Node.js app', strong: true },
  { text: ': a framework-agnostic core that owns the rules, and an ' },
  { text: 'Express 5 router', strong: true },
  { text: ' that exposes them over HTTP. You keep your ' },
  { text: 'database', strong: true },
  { text: ', your ' },
  { text: 'mailer', strong: true },
  { text: ' and your ' },
  { text: 'domain', strong: true },
  { text: '.' }
];
