import type { CodeTabId } from '@/content/code';
import type { PackageManager } from '@/content/install';
import type { SectionId } from '@/content/site';

export type { CodeTabId };

export type AnalyticsEvents = {
  install_copy: { pm: PackageManager; placement: 'readme' | 'final_cta' };
  code_copy: { tab: CodeTabId };
  code_tab_view: { tab: CodeTabId };
  cta_click: { id: 'hero_get_started' | 'final_cta_copy' };
  github_click: { id: 'hero' | 'pill' | 'tabbar' | 'docs_bar' | 'final_cta' | 'footer' };
  npm_click: { id: 'footer' };
  outbound_click: { id: string };
  section_view: { id: SectionId };
};

export type AnalyticsEvent = keyof AnalyticsEvents;

type EventProps = Record<string, string>;

declare global {
  interface Window {
    plausible?: (event: string, options?: { props?: EventProps }) => void;
    gtag?: (...args: unknown[]) => void;
  }
}

/**
 * Privacy-friendly analytics abstraction. `none` (the default) is a no-op;
 * `plausible` forwards to the script loaded by the root layout; `google`
 * forwards to GA4 via the gtag.js snippet in the root layout. Nothing runs
 * during SSR, and both providers are silent until configured.
 */
const provider = (process.env.NEXT_PUBLIC_ANALYTICS ?? 'none').trim().toLowerCase();
const gaMeasurementId = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim();

export function track<E extends AnalyticsEvent>(event: E, props?: AnalyticsEvents[E]): void {
  if (typeof window === 'undefined') return;

  if (provider === 'plausible') {
    window.plausible?.(event, props ? { props: props as EventProps } : undefined);
    return;
  }

  if (provider === 'google') {
    if (!gaMeasurementId) return;
    window.gtag?.('event', event, (props ?? {}) as EventProps);
  }
}
