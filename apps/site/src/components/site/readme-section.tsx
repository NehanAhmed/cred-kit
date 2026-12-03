import { FactsStrip } from '@/components/site/facts-strip';
import { InstallTabs } from '@/components/site/install-tabs';
import { SectionHeader } from '@/components/site/section-header';
import { readmeIntro } from '@/content/readme';
import { sectionTitles } from '@/content/site';

export function ReadmeSection() {
  return (
    <section
      id="readme"
      aria-labelledby="readme-title"
      className="scroll-mt-[6.25rem] border-b border-border lg:scroll-mt-12"
    >
      <div className="mx-auto w-full max-w-[880px] px-6 py-16 md:px-10 md:py-20">
        <SectionHeader id="readme-title" title={sectionTitles.readme} index={1} total={5} />

        <p
          data-reveal
          className="max-w-[65ch] text-base leading-7 text-pretty text-muted-foreground"
        >
          {readmeIntro.map((segment) =>
            segment.strong ? (
              <strong key={segment.text} className="font-medium text-foreground">
                {segment.text}
              </strong>
            ) : (
              <span key={segment.text}>{segment.text}</span>
            )
          )}
        </p>

        <div className="mt-8">
          <InstallTabs />
        </div>

        <FactsStrip />
      </div>
    </section>
  );
}
