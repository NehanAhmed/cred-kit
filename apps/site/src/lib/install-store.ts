import type { PackageManager } from '@/content/install';

const defaultPackageManager: PackageManager = 'pnpm';

let current: PackageManager = defaultPackageManager;
const listeners = new Set<() => void>();

export function getPackageManager(): PackageManager {
  return current;
}

/** Server snapshot stays at the default so hydration is stable. */
export function getServerPackageManager(): PackageManager {
  return defaultPackageManager;
}

export function setPackageManager(packageManager: PackageManager): void {
  if (packageManager === current) return;

  current = packageManager;
  listeners.forEach((listener) => listener());
}

export function subscribePackageManager(listener: () => void): () => void {
  listeners.add(listener);

  return () => {
    listeners.delete(listener);
  };
}
