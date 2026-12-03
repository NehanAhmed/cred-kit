export const motion = {
  duration: { fast: 0.18, base: 0.45, slow: 0.7, hero: 0.9 },
  ease: { out: 'power3.out', inOut: 'power2.inOut', expo: 'expo.out' },
  stagger: { tight: 0.04, base: 0.07 },
  distance: { sm: 8, md: 16, lg: 24 },
  start: 'top 88%'
} as const;

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined') return false;

  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
