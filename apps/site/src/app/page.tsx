import { HeroPane } from '@/components/site/hero-pane';
import { SectionHeader } from '@/components/site/section-header';
import { Shell } from '@/components/site/shell';
import { TabBar } from '@/components/site/tab-bar';
import { sections } from '@/content/site';

export default function Home() {
  return (
    <Shell pane={<HeroPane />}>
      <TabBar />
      {sections.map((section, index) => (
        <section
          key={section.id}
          id={section.id}
          aria-labelledby={`${section.id}-title`}
          className="scroll-mt-[6.25rem] border-b border-border lg:scroll-mt-12"
        >
          <div className="mx-auto flex min-h-[80vh] w-full max-w-[880px] flex-col px-6 py-16 md:px-10 md:py-20">
            <SectionHeader
              id={`${section.id}-title`}
              title={section.label}
              index={index + 1}
              total={sections.length}
            />
            <p className="font-mono text-xs text-faint">Section placeholder</p>
          </div>
        </section>
      ))}
    </Shell>
  );
}
