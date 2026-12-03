'use client';

import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';

import { CopyButton } from '@/components/site/copy-button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import {
  installCommands,
  installFooter,
  packageManagers,
  type PackageManager
} from '@/content/install';
import { track } from '@/lib/analytics';
import { gsap } from '@/lib/gsap';
import {
  getPackageManager,
  getServerPackageManager,
  setPackageManager,
  subscribePackageManager
} from '@/lib/install-store';
import { prefersReducedMotion } from '@/lib/motion';

export function InstallTabs() {
  const pm = useSyncExternalStore(
    subscribePackageManager,
    getPackageManager,
    getServerPackageManager
  );
  const list = useRef<HTMLDivElement>(null);
  const indicator = useRef<HTMLSpanElement>(null);
  const command = useRef<HTMLDivElement>(null);
  const previous = useRef<PackageManager>(pm);

  const moveIndicator = useCallback((animate: boolean) => {
    const active = list.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    const line = indicator.current;
    if (!active || !line) return;

    const vars = { x: active.offsetLeft, scaleX: active.offsetWidth };

    if (!animate || prefersReducedMotion()) {
      gsap.set(line, vars);
      return;
    }

    gsap.to(line, { ...vars, duration: 0.25, ease: 'power2.inOut' });
  }, []);

  useEffect(() => {
    moveIndicator(false);
  }, [pm, moveIndicator]);

  useEffect(() => {
    const element = list.current;
    if (!element) return;

    const observer = new ResizeObserver(() => moveIndicator(false));
    observer.observe(element);
    element.querySelectorAll<HTMLElement>('[role="tab"]').forEach((tab) => observer.observe(tab));

    document.fonts?.ready.then(() => moveIndicator(false)).catch(() => undefined);

    return () => observer.disconnect();
  }, [moveIndicator]);

  // M2 — command text crossfades when the package manager changes.
  useEffect(() => {
    if (previous.current === pm) return;
    previous.current = pm;

    const element = command.current;
    if (!element || prefersReducedMotion()) return;

    gsap.killTweensOf(element);
    gsap.fromTo(element, { opacity: 0 }, { opacity: 1, duration: 0.12, ease: 'power1.out' });
  }, [pm]);

  return (
    <div
      id="install-block"
      className="scroll-mt-[6.25rem] border border-border bg-background lg:scroll-mt-12"
    >
      <Tabs
        value={pm}
        onValueChange={(value) => setPackageManager(value as PackageManager)}
        className="gap-0"
      >
        <TabsList
          ref={list}
          className="relative h-11 w-full justify-start border-b border-border px-2"
        >
          {packageManagers.map((manager) => (
            <TabsTrigger key={manager} value={manager} variant="install" className="h-full">
              {manager}
            </TabsTrigger>
          ))}
          <span
            ref={indicator}
            aria-hidden="true"
            className="pointer-events-none absolute bottom-0 left-0 h-px w-px origin-left bg-brand"
          />
        </TabsList>

        {packageManagers.map((manager) => (
          <TabsContent key={manager} value={manager} className="m-0">
            <div className="flex items-center gap-3 px-3 py-3">
              <div ref={command} className="min-w-0 flex-1 overflow-x-auto">
                <code className="block font-mono text-[13px] leading-6 whitespace-nowrap">
                  <span className="text-brand">{manager}</span>
                  <span className="text-foreground">
                    {installCommands[manager].slice(manager.length)}
                  </span>
                </code>
              </div>
              <CopyButton
                value={installCommands[manager]}
                onCopy={() => track('install_copy', { pm: manager, placement: 'readme' })}
              />
            </div>
          </TabsContent>
        ))}
      </Tabs>

      <div className="border-t border-dashed border-border px-3 py-2">
        <p className="font-mono text-[11px] text-muted-foreground">{installFooter}</p>
      </div>
    </div>
  );
}
