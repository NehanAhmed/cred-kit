'use client';

import { useEffect } from 'react';

import { gsap } from '@/lib/gsap';

/**
 * M4 — one delegated spotlight controller for the whole grid.
 * Keeping this out of the cells means they stay server-rendered.
 */
export function FeatureSpotlight() {
  useEffect(() => {
    const mm = gsap.matchMedia();

    mm.add('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)', () => {
      const cleanups: Array<() => void> = [];

      gsap.utils.toArray<HTMLElement>('[data-feature-cell]').forEach((cell) => {
        const spotlight = cell.querySelector<HTMLElement>('[data-spotlight]');
        if (!spotlight) return;

        gsap.set(spotlight, { xPercent: -50, yPercent: -50 });

        let xTo: ((value: number) => void) | undefined;
        let yTo: ((value: number) => void) | undefined;

        const position = (event: PointerEvent) => {
          const rect = cell.getBoundingClientRect();

          return { x: event.clientX - rect.left, y: event.clientY - rect.top };
        };

        const onEnter = (event: PointerEvent) => {
          if (!xTo || !yTo) {
            xTo = gsap.quickTo(spotlight, 'x', { duration: 0.35, ease: 'power2.out' });
            yTo = gsap.quickTo(spotlight, 'y', { duration: 0.35, ease: 'power2.out' });
          }

          const { x, y } = position(event);
          gsap.set(spotlight, { x, y, willChange: 'transform' });
          gsap.to(spotlight, { opacity: 1, duration: 0.18, ease: 'power2.out' });
        };

        const onMove = (event: PointerEvent) => {
          const { x, y } = position(event);
          xTo?.(x);
          yTo?.(y);
        };

        const onLeave = () => {
          gsap.to(spotlight, {
            opacity: 0,
            duration: 0.25,
            ease: 'power2.out',
            onComplete: () => gsap.set(spotlight, { willChange: 'auto' })
          });
        };

        cell.addEventListener('pointerenter', onEnter);
        cell.addEventListener('pointermove', onMove);
        cell.addEventListener('pointerleave', onLeave);

        cleanups.push(() => {
          cell.removeEventListener('pointerenter', onEnter);
          cell.removeEventListener('pointermove', onMove);
          cell.removeEventListener('pointerleave', onLeave);
          gsap.killTweensOf(spotlight);
          gsap.set(spotlight, { clearProps: 'opacity,transform,willChange' });
        });
      });

      return () => cleanups.forEach((cleanup) => cleanup());
    });

    return () => mm.revert();
  }, []);

  return null;
}
