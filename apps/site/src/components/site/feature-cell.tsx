'use client';

import { Fragment, useRef } from 'react';
import { useGSAP } from '@gsap/react';
import { IconArrowRight, IconBrandGithub, IconBrandGoogle } from '@tabler/icons-react';

import { Chip } from '@/components/site/chip';
import type { Feature, FeatureChip } from '@/content/features';
import { gsap } from '@/lib/gsap';

function chipVariant(chip: FeatureChip) {
  if (chip.kind === 'dashed') return 'dashed' as const;
  if (chip.kind === 'text' && chip.tone) return 'status' as const;
  return 'default' as const;
}

function ChipIcon({ icon }: { icon: 'google' | 'github' }) {
  if (icon === 'google') {
    return <IconBrandGoogle size={12} stroke={1.5} aria-hidden="true" />;
  }

  return <IconBrandGithub size={12} stroke={1.5} aria-hidden="true" />;
}

export function FeatureCell({ feature }: { feature: Feature }) {
  const cell = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const mm = gsap.matchMedia();

      // M4 — spotlight only for fine pointers, and never under reduced motion.
      mm.add(
        '(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)',
        () => {
          const element = cell.current;
          const spotlight = element?.querySelector<HTMLElement>('[data-spotlight]');
          if (!element || !spotlight) return;

          const xTo = gsap.quickTo(spotlight, 'x', { duration: 0.35, ease: 'power2.out' });
          const yTo = gsap.quickTo(spotlight, 'y', { duration: 0.35, ease: 'power2.out' });

          gsap.set(spotlight, { xPercent: -50, yPercent: -50 });

          const position = (event: PointerEvent) => {
            const rect = element.getBoundingClientRect();

            return { x: event.clientX - rect.left, y: event.clientY - rect.top };
          };

          const onEnter = (event: PointerEvent) => {
            const { x, y } = position(event);
            gsap.set(spotlight, { x, y });
            gsap.to(spotlight, { opacity: 1, duration: 0.18, ease: 'power2.out' });
          };

          const onMove = (event: PointerEvent) => {
            const { x, y } = position(event);
            xTo(x);
            yTo(y);
          };

          const onLeave = () => {
            gsap.to(spotlight, { opacity: 0, duration: 0.25, ease: 'power2.out' });
          };

          element.addEventListener('pointerenter', onEnter);
          element.addEventListener('pointermove', onMove);
          element.addEventListener('pointerleave', onLeave);

          return () => {
            element.removeEventListener('pointerenter', onEnter);
            element.removeEventListener('pointermove', onMove);
            element.removeEventListener('pointerleave', onLeave);
            gsap.set(spotlight, { clearProps: 'opacity,transform' });
          };
        }
      );

      return () => mm.revert();
    },
    { scope: cell }
  );

  return (
    <article
      ref={cell}
      data-reveal
      data-feature-cell
      className="group relative flex min-h-[208px] flex-col overflow-hidden border border-transparent bg-background p-5 transition-colors duration-150 hover:border-border-strong"
    >
      <span aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
        <span
          data-spotlight
          className="absolute top-0 left-0 block size-[280px] rounded-full opacity-0"
          style={{
            background: 'radial-gradient(circle closest-side, rgb(250 250 249 / 0.06), transparent)'
          }}
        />
      </span>

      <div className="relative flex flex-1 flex-col">
        <span className="font-mono text-[11px] tracking-wider text-faint transition-colors duration-150 group-hover:text-brand">
          {feature.index}
        </span>
        <h3 className="mt-3 text-sm font-medium text-foreground">{feature.title}</h3>
        <p className="mt-2 text-sm leading-6 text-muted-foreground">{feature.description}</p>

        <div
          aria-hidden="true"
          className="mt-auto flex flex-wrap items-center gap-1.5 pt-6 transition-transform duration-150 group-hover:-translate-y-px"
        >
          {feature.chips.map((chip, index) => (
            <Fragment key={`${chip.label}-${index}`}>
              {feature.visual === 'flow' && index > 0 ? (
                <IconArrowRight size={10} stroke={1.5} className="text-faint" />
              ) : null}
              <Chip variant={chipVariant(chip)} tone={chip.kind === 'text' ? chip.tone : undefined}>
                {chip.kind === 'icon' ? <ChipIcon icon={chip.icon} /> : null}
                {chip.label}
              </Chip>
            </Fragment>
          ))}
        </div>
      </div>
    </article>
  );
}
