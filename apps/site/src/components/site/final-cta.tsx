import { IconBrandGithub } from '@tabler/icons-react';

import { CommandLine } from '@/components/site/command-line';
import { CopyCommandButton } from '@/components/site/copy-command-button';
import { TrackedLink } from '@/components/site/tracked-link';
import { Button } from '@/components/ui/button';
import { links } from '@/lib/links';

export function FinalCta() {
  return (
    <section id="install" aria-labelledby="install-title" className="relative overflow-hidden">
      <div
        aria-hidden="true"
        className="bg-grid mask-fade-radial pointer-events-none absolute inset-0 opacity-40"
      />

      <div className="relative mx-auto flex w-full max-w-[880px] flex-col items-center px-6 py-24 text-center md:px-10">
        <h2 id="install-title" className="text-3xl font-medium tracking-tight text-foreground">
          Install it. Mount it. Move on.
        </h2>
        <p className="mt-3 max-w-[52ch] text-base leading-7 text-muted-foreground">
          Open source, MIT licensed, built for Express 5.
        </p>

        <CommandLine
          placement="final_cta"
          className="mt-8 w-full max-w-[760px] border border-border bg-background px-3 py-3 text-left"
        />

        <div className="mt-4 flex flex-wrap items-center justify-center gap-3">
          <CopyCommandButton />
          <Button asChild variant="outline">
            <TrackedLink
              href={links.repo}
              external
              event="github_click"
              eventProps={{ id: 'final_cta' }}
            >
              <IconBrandGithub size={16} stroke={1.5} aria-hidden="true" />
              GitHub
            </TrackedLink>
          </Button>
        </div>

        {/* Stats line intentionally omitted: SHOW_LIVE_STATS is false (structure §12). */}
      </div>
    </section>
  );
}
