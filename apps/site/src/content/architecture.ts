export type ArchitectureNodeId = 'app' | 'express' | 'core' | 'mongo' | 'smtp';

export type ArchitectureNode = {
  readonly id: ArchitectureNodeId;
  readonly label: string;
  readonly sublabel?: string;
  readonly layer: number;
};

export type ArchitectureEdge = {
  readonly id: string;
  readonly from: ArchitectureNodeId;
  readonly to: ArchitectureNodeId;
  readonly label?: string;
};

export const architectureIntro = 'Core owns the rules. Adapters own the edges.';

export const architectureNodes: readonly ArchitectureNode[] = [
  { id: 'app', label: 'Your Express app', layer: 0 },
  {
    id: 'express',
    label: '@cred-kit/express',
    sublabel: 'router · cookies · CSRF · rate limits',
    layer: 1
  },
  {
    id: 'core',
    label: '@cred-kit/core',
    sublabel: 'services · token rules · validators',
    layer: 2
  },
  {
    id: 'mongo',
    label: '@cred-kit/mongo-storage',
    sublabel: 'DATABASE',
    layer: 3
  },
  { id: 'smtp', label: '@cred-kit/smtp', sublabel: 'EMAIL', layer: 3 }
];

export const architectureEdges: readonly ArchitectureEdge[] = [
  {
    id: 'app-express',
    from: 'app',
    to: 'express',
    label: "app.use('/api', cred)"
  },
  { id: 'express-core', from: 'express', to: 'core' },
  { id: 'core-mongo', from: 'core', to: 'mongo' },
  { id: 'core-smtp', from: 'core', to: 'smtp' }
];

export const architectureGuarantees = [
  'core never reads process.env',
  'core never opens a database connection',
  'core never sets a cookie or applies a rate limit'
] as const;

export const architectureDescription =
  'Layering diagram: your Express app mounts @cred-kit/express, which provides routing, cookies, CSRF and rate limits. Below it, @cred-kit/core owns services, token rules and validators. Core connects to two adapters: @cred-kit/mongo-storage for the database and @cred-kit/smtp for email.';
