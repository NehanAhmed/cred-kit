import { FeatureCell } from '@/components/site/feature-cell';
import { FeatureSpotlight } from '@/components/site/feature-spotlight';
import { features } from '@/content/features';

export function FeatureGrid() {
  return (
    <div
      data-reveal-group
      className="grid grid-cols-1 gap-px border border-border bg-border sm:grid-cols-2 lg:grid-cols-3"
    >
      <FeatureSpotlight />
      {features.map((feature) => (
        <FeatureCell key={feature.index} feature={feature} />
      ))}
    </div>
  );
}
