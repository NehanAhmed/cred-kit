import type { ComponentProps, ReactNode } from 'react';

import type { AnalyticsEvent, AnalyticsEvents } from '@/lib/analytics';

type TrackedLinkProps<E extends AnalyticsEvent> = Omit<ComponentProps<'a'>, 'onClick'> & {
  event: E;
  eventProps: AnalyticsEvents[E];
  external?: boolean;
  children: ReactNode;
};

/**
 * Server-rendered link. The delegated AnalyticsListener in the shell
 * picks up `data-track` and forwards it to `track()` on click.
 */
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
      data-track={event}
      data-track-props={JSON.stringify(eventProps)}
    >
      {children}
    </a>
  );
}
