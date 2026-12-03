export const factsLabel = 'IN THE REPO';

export type Fact = {
  readonly value: string;
  readonly label: string;
};

export const facts: readonly Fact[] = [
  // verify: `pnpm test` totals — core 138, mongo-storage 187, smtp 77, express 46 (448).
  { value: '448', label: 'tests' },
  // verify: packages/{core,express,mongo-storage,smtp}
  { value: '4', label: 'packages' },
  // verify: packages/express/src/router.ts
  { value: '19', label: 'routes' },
  // verify: `engines` / exports in each package.json (ESM only)
  { value: 'ESM', label: 'only' },
  // verify: `engines.node` in each package.json
  { value: '22+', label: 'Node.js' },
  // verify: LICENSE
  { value: 'MIT', label: 'license' }
];
