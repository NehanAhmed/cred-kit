'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { track, type CodeTabId } from '@/lib/analytics';
import { gsap } from '@/lib/gsap';
import { prefersReducedMotion } from '@/lib/motion';

type CodeTabMeta = {
  readonly id: CodeTabId;
  readonly label: string;
  readonly description: string;
};

type CodeTabsProps = {
  tabs: readonly CodeTabMeta[];
  panels: Record<CodeTabId, ReactNode>;
};

function DescriptionText({ text }: { text: string }) {
  return (
    <>
      {text.split('`').map((part, index) =>
        index % 2 === 1 ? (
          <code key={index} className="font-mono text-[0.9em] text-foreground">
            {part}
          </code>
        ) : (
          <span key={index}>{part}</span>
        )
      )}
    </>
  );
}

export function CodeTabs({ tabs, panels }: CodeTabsProps) {
  const [active, setActive] = useState<CodeTabId>(tabs[0].id);
  const [orientation, setOrientation] = useState<'horizontal' | 'vertical'>('horizontal');
  const panelRefs = useRef<Partial<Record<CodeTabId, HTMLDivElement | null>>>({});
  const descriptionRef = useRef<HTMLParagraphElement>(null);
  const pendingIn = useRef<CodeTabId | null>(null);

  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)');
    const sync = () => setOrientation(media.matches ? 'vertical' : 'horizontal');

    sync();
    media.addEventListener('change', sync);

    return () => media.removeEventListener('change', sync);
  }, []);

  // M5 — after the outgoing panel has faded, bring the incoming one in.
  useEffect(() => {
    const next = pendingIn.current;
    if (!next) return;

    pendingIn.current = null;

    const incoming = panelRefs.current[next];
    const description = descriptionRef.current;
    if (!incoming) return;

    gsap.to(incoming, {
      opacity: 1,
      y: 0,
      duration: 0.24,
      ease: 'power2.out',
      onComplete: () => gsap.set(incoming, { clearProps: 'opacity,transform' })
    });

    if (description) {
      gsap.fromTo(
        description,
        { opacity: 0 },
        {
          opacity: 1,
          duration: 0.24,
          ease: 'power2.out',
          onComplete: () => gsap.set(description, { clearProps: 'opacity' })
        }
      );
    }
  }, [active]);

  const change = useCallback(
    (next: CodeTabId) => {
      if (next === active || pendingIn.current) return;

      track('code_tab_view', { tab: next });

      const outgoing = panelRefs.current[active];
      const incoming = panelRefs.current[next];
      const description = descriptionRef.current;

      if (
        prefersReducedMotion() ||
        !document.documentElement.classList.contains('motion-ok') ||
        !outgoing ||
        !incoming
      ) {
        setActive(next);
        return;
      }

      pendingIn.current = next;
      gsap.killTweensOf([outgoing, incoming, description].filter(Boolean));
      gsap.set(incoming, { opacity: 0, y: 4 });

      gsap
        .timeline({
          defaults: { duration: 0.12, ease: 'power1.in' },
          onComplete: () => setActive(next)
        })
        .to(outgoing, { opacity: 0 }, 0)
        .to(description, { opacity: 0 }, 0);
    },
    [active]
  );

  const activeTab = tabs.find((tab) => tab.id === active) ?? tabs[0];

  return (
    <Tabs
      value={active}
      onValueChange={(value) => change(value as CodeTabId)}
      orientation={orientation}
      className="flex flex-col gap-0 border border-border bg-background lg:grid lg:grid-cols-[minmax(0,68fr)_minmax(0,32fr)]"
    >
      <TabsList
        aria-label="Mount it examples"
        className="h-11 w-full scrollbar-none justify-start overflow-x-auto border-b border-border px-2 lg:col-start-2 lg:row-start-1 lg:h-auto lg:flex-col lg:items-stretch lg:self-start lg:overflow-visible lg:border-b-0 lg:border-l lg:px-0"
      >
        {tabs.map((tab) => (
          <TabsTrigger
            key={tab.id}
            value={tab.id}
            variant="code"
            className="h-full w-auto shrink-0 border-b-2 border-l-0 px-3 lg:h-auto lg:w-full lg:border-b-0 lg:border-l-2 lg:px-4 lg:py-3"
          >
            {tab.label}
          </TabsTrigger>
        ))}
      </TabsList>

      <div className="min-w-0 lg:col-start-1 lg:row-span-2 lg:row-start-1">
        <div className="grid grid-cols-1">
          {tabs.map((tab) => (
            <TabsContent
              key={tab.id}
              value={tab.id}
              forceMount
              className="col-start-1 row-start-1 m-0 min-w-0 data-[state=inactive]:invisible"
            >
              <div
                ref={(element) => {
                  panelRefs.current[tab.id] = element;
                }}
              >
                {panels[tab.id]}
              </div>
            </TabsContent>
          ))}
        </div>
      </div>

      <div className="border-t border-border px-4 py-4 lg:col-start-2 lg:row-start-2 lg:flex lg:flex-col lg:justify-end lg:border-t-0 lg:border-l lg:px-5 lg:py-5">
        <p ref={descriptionRef} className="text-sm leading-6 text-muted-foreground">
          <DescriptionText text={activeTab.description} />
        </p>
      </div>
    </Tabs>
  );
}
