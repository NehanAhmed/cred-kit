'use client';

import type { ComponentProps, ReactNode } from 'react';

import { track, type AnalyticsEvent, type AnalyticsEvents } from '@/lib/analytics';

type TrackedLinkProps<E extends AnalyticsEvent> = Omit<ComponentProps<'a'>, 'onClick'> & {
  event: E;
  eventProps: AnalyticsEvents[E];
  external?: boolean;
  children: ReactNode;
};

export function TrackedLink<E extends AnalyticsEvent>({
  event,
  eventProps,
  external = false,
  children,
  ...props
}: TrackedLinkProps<E>) {
  return (
    <a
      {...props}
      {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : null)}
      onClick={() => track(event, eventProps)}
    >
      {children}
    </a>
  );
}
