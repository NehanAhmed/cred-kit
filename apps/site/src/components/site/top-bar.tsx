'use client';

import { IconBrandGithub } from '@tabler/icons-react';

import { Logo } from '@/components/site/logo';
import { track } from '@/lib/analytics';
import { links } from '@/lib/links';

export function TopBar() {
  return (
    <header className="sticky top-0 z-40 flex h-14 items-center justify-between border-b border-border bg-background px-6 lg:hidden">
      <a
        href="#hero"
        aria-label="cred-kit — back to top"
        className="inline-flex items-center rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
      >
        <Logo />
      </a>
      <a
        href={links.repo}
        target="_blank"
        rel="noopener noreferrer"
        aria-label="cred-kit on GitHub"
        onClick={() => track('github_click', { id: 'hero' })}
        className="inline-flex size-11 items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
      >
        <IconBrandGithub size={20} stroke={1.5} aria-hidden="true" />
      </a>
    </header>
  );
}
