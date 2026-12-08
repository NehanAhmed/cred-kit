import type { ReactNode } from 'react';

import { cn } from '@/lib/utils';

type ChipTone = 'success' | 'error' | 'warn' | 'info';

type ChipProps = {
  variant?: 'default' | 'dashed' | 'status';
  tone?: ChipTone;
  category?: string;
  className?: string;
  children: ReactNode;
};

const toneClasses: Record<ChipTone, string> = {
  success: 'border-success/30 bg-success/10 text-success',
  error: 'border-error/30 bg-error/10 text-error',
  warn: 'border-warn/30 bg-warn/10 text-warn',
  info: 'border-info/30 bg-info/10 text-info'
};

export function Chip({ variant = 'default', tone, category, className, children }: ChipProps) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-sm border px-1.5 py-1 font-mono text-[11px] leading-none',
        variant === 'dashed'
          ? 'border-dashed border-border text-faint'
          : 'border-border text-muted-foreground',
        variant === 'status' && tone ? toneClasses[tone] : null,
        className
      )}
    >
      {children}
      {category ? (
        <span className="text-[9px] tracking-wider text-faint uppercase">{category}</span>
      ) : null}
    </span>
  );
}
