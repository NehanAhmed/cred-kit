export type Adapter = {
  readonly name: string;
  readonly category: string;
  readonly dashed?: boolean;
};

export const adaptersLabel = 'ADAPTERS';
export const adaptersCta = 'WRITE YOUR OWN';

export const adapters: readonly Adapter[] = [
  { name: 'mongo-storage', category: 'DATABASE' },
  { name: 'smtp', category: 'EMAIL' },
  { name: 'resend', category: 'EMAIL' },
  { name: 'your adapter', category: 'CUSTOM', dashed: true }
];
