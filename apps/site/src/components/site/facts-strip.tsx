import { facts, factsLabel } from '@/content/facts';

export function FactsStrip() {
  return (
    <div data-reveal-group className="mt-10">
      <p className="mb-3 text-right font-mono text-[11px] tracking-wider text-faint">
        {factsLabel}
      </p>
      <dl className="grid grid-cols-3 gap-px bg-border sm:grid-cols-6">
        {facts.map((fact) => (
          <div
            key={fact.label}
            data-reveal
            className="flex flex-col-reverse gap-1 bg-background px-3 py-3"
          >
            <dt className="text-xs text-muted-foreground">{fact.label}</dt>
            <dd className="font-mono text-lg text-foreground">{fact.value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
