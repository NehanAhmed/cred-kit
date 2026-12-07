import { ArchitectureSection } from '@/components/site/architecture-section';
import { CodeSection } from '@/components/site/code-section';
import { FeaturesSection } from '@/components/site/features-section';
import { HeroPane } from '@/components/site/hero-pane';
import { PartTwoStub } from '@/components/site/part-two-stub';
import { ReadmeSection } from '@/components/site/readme-section';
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
      {/* PART2: replace with the Scope & status section. */}
      <PartTwoStub id="scope" />
    </Shell>
  );
}
