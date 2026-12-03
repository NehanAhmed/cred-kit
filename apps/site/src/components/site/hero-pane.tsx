import { IconArrowUpRight, IconBrandGithub, IconBrandNpm } from '@tabler/icons-react';

import { HeroCtas } from '@/components/site/hero-ctas';
import { Logo } from '@/components/site/logo';
import { RequestTrace } from '@/components/site/request-trace';
import { TrackedLink } from '@/components/site/tracked-link';
import { HeroIntro } from '@/components/motion/hero-intro';
import { hero } from '@/content/hero';
import { links } from '@/lib/links';

const footerLinkClass =
  'rounded-sm text-muted-foreground transition-colors duration-150 hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none';

export function HeroPane() {
  return (
    <section
      id="hero"
      aria-labelledby="hero-title"
      className="relative flex h-full flex-col justify-between overflow-hidden px-6 py-16 md:p-8 xl:p-10"
    >
      <div
        aria-hidden="true"
        className="bg-dot mask-fade-radial pointer-events-none absolute inset-0 opacity-60"
      />

      <div className="relative flex flex-col gap-8">
        <a
          href="#hero"
          data-hero-intro
          data-hero-logo
          data-reveal-manual
          className="inline-flex w-fit items-center rounded-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
        >
          <Logo />
        </a>

        <div className="flex flex-col gap-5">
          <TrackedLink
            href={links.repo}
            external
            event="github_click"
            eventProps={{ id: 'pill' }}
            data-hero-intro
            data-hero-pill
            data-reveal-manual
            className="inline-flex w-fit items-center gap-1.5 rounded-full bg-secondary px-3 py-1.5 text-sm text-foreground transition-colors duration-150 hover:bg-secondary/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none"
          >
            {hero.pill}
            <IconArrowUpRight size={14} stroke={1.5} aria-hidden="true" />
          </TrackedLink>

          <h1
            id="hero-title"
            className="text-4xl leading-[1.1] font-normal tracking-tight 2xl:text-[2.5rem]"
          >
            {hero.h1Lines.map((line) => (
              <span key={line} className="block overflow-hidden">
                <span data-hero-line data-reveal-manual className="block">
                  {line}
                </span>
              </span>
            ))}
          </h1>

          <p
            data-hero-intro
            data-hero-subhead
            data-reveal-manual
            className="max-w-[44ch] text-base leading-7 text-muted-foreground"
          >
            {hero.subhead}
          </p>

          <HeroCtas />
        </div>
      </div>

      <div className="relative mt-10 lg:mt-0">
        <RequestTrace />
      </div>

      <footer className="relative mt-10 flex items-center justify-between gap-4 border-t border-border pt-4">
        <nav
          aria-label="cred-kit resources"
          className="flex flex-wrap items-center gap-x-2 gap-y-1"
        >
          {hero.footerLinks.map((label, index) => (
            <span key={label} className="inline-flex items-center gap-2">
              {index > 0 ? (
                <span aria-hidden="true" className="text-faint">
                  /
                </span>
              ) : null}
              {label === 'GitHub' ? (
                <TrackedLink
                  href={links.repo}
                  external
                  event="github_click"
                  eventProps={{ id: 'footer' }}
                  className={`font-mono text-xs ${footerLinkClass}`}
                >
                  {label}
                </TrackedLink>
              ) : null}
              {label === 'npm' ? (
                <TrackedLink
                  href={links.npm}
                  external
                  event="npm_click"
                  eventProps={{ id: 'footer' }}
                  className={`font-mono text-xs ${footerLinkClass}`}
                >
                  {label}
                </TrackedLink>
              ) : null}
              {label === 'Security' ? (
                <TrackedLink
                  href={links.security}
                  external
                  event="outbound_click"
                  eventProps={{ id: 'security' }}
                  className={`font-mono text-xs ${footerLinkClass}`}
                >
                  {label}
                </TrackedLink>
              ) : null}
              {label === 'License' ? (
                <TrackedLink
                  href={links.license}
                  external
                  event="outbound_click"
                  eventProps={{ id: 'license' }}
                  className={`font-mono text-xs ${footerLinkClass}`}
                >
                  {label}
                </TrackedLink>
              ) : null}
            </span>
          ))}
        </nav>
        <div className="flex items-center gap-1">
          <TrackedLink
            href={links.repo}
            external
            event="github_click"
            eventProps={{ id: 'footer' }}
            aria-label="cred-kit on GitHub"
            className={`inline-flex size-11 items-center justify-center lg:size-9 ${footerLinkClass}`}
          >
            <IconBrandGithub size={18} stroke={1.5} aria-hidden="true" />
          </TrackedLink>
          <TrackedLink
            href={links.npm}
            external
            event="npm_click"
            eventProps={{ id: 'footer' }}
            aria-label="@cred-kit/express on npm"
            className={`inline-flex size-11 items-center justify-center lg:size-9 ${footerLinkClass}`}
          >
            <IconBrandNpm size={18} stroke={1.5} aria-hidden="true" />
          </TrackedLink>
        </div>
      </footer>

      <HeroIntro />
    </section>
  );
}
