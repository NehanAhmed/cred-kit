import type { ReactNode } from 'react';

import { AdaptersStrip } from '@/components/site/adapters-strip';
import { CodeBlock } from '@/components/site/code-block';
import { CodeCopyButton } from '@/components/site/code-copy-button';
import { CodeTabs } from '@/components/site/code-tabs';
import { SectionHeader } from '@/components/site/section-header';
import { codeIntro, codeTabs, type CodeTabId } from '@/content/code';
import { sectionTitles } from '@/content/site';

export function CodeSection() {
  const panels = Object.fromEntries(
    codeTabs.map((tab) => [
      tab.id,
      <CodeBlock
        key={tab.id}
        code={tab.code}
        filename={tab.filename}
        lang={tab.lang}
        copySlot={<CodeCopyButton tab={tab.id} code={tab.code} />}
        className="border-0"
      />
    ])
  ) as Record<CodeTabId, ReactNode>;

  return (
    <section
      id="code"
      aria-labelledby="code-title"
      className="scroll-mt-[6.25rem] border-b border-border lg:scroll-mt-12"
    >
      <div className="mx-auto w-full max-w-[880px] px-6 py-16 md:px-10 md:py-20">
        <SectionHeader id="code-title" title={sectionTitles.code} index={3} total={5} />

        <p data-reveal className="mb-6 max-w-[65ch] text-base leading-7 text-muted-foreground">
          {codeIntro}
        </p>

        <CodeTabs
          tabs={codeTabs.map(({ id, label, description }) => ({ id, label, description }))}
          panels={panels}
        />

        <AdaptersStrip />
      </div>
    </section>
  );
}
