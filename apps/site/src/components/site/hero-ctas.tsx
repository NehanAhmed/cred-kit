'use client';

import type { MouseEvent } from 'react';
import { IconArrowRight, IconBrandGithub } from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import { hero } from '@/content/hero';
import { track } from '@/lib/analytics';
import { links } from '@/lib/links';
import { prefersReducedMotion } from '@/lib/motion';

export function HeroCtas() {
  const handleGetStarted = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    track('cta_click', { id: 'hero_get_started' });

    const installBlock = document.getElementById('install-block');
    if (!installBlock) return;

    const activeTab = installBlock.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');

    installBlock.scrollIntoView({
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
      block: 'start'
    });
    activeTab?.focus({ preventScroll: true });
    window.history.replaceState(null, '', '#install-block');
  };

  return (
    <div className="mt-6 flex flex-wrap items-center gap-3">
      <Button asChild data-hero-intro data-hero-cta data-reveal-manual>
        <a href="#install-block" onClick={handleGetStarted}>
          {hero.getStarted}
          <IconArrowRight size={16} stroke={1.5} data-arrow aria-hidden="true" />
        </a>
      </Button>
      <Button asChild variant="outline" data-hero-intro data-hero-cta data-reveal-manual>
        <a
          href={links.repo}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => track('github_click', { id: 'hero' })}
        >
          <IconBrandGithub size={16} stroke={1.5} aria-hidden="true" />
          {hero.github}
        </a>
      </Button>
    </div>
  );
}
