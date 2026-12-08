import { cn } from '@/lib/utils';

type LogoProps = {
  /** Font size in pixels; the wordmark is set in Instrument Serif. */
  size?: number;
  className?: string;
};

/**
 * Wordmark-only logo. There is no separate brand mark: the name set in
 * Instrument Serif is the logo, in the UI, the favicon and the OG image.
 */
export function Logo({ size = 26, className }: LogoProps) {
  return (
    <span
      className={cn('font-wordmark leading-none tracking-[-0.01em] text-foreground', className)}
      style={{ fontSize: size }}
    >
      cred-kit
    </span>
  );
}
