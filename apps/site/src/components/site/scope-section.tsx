import { IconArrowRight, IconCheck } from '@tabler/icons-react';

import { Callout } from '@/components/site/callout';
import { Chip } from '@/components/site/chip';
import { DocsBar } from '@/components/site/docs-bar';
import { SectionHeader } from '@/components/site/section-header';
import { scopeCallout, scopeChips, scopeHandles, scopeYouHandle } from '@/content/scope';
import { sectionTitles } from '@/content/site';

type ScopeListProps = {
  title: string;
  items: readonly string[];
  icon: 'check' | 'arrow';
};

function ScopeList({ title, items, icon }: ScopeListProps) {
  return (
    <div className="bg-background p-5">
      <h3 className="text-sm font-medium text-foreground">{title}</h3>
      <ul className="mt-4 flex flex-col gap-3">
        {items.map((item) => (
          <li key={item} className="flex items-start gap-2 text-sm leading-6 text-muted-foreground">
            {icon === 'check' ? (
              <IconCheck
                size={14}
                stroke={1.5}
                className="mt-1 shrink-0 text-success"
                aria-hidden="true"
              />
            ) : (
              <IconArrowRight
                size={14}
                stroke={1.5}
                className="mt-1 shrink-0 text-faint"
                aria-hidden="true"
              />
            )}
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ScopeSection() {
  return (
    <section
      id="scope"
      aria-labelledby="scope-title"
      className="scroll-mt-[6.25rem] border-b border-border lg:scroll-mt-12"
    >
      <div className="mx-auto w-full max-w-[880px] px-6 py-16 md:px-10 md:py-20">
        <SectionHeader id="scope-title" title={sectionTitles.scope} index={5} total={5} />

        <div
          data-reveal-group
          className="grid grid-cols-1 gap-px border border-border bg-border sm:grid-cols-2"
        >
          <ScopeList title="cred-kit handles" items={scopeHandles} icon="check" />
          <ScopeList title="You handle" items={scopeYouHandle} icon="arrow" />
        </div>

        <Callout tone="warn" title={scopeCallout.title} className="mt-6">
          {scopeCallout.body}
        </Callout>

        <div data-reveal-group className="mt-6 flex flex-wrap gap-2">
          {scopeChips.map((chip) => (
            <Chip key={chip.label} variant={chip.dashed ? 'dashed' : 'default'}>
              {chip.label}
            </Chip>
          ))}
        </div>

        <DocsBar />
      </div>
    </section>
  );
}
