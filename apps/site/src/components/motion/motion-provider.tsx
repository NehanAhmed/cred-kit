'use client';

import { useEffect } from 'react';

import { gsap, ScrollTrigger } from '@/lib/gsap';
import { motion } from '@/lib/motion';

const reveal = (batch: Element[]) =>
  gsap.to(batch, {
    opacity: 1,
    y: 0,
    duration: motion.duration.base,
    ease: motion.ease.out,
    stagger: motion.stagger.base,
    overwrite: true,
    onComplete: () => {
      // Drop the declarative hook first, otherwise the CSS hidden state
      // re-applies its translateY as soon as inline transforms are cleared.
      batch.forEach((element) => element.removeAttribute('data-reveal'));
      gsap.set(batch, { clearProps: 'transform,opacity' });
    }
  });

/**
 * Single declarative reveal system (design §9.3).
 * Server components only add `data-reveal` / `data-reveal-group` / `data-rule`.
 */
export function MotionProvider() {
  useEffect(() => {
    const root = document.documentElement;
    if (!root.classList.contains('motion-ok')) return;

    let initialized = false;
    let cancelled = false;
    let revert: (() => void) | undefined;

    // Safety net: if the provider never initializes, show everything.
    const safety = window.setTimeout(() => {
      if (!initialized) root.classList.remove('motion-ok');
    }, 3000);

    const start = () => {
      if (cancelled || !root.classList.contains('motion-ok')) return;

      const mm = gsap.matchMedia();

      mm.add('(prefers-reduced-motion: no-preference)', () => {
        const groups = gsap.utils.toArray<HTMLElement>('[data-reveal-group]');
        const grouped = new Set<Element>();

        groups.forEach((group) => {
          group.querySelectorAll('[data-reveal]').forEach((el) => grouped.add(el));
        });

        // R2 — single fade-up elements, excluding manual timelines and group children.
        const singles = gsap.utils
          .toArray<HTMLElement>('[data-reveal]:not([data-reveal-manual])')
          .filter((el) => !grouped.has(el));

        if (singles.length > 0) {
          ScrollTrigger.batch(singles, {
            start: motion.start,
            once: true,
            onEnter: reveal
          });
        }

        // R3 — each group staggers its own children independently.
        groups.forEach((group) => {
          const items = gsap.utils.toArray<HTMLElement>('[data-reveal]', group);
          if (items.length === 0) return;

          ScrollTrigger.batch(items, {
            start: motion.start,
            once: true,
            onEnter: reveal
          });
        });

        // R4 — section-header rules draw in.
        gsap.utils.toArray<HTMLElement>('[data-rule]').forEach((rule) => {
          ScrollTrigger.create({
            trigger: rule,
            start: motion.start,
            once: true,
            onEnter: () =>
              gsap.to(rule, {
                scaleX: 1,
                duration: motion.duration.slow,
                ease: motion.ease.inOut
              })
          });
        });
      });

      revert = () => mm.revert();
      initialized = true;
      window.clearTimeout(safety);
      ScrollTrigger.refresh();
    };

    if (document.fonts?.ready) {
      document.fonts.ready.then(start).catch(start);
    } else {
      start();
    }

    const onLoad = () => ScrollTrigger.refresh();
    window.addEventListener('load', onLoad);

    return () => {
      cancelled = true;
      window.clearTimeout(safety);
      window.removeEventListener('load', onLoad);
      revert?.();
    };
  }, []);

  return null;
}
