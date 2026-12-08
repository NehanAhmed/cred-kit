'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { IconArrowUpRight } from '@tabler/icons-react';

import { usePrefersReducedMotion } from '@/hooks/use-prefers-reduced-motion';
import { track } from '@/lib/analytics';
import { gsap, ScrollTrigger } from '@/lib/gsap';
import { links } from '@/lib/links';
import { cn } from '@/lib/utils';
import { sections, type SectionId } from '@/content/site';

const seenSections = new Set<SectionId>();

const chipBase =
  'inline-flex h-11 shrink-0 items-center justify-center rounded-full border px-3 font-mono text-[11px] tracking-wider uppercase transition-colors duration-150 focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none lg:h-full lg:flex-1 lg:rounded-none lg:border-0 lg:border-r lg:border-border lg:px-2 lg:py-0 lg:text-xs';

export function TabBar() {
  const [active, setActive] = useState<SectionId>('readme');
  const cells = useRef<Partial<Record<SectionId, HTMLAnchorElement | null>>>({});
  const list = useRef<HTMLDivElement>(null);
  const indicator = useRef<HTMLSpanElement>(null);
  const reduced = usePrefersReducedMotion();

  const moveIndicator = useCallback(
    (animate: boolean) => {
      const cell = cells.current[active];
      const line = indicator.current;
      if (!cell || !line) return;

      const vars = { x: cell.offsetLeft, scaleX: cell.offsetWidth };

      if (!animate || reduced) {
        gsap.set(line, vars);
      } else {
        gsap.to(line, { ...vars, duration: 0.35, ease: 'power2.inOut' });
      }
    },
    [active, reduced]
  );

  useEffect(() => {
    const hash = window.location.hash.replace('#', '') as SectionId;
    if (!sections.some((section) => section.id === hash)) return;

    const frame = window.requestAnimationFrame(() => setActive(hash));

    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const triggers = sections.flatMap((section) => {
      const element = document.getElementById(section.id);
      if (!element) return [];

      return [
        ScrollTrigger.create({
          trigger: element,
          start: 'top 40%',
          end: 'bottom 40%',
          onToggle: (self) => {
            if (self.isActive) setActive(section.id);
          }
        })
      ];
    });

    const frame = window.requestAnimationFrame(() => ScrollTrigger.refresh());

    return () => {
      window.cancelAnimationFrame(frame);
      triggers.forEach((trigger) => trigger.kill());
    };
  }, []);

  useEffect(() => {
    moveIndicator(true);
  }, [moveIndicator]);

  useEffect(() => {
    const element = list.current;
    if (!element) return;

    const observer = new ResizeObserver(() => moveIndicator(false));
    observer.observe(element);

    return () => observer.disconnect();
  }, [moveIndicator]);

  useEffect(() => {
    if (!seenSections.has(active)) {
      seenSections.add(active);
      track('section_view', { id: active });
    }
  }, [active]);

  useEffect(() => {
    const element = list.current;
    const cell = cells.current[active];
    if (!element || !cell) return;
    if (window.matchMedia('(min-width: 1024px)').matches) return;

    // Center the active chip horizontally without scrolling the page.
    const left = cell.offsetLeft - (element.clientWidth - cell.offsetWidth) / 2;
    element.scrollTo({ left, behavior: reduced ? 'auto' : 'smooth' });
  }, [active, reduced]);

  const select = (id: SectionId) => {
    setActive(id);
    window.history.replaceState(null, '', `#${id}`);
  };

  return (
    <nav
      aria-label="Sections"
      className="sticky top-14 z-30 border-t border-b border-border bg-background lg:top-0 lg:border-t-0"
    >
      <div
        ref={list}
        className="relative flex h-11 scrollbar-none items-center gap-2 overflow-x-auto px-4 lg:h-12 lg:gap-0 lg:overflow-visible lg:px-0"
      >
        {sections.map((section) => {
          const isActive = active === section.id;

          return (
            <a
              key={section.id}
              ref={(element) => {
                cells.current[section.id] = element;
              }}
              href={`#${section.id}`}
              aria-current={isActive ? 'location' : undefined}
              onClick={() => select(section.id)}
              className={cn(
                chipBase,
                isActive
                  ? 'border-border-strong bg-secondary text-foreground lg:bg-transparent'
                  : 'border-border text-muted-foreground hover:text-foreground lg:border-border'
              )}
            >
              {section.label}
            </a>
          );
        })}

        <a
          href={links.repo}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => track('github_click', { id: 'tabbar' })}
          className={cn(
            chipBase,
            'gap-1 border-primary bg-primary text-primary-foreground hover:bg-primary/90 lg:flex-none lg:border-0 lg:px-4'
          )}
        >
          GITHUB
          <IconArrowUpRight size={12} stroke={1.5} aria-hidden="true" />
        </a>

        <span
          ref={indicator}
          data-indicator
          aria-hidden="true"
          className="pointer-events-none absolute bottom-0 left-0 hidden h-px w-px origin-left bg-brand lg:block"
        />
      </div>
    </nav>
  );
}
