import { cn } from '@/lib/utils';

type LogoProps = {
  size?: number;
  className?: string;
  wordmark?: boolean;
};

export function Logo({ size = 24, className, wordmark = true }: LogoProps) {
  return (
    <span
      role="img"
      aria-label="cred-kit"
      className={cn('inline-flex items-center gap-2 text-foreground', className)}
    >
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <path
          d="M8 4H4v16h4M16 4h4v16h-4"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="square"
        />
        <circle cx="12" cy="12" r="2" fill="currentColor" stroke="none" />
      </svg>
      {wordmark ? (
        <span aria-hidden="true" className="font-mono text-[15px] tracking-tight">
          cred-kit
        </span>
      ) : null}
    </span>
  );
}
