import { IconArrowRight, IconBrandGithub } from '@tabler/icons-react';

import { Button } from '@/components/ui/button';
import { hero } from '@/content/hero';
import { links } from '@/lib/links';

export function HeroCtas() {
  return (
    <div className="mt-6 flex flex-wrap items-center gap-3">
      <Button asChild data-hero-intro data-hero-cta data-reveal-manual>
        <a
          href="#install-block"
          data-scroll-to="install-block"
          data-track="cta_click"
          data-track-props={JSON.stringify({ id: 'hero_get_started' })}
        >
          {hero.getStarted}
          <IconArrowRight size={16} stroke={1.5} data-arrow aria-hidden="true" />
        </a>
      </Button>
      <Button asChild variant="outline" data-hero-intro data-hero-cta data-reveal-manual>
        <a
          href={links.repo}
          target="_blank"
          rel="noopener noreferrer"
          data-track="github_click"
          data-track-props={JSON.stringify({ id: 'hero' })}
        >
          <IconBrandGithub size={16} stroke={1.5} aria-hidden="true" />
          {hero.github}
        </a>
      </Button>
    </div>
  );
}
