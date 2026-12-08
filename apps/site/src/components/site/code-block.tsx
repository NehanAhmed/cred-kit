import type { ReactNode } from 'react';

import { highlight, type HighlightLanguage } from '@/lib/shiki';
import { cn } from '@/lib/utils';

import { CopyButton } from './copy-button';

type CodeBlockProps = {
  code: string;
  filename: string;
  lang?: HighlightLanguage;
  copy?: boolean;
  copySlot?: ReactNode;
  className?: string;
};

export async function CodeBlock({
  code,
  filename,
  lang = 'ts',
  copy = false,
  copySlot,
  className
}: CodeBlockProps) {
  const html = await highlight(code, lang);
  const action = copySlot ?? (copy ? <CopyButton value={code} /> : null);

  return (
    <div className={cn('code-block border border-border bg-code', className)}>
      <div className="flex h-9 items-center justify-between gap-3 border-b border-border pr-1 pl-3">
        <span className="font-mono text-xs text-faint">{filename}</span>
        {action}
      </div>
      <div
        tabIndex={0}
        className="overflow-x-auto p-4"
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}
