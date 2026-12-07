import { ArchitectureSection } from '@/components/site/architecture-section';
import { CodeSection } from '@/components/site/code-section';
import { FeaturesSection } from '@/components/site/features-section';
import { FinalCta } from '@/components/site/final-cta';
import { HeroPane } from '@/components/site/hero-pane';
import { ReadmeSection } from '@/components/site/readme-section';
import { ScopeSection } from '@/components/site/scope-section';
import { Shell } from '@/components/site/shell';
import { TabBar } from '@/components/site/tab-bar';

export default function Home() {
  return (
    <Shell pane={<HeroPane />}>
      <TabBar />
      <ReadmeSection />
      <FeaturesSection />

      <CodeSection />
      <ArchitectureSection />
      <ScopeSection />
      <FinalCta />
    </Shell>
  );
}
