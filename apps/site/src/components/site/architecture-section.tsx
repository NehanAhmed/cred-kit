import { IconCheck } from '@tabler/icons-react';

import { ArchitectureDiagram } from '@/components/site/architecture-diagram';
import { SectionHeader } from '@/components/site/section-header';
import { architectureGuarantees, architectureIntro } from '@/content/architecture';
import { sectionTitles } from '@/content/site';

export function ArchitectureSection() {
  return (
    <section
      id="architecture"
      aria-labelledby="architecture-title"
      className="scroll-mt-[6.25rem] border-b border-border lg:scroll-mt-12"
    >
      <div className="mx-auto w-full max-w-[880px] px-6 py-16 md:px-10 md:py-20">
        <SectionHeader
          id="architecture-title"
          title={sectionTitles.architecture}
          index={4}
          total={5}
        />

        <p data-reveal className="mb-8 max-w-[65ch] text-base leading-7 text-muted-foreground">
          {architectureIntro}
        </p>

        <ArchitectureDiagram />

        <ul data-reveal-group className="mt-8 flex flex-col gap-2">
          {architectureGuarantees.map((guarantee) => (
            <li
              key={guarantee}
              data-reveal
              className="flex items-center gap-2 font-mono text-xs text-muted-foreground"
            >
              <IconCheck size={14} stroke={1.5} className="text-success" aria-hidden="true" />
              {guarantee}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
