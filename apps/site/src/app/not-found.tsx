import type { Metadata } from 'next';
import Link from 'next/link';
import { IconArrowLeft, IconBrandGithub } from '@tabler/icons-react';

import { Logo } from '@/components/site/logo';
import { Button } from '@/components/ui/button';
import { links } from '@/lib/links';

export const metadata: Metadata = {
  title: 'Page not found — cred-kit',
  description: 'The page you are looking for does not exist.',
  alternates: { canonical: null }
};

export default function NotFound() {
  return (
    <main
      id="main"
      className="relative flex min-h-svh flex-col items-center justify-center overflow-hidden px-6 py-16 text-center"
    >
      <div
        aria-hidden="true"
        className="bg-dot mask-fade-radial pointer-events-none absolute inset-0 opacity-40"
      />

      <div className="relative flex w-full max-w-[520px] flex-col items-center">
        <Logo size={32} />

        <p className="mt-10 font-mono text-xs tracking-[0.2em] text-faint uppercase">Error 404</p>
        <h1 className="mt-3 text-3xl font-medium tracking-tight text-foreground sm:text-4xl">
          This page doesn&apos;t exist.
        </h1>
        <p className="mt-3 max-w-[42ch] text-sm leading-6 text-muted-foreground">
          The URL may be mistyped, or the page may have moved. The docs and source live on GitHub.
        </p>

        <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
          <Button asChild>
            <Link href="/">
              <IconArrowLeft size={16} stroke={1.5} aria-hidden="true" />
              Back to home
            </Link>
          </Button>
          <Button asChild variant="outline">
            <a href={links.repo} target="_blank" rel="noreferrer">
              <IconBrandGithub size={16} stroke={1.5} aria-hidden="true" />
              GitHub
            </a>
          </Button>
        </div>

        <p className="mt-8 font-mono text-[11px] text-faint">cred-kit · MIT licensed</p>
      </div>
    </main>
  );
}
