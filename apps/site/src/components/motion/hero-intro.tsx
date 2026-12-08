'use client';

import { useEffect } from 'react';

import { gsap } from '@/lib/gsap';
import { motion } from '@/lib/motion';

/**
 * R1 — hero intro. Runs once after fonts are ready (max 400 ms wait).
 * Elements are hidden by CSS under `.motion-ok`; this timeline reveals them.
 * H1 lines use a translate mask, never opacity (design §9.6).
 */
export function HeroIntro() {
  useEffect(() => {
    const root = document.documentElement;
    if (!root.classList.contains('motion-ok')) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;

    const scope = document.getElementById('hero');
    if (!scope) return;

    let cancelled = false;
    let timeline: gsap.core.Timeline | undefined;

    const start = () => {
      if (cancelled || !root.classList.contains('motion-ok')) return;

      const q = gsap.utils.selector(scope);
      const logo = q('[data-hero-logo]');
      const pill = q('[data-hero-pill]');
      const lines = q('[data-hero-line]');
      const ctas = q('[data-hero-cta]');
      const trace = q('[data-hero-trace]');

      timeline = gsap.timeline({
        defaults: { ease: motion.ease.out },
        onComplete: () => document.dispatchEvent(new Event('hero-intro:done'))
      });

      timeline.to(logo, { opacity: 1, y: 0, duration: 0.35 }, 0);
      timeline.to(pill, { opacity: 1, y: 0, duration: 0.35 }, 0.1);
      // The subhead is the largest above-the-fold element. It stays visible
      // from first paint so the intro never delays LCP (design §9.6).
      timeline.fromTo(
        lines,
        { yPercent: 105, y: 0 },
        { yPercent: 0, y: 0, duration: 0.7, stagger: 0.06, ease: motion.ease.expo },
        0.25
      );
      timeline.to(ctas, { opacity: 1, y: 0, duration: 0.35, stagger: 0.05 }, 0.55);
      timeline.to(trace, { opacity: 1, y: 0, duration: 0.35 }, 0.7);
    };

    const fonts = document.fonts?.ready ?? Promise.resolve();
    const timeout = new Promise<void>((resolve) => window.setTimeout(resolve, 400));

    Promise.race([fonts, timeout]).then(start).catch(start);

    return () => {
      cancelled = true;
      timeline?.kill();
    };
  }, []);

  return null;
}
