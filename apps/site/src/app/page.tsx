import { Shell } from '@/components/site/shell';

export default function Home() {
  return (
    <Shell
      pane={
        <div className="flex h-full flex-col justify-between p-8 xl:p-10">
          <p className="font-mono text-xs tracking-wider text-faint uppercase">Hero pane</p>
          <p className="font-mono text-xs tracking-wider text-faint uppercase">Scaffold</p>
        </div>
      }
    >
      <div className="mx-auto w-full max-w-[880px] px-6 py-16 md:px-10 md:py-20">
        <div className="h-[180vh] border border-dashed border-border p-6 font-mono text-xs text-faint">
          Right column scroll area
        </div>
      </div>
    </Shell>
  );
}
