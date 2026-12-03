import { SectionHeader } from '@/components/site/section-header';
import { partTwoStubText, sections, sectionTitles } from '@/content/site';

type PartTwoSectionId = 'code' | 'architecture' | 'scope';

type PartTwoStubProps = {
  id: PartTwoSectionId;
};

export function PartTwoStub({ id }: PartTwoStubProps) {
  const index = sections.findIndex((section) => section.id === id) + 1;

  return (
    <section
      id={id}
      aria-labelledby={`${id}-title`}
      className="scroll-mt-[6.25rem] border-b border-border lg:scroll-mt-12"
    >
      <div className="mx-auto flex min-h-[calc(100svh-6.25rem)] w-full max-w-[880px] flex-col px-6 py-16 md:px-10 md:py-20 lg:min-h-[calc(100svh-3rem)]">
        <SectionHeader
          id={`${id}-title`}
          title={sectionTitles[id]}
          index={index}
          total={sections.length}
        />
        <p className="font-mono text-xs text-faint">{partTwoStubText}</p>
      </div>
    </section>
  );
}
