type SectionHeaderProps = {
  id: string;
  title: string;
  index: number;
  total: number;
};

const pad = (value: number) => String(value).padStart(2, '0');

export function SectionHeader({ id, title, index, total }: SectionHeaderProps) {
  return (
    <div className="mb-6 flex items-center gap-4">
      <h2 id={id} className="text-xl font-medium tracking-tight text-foreground">
        {title}
      </h2>
      <span data-rule aria-hidden="true" className="h-px flex-1 bg-border" />
      <span aria-hidden="true" className="font-mono text-[11px] text-faint tabular-nums">
        {pad(index)}/{pad(total)}
      </span>
    </div>
  );
}
  