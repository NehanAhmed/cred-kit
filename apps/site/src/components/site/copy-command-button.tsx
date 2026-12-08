'use client';

import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { IconCheck, IconCopy } from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import { installCommands } from '@/content/install';
import { track } from '@/lib/analytics';
import { copyText } from '@/lib/clipboard';
import {
  getPackageManager,
  getServerPackageManager,
  subscribePackageManager
} from '@/lib/install-store';

export function CopyCommandButton() {
  const pm = useSyncExternalStore(
    subscribePackageManager,
    getPackageManager,
    getServerPackageManager
  );
  const [copied, setCopied] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => window.clearTimeout(timer.current);
  }, []);

  const handleCopy = async () => {
    track('cta_click', { id: 'final_cta_copy' });

    const ok = await copyText(installCommands[pm]);
    if (!ok) return;

    track('install_copy', { pm, placement: 'final_cta' });
    setCopied(true);
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <>
      <Button type="button" onClick={handleCopy}>
        {copied ? (
          <IconCheck size={16} stroke={1.5} aria-hidden="true" />
        ) : (
          <IconCopy size={16} stroke={1.5} aria-hidden="true" />
        )}
        {copied ? 'Copied' : 'Copy install command'}
      </Button>
      <span aria-live="polite" className="sr-only">
        {copied ? 'Copied' : ''}
      </span>
    </>
  );
}
