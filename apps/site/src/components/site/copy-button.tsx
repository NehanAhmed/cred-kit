'use client';

import { useEffect, useRef, useState } from 'react';
import { IconCheck, IconCopy } from '@tabler/icons-react';

import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { gsap } from '@/lib/gsap';
import { prefersReducedMotion } from '@/lib/motion';
import { cn } from '@/lib/utils';

type CopyButtonProps = {
  value: string;
  className?: string;
  onCopy?: () => void;
};

async function writeToClipboard(value: string): Promise<boolean> {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(value);
      return true;
    } catch {
      // Fall through to the hidden-textarea fallback (non-secure contexts).
    }
  }

  const textarea = document.createElement('textarea');
  textarea.value = value;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '-9999px';
  textarea.style.opacity = '0';
  document.body.appendChild(textarea);
  textarea.select();

  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }

  document.body.removeChild(textarea);
  return copied;
}

export function CopyButton({ value, className, onCopy }: CopyButtonProps) {
  const [copied, setCopied] = useState(false);
  const copyIcon = useRef<HTMLSpanElement>(null);
  const checkIcon = useRef<HTMLSpanElement>(null);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => {
    return () => window.clearTimeout(timer.current);
  }, []);

  const animateIcons = (toCopied: boolean) => {
    const copyEl = copyIcon.current;
    const checkEl = checkIcon.current;
    if (!copyEl || !checkEl) return;

    if (prefersReducedMotion()) {
      gsap.set(copyEl, { opacity: toCopied ? 0 : 1, scale: toCopied ? 0.8 : 1 });
      gsap.set(checkEl, { opacity: toCopied ? 1 : 0, scale: toCopied ? 1 : 0.8 });
      return;
    }

    gsap.to(copyEl, {
      opacity: toCopied ? 0 : 1,
      scale: toCopied ? 0.8 : 1,
      duration: 0.18,
      ease: 'power2.out'
    });
    gsap.to(checkEl, {
      opacity: toCopied ? 1 : 0,
      scale: toCopied ? 1 : 0.8,
      duration: 0.18,
      ease: 'power2.out'
    });
  };

  const handleCopy = async () => {
    const ok = await writeToClipboard(value);
    if (!ok) return;

    setCopied(true);
    animateIcons(true);
    onCopy?.();

    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      setCopied(false);
      animateIcons(false);
    }, 1600);
  };

  return (
    <>
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label="Copy"
              onClick={handleCopy}
              className={cn(
                'relative inline-flex size-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors duration-150 hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background focus-visible:outline-none',
                className
              )}
            >
              <span ref={copyIcon} className="absolute inline-flex">
                <IconCopy size={16} stroke={1.5} aria-hidden="true" />
              </span>
              <span ref={checkIcon} className="absolute inline-flex opacity-0">
                <IconCheck size={16} stroke={1.5} aria-hidden="true" />
              </span>
            </button>
          </TooltipTrigger>
          <TooltipContent>{copied ? 'Copied' : 'Copy'}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
      <span aria-live="polite" className="sr-only">
        {copied ? 'Copied' : ''}
      </span>
    </>
  );
}
