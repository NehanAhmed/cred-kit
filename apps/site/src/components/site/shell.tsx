import type { ReactNode } from 'react';

import { AnalyticsListener } from './analytics-listener';
import { TopBar } from './top-bar';

type ShellProps = {
  pane: ReactNode;
  children: ReactNode;
};

export function Shell({ pane, children }: ShellProps) {
  return (
    <>
      <TopBar />
      <main id="main">
        <div className="mx-auto w-full max-w-[1600px] xl:border-x xl:border-border">
          <div className="lg:grid lg:grid-cols-[minmax(360px,40fr)_minmax(0,60fr)]">
            <div className="lg:sticky lg:top-0 lg:h-svh lg:border-r lg:border-border">{pane}</div>
            <div className="min-w-0">{children}</div>
          </div>
        </div>
      </main>
      <AnalyticsListener />
    </>
  );
}
