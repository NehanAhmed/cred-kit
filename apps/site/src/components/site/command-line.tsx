'use client';

import { useSyncExternalStore, type Ref } from 'react';

import { CopyButton } from '@/components/site/copy-button';
import { installCommands, type PackageManager } from '@/content/install';
import { track } from '@/lib/analytics';
import {
  getPackageManager,
  getServerPackageManager,
  subscribePackageManager
} from '@/lib/install-store';
import { cn } from '@/lib/utils';

type CommandLineProps = {
  placement: 'readme' | 'final_cta';
  /** Explicit package manager for tab panels; falls back to the shared store. */
  pm?: PackageManager;
  className?: string;
  codeRef?: Ref<HTMLDivElement>;
};

export function CommandLine({ placement, pm, className, codeRef }: CommandLineProps) {
  const stored = useSyncExternalStore(
    subscribePackageManager,
    getPackageManager,
    getServerPackageManager
  );
  const active = pm ?? stored;
  const command = installCommands[active];

  return (
    <div className={cn('flex items-center gap-3', className)}>
      <div ref={codeRef} tabIndex={0} className="min-w-0 flex-1 overflow-x-auto">
        <code className="block font-mono text-[13px] leading-6 whitespace-nowrap">
          <span className="text-brand">{active}</span>
          <span className="text-foreground">{command.slice(active.length)}</span>
        </code>
      </div>
      <CopyButton value={command} onCopy={() => track('install_copy', { pm: active, placement })} />
    </div>
  );
}
