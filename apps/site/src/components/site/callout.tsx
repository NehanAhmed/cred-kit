import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

type CalloutTone = 'info' | 'warn' | 'error' | 'success';

type CalloutProps = {
  tone?: CalloutTone;
  title?: string;
  className?: string;
  children: ReactNode;
};

const tones: Record<CalloutTone, { stripe: string; surface: string }> = {
  info: { stripe: 'border-info', surface: 'bg-info/5' },
  warn: { stripe: 'border-warn', surface: 'bg-warn/5' },
  error: { stripe: 'border-error', surface: 'bg-error/5' },
  success: { stripe: 'border-success', surface: 'bg-success/5' }
};

/** design §7.6 — dashed left stripe, square corners, tinted surface. */
export function Callout({ tone = 'info', title, className, children }: CalloutProps) {
  return (
    <div
      className={cn(
        'rounded-none border-l-2 border-dashed py-3 pl-4',
        tones[tone].stripe,
        tones[tone].surface,
        className
      )}
    >
      {title ? <p className="text-sm font-medium text-foreground">{title}</p> : null}
      <div className={cn('text-sm text-muted-foreground', title ? 'mt-1' : null)}>{children}</div>
    </div>
  );
}
