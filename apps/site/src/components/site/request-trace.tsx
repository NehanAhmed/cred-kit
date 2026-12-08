'use client';

import { useEffect, useRef } from 'react';
import { IconRefresh } from '@tabler/icons-react';

import { Chip } from '@/components/site/chip';
import { traceDescription, traceRows } from '@/content/trace';
import { gsap } from '@/lib/gsap';
import { prefersReducedMotion } from '@/lib/motion';

export function RequestTrace() {
  const panel = useRef<HTMLDivElement>(null);
  const timeline = useRef<gsap.core.Timeline | null>(null);
  const played = useRef(false);

  const play = () => {
    const root = panel.current;
    if (!root) return;

    const rows = gsap.utils.toArray<HTMLElement>('[data-trace-row]', root);
    const chips = gsap.utils.toArray<HTMLElement>('[data-trace-chip]', root);
    if (rows.length === 0) return;

    timeline.current?.kill();
    gsap.set(rows, { opacity: 0, y: 6 });
    gsap.set(chips, { scale: 0.9 });

    timeline.current = gsap
      .timeline()
      .to(rows, {
        opacity: 1,
        y: 0,
        duration: 0.3,
        stagger: 0.35,
        ease: 'power3.out'
      })
      .to(
        chips,
        {
          scale: 1,
          duration: 0.25,
          stagger: 0.35,
          ease: 'back.out(2)'
        },
        0.05
      );
  };

  useEffect(() => {
    if (!document.documentElement.classList.contains('motion-ok') || prefersReducedMotion()) {
      return;
    }

    const root = panel.current;
    if (!root) return;

    const rows = gsap.utils.toArray<HTMLElement>('[data-trace-row]', root);
    const chips = gsap.utils.toArray<HTMLElement>('[data-trace-chip]', root);
    gsap.set(rows, { opacity: 0, y: 6 });
    gsap.set(chips, { scale: 0.9 });

    const start = () => {
      if (played.current) return;
      played.current = true;
      play();
    };

    document.addEventListener('hero-intro:done', start);
    const fallback = window.setTimeout(start, 1800);

    return () => {
      document.removeEventListener('hero-intro:done', start);
      window.clearTimeout(fallback);
      timeline.current?.kill();
    };
  }, []);

  const replay = () => {
    if (prefersReducedMotion()) return;
    play();
  };

  return (
    <div
      ref={panel}
      data-hero-intro
      data-hero-trace
      data-reveal-manual
      className="border border-border bg-code lg:[@media(max-height:720px)]:hidden"
    >
      <div className="flex h-9 items-center justify-between border-b border-border px-3">
        <span className="font-mono text-[11px] tracking-wider text-faint uppercase">
          TRACE · ILLUSTRATIVE
        </span>
        <button
          type="button"
          aria-label="Replay animation"
          onClick={replay}
          className="inline-flex size-7 items-center justify-center rounded-sm text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
        >
          <IconRefresh size={14} stroke={1.5} aria-hidden="true" />
        </button>
      </div>
      <div aria-hidden="true" className="flex flex-col gap-2 p-3">
        {traceRows.map((row) => (
          <div
            key={`${row.path}-${row.status}`}
            data-trace-row
            className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-[11px] leading-5"
          >
            <span className="text-foreground">
              {row.method} {row.path}
            </span>
            <span data-trace-chip className="inline-flex">
              <Chip variant="status" tone={row.status === 200 ? 'success' : 'error'}>
                {row.status}
              </Chip>
            </span>
            <span className="text-muted-foreground">{row.note}</span>
            {row.status === 401 ? (
              <span aria-hidden="true" className="caret inline-block h-3 w-1.5 bg-brand" />
            ) : null}
          </div>
        ))}
      </div>
      <p className="sr-only">{traceDescription}</p>
    </div>
  );
}
