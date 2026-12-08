import { IconArrowRight } from '@tabler/icons-react';

import { TrackedLink } from '@/components/site/tracked-link';
import { Button } from '@/components/ui/button';
import { docsBar } from '@/content/scope';
import { links } from '@/lib/links';

export function DocsBar() {
  return (
    <div className="mt-8 flex flex-col gap-4 border border-border p-5 sm:flex-row sm:items-center sm:justify-between">
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">{docsBar.title}</p>
        <p className="mt-1 max-w-[52ch] text-sm text-muted-foreground">{docsBar.body}</p>
      </div>
      <Button asChild variant="outline" mono className="shrink-0 self-start sm:self-auto">
        <TrackedLink
          href={links.packageDocs}
          external
          event="github_click"
          eventProps={{ id: 'docs_bar' }}
        >
          {docsBar.cta}
          <IconArrowRight size={14} stroke={1.5} data-arrow aria-hidden="true" />
        </TrackedLink>
      </Button>
    </div>
  );
}
