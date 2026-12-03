import type { PackageManager } from '@/content/install';
import type { SectionId } from '@/content/site';

export type CodeTabId = 'mount' | 'database' | 'email' | 'oauth' | 'rate-limits' | 'guard';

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

/**
 * Analytics abstraction. No-op until a provider is wired in Part 2
 * (`NEXT_PUBLIC_ANALYTICS=plausible|vercel`). No cookies, no banner.
 */
export function track<E extends AnalyticsEvent>(event: E, props?: AnalyticsEvents[E]): void {
  // Provider wiring arrives in Part 2; keeping this a no-op keeps the page
  // script-free and privacy-safe by default.
  void event;
  void props;
}
