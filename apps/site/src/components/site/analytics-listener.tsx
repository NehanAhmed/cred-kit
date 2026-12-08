'use client';

import { useEffect } from 'react';

import { track, type AnalyticsEvent, type AnalyticsEvents } from '@/lib/analytics';
import { prefersReducedMotion } from '@/lib/motion';

type TrackPayload = AnalyticsEvents[AnalyticsEvent];

function readProps(element: HTMLElement): TrackPayload | undefined {
  const raw = element.dataset.trackProps;
  if (!raw) return undefined;

  try {
    return JSON.parse(raw) as TrackPayload;
  } catch {
    return undefined;
  }
}

/**
 * One delegated listener for server-rendered links and the hero CTA.
 * Keeps analytics and the install-block scroll handoff out of the hero tree.
 */
export function AnalyticsListener() {
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;

      const element = target.closest<HTMLElement>('[data-track], [data-scroll-to]');
      if (!element) return;

      const scrollTo = element.dataset.scrollTo;
      if (scrollTo) {
        const destination = document.getElementById(scrollTo);
        if (destination) {
          event.preventDefault();

          const activeTab = destination.querySelector<HTMLElement>(
            '[role="tab"][aria-selected="true"]'
          );

          destination.scrollIntoView({
            behavior: prefersReducedMotion() ? 'auto' : 'smooth',
            block: 'start'
          });
          activeTab?.focus({ preventScroll: true });
          window.history.replaceState(null, '', `#${scrollTo}`);
        }
      }

      const name = element.dataset.track as AnalyticsEvent | undefined;
      if (!name) return;

      track(name, readProps(element) as never);
    };

    document.addEventListener('click', onClick);

    return () => document.removeEventListener('click', onClick);
  }, []);

  return null;
}
