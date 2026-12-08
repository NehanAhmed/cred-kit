import { ArchitectureSection } from '@/components/site/architecture-section';
import { CodeSection } from '@/components/site/code-section';
import { FeaturesSection } from '@/components/site/features-section';
import { FinalCta } from '@/components/site/final-cta';
import { HeroPane } from '@/components/site/hero-pane';
import { ReadmeSection } from '@/components/site/readme-section';
import { ScopeSection } from '@/components/site/scope-section';
import { Shell } from '@/components/site/shell';
import { TabBar } from '@/components/site/tab-bar';
import { site } from '@/content/site';
import { links } from '@/lib/links';

const jsonLd = JSON.stringify({
  '@context': 'https://schema.org',
  '@type': 'SoftwareApplication',
  name: site.name,
  description: site.description,
  applicationCategory: 'DeveloperApplication',
  operatingSystem: 'Node.js',
  license: 'MIT',
  codeRepository: links.repo,
  programmingLanguage: 'TypeScript'
}).replace(/</g, '\\u003c');

export default function Home() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd }} />
      <Shell pane={<HeroPane />}>
        <TabBar />
        <ReadmeSection />
        <FeaturesSection />

        <CodeSection />
        <ArchitectureSection />
        <ScopeSection />
        <FinalCta />
      </Shell>
    </>
  );
}
