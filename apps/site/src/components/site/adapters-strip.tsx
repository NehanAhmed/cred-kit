import { IconArrowUpRight } from '@tabler/icons-react';

import { Chip } from '@/components/site/chip';
import { TrackedLink } from '@/components/site/tracked-link';
import { adapters, adaptersCta, adaptersLabel } from '@/content/adapters';
import { links } from '@/lib/links';

const linkClass =
  'inline-flex items-center gap-1 rounded-sm font-mono text-[11px] tracking-wider text-muted-foreground uppercase transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none';

export function AdaptersStrip() {
  return (
    <div className="mt-6 border-t border-border pt-4">
      <div className="flex items-center justify-between gap-4">
        <span className="font-mono text-[11px] tracking-wider text-faint uppercase">
          {adaptersLabel}
        </span>
        <TrackedLink
          href={links.writeAdapter}
          external
          event="outbound_click"
          eventProps={{ id: 'write_adapter' }}
          className={linkClass}
        >
          {adaptersCta}
          <IconArrowUpRight size={12} stroke={1.5} aria-hidden="true" />
        </TrackedLink>
      </div>

      <div
        tabIndex={0}
        className="mt-3 flex scrollbar-none gap-2 overflow-x-auto pb-1 max-sm:[mask-image:linear-gradient(to_right,#000_calc(100%_-_1.5rem),transparent)] max-sm:pr-4"
      >
        {adapters.map((adapter) => (
          <Chip
            key={adapter.name}
            variant={adapter.dashed ? 'dashed' : 'default'}
            category={adapter.category}
            className="shrink-0"
          >
            {adapter.name}
          </Chip>
        ))}
      </div>
    </div>
  );
}
