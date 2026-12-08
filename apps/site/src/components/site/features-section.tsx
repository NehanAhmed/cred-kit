import { FeatureGrid } from '@/components/site/feature-grid';
import { SectionHeader } from '@/components/site/section-header';
import { sectionTitles } from '@/content/site';

export function FeaturesSection() {
  return (
    <section
      id="features"
      aria-labelledby="features-title"
      className="scroll-mt-[6.25rem] border-b border-border lg:scroll-mt-12"
    >
      <div className="mx-auto w-full max-w-[880px] px-6 py-16 md:px-10 md:py-20">
        <SectionHeader id="features-title" title={sectionTitles.features} index={2} total={5} />
        <FeatureGrid />
      </div>
    </section>
  );
}
