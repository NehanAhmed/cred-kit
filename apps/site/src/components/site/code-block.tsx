import { highlight, type HighlightLanguage } from '@/lib/shiki';
import { cn } from '@/lib/utils';

import { CopyButton } from './copy-button';

type CodeBlockProps = {
  code: string;
  filename: string;
  lang?: HighlightLanguage;
  copy?: boolean;
  className?: string;
};

export async function CodeBlock({
  code,
  filename,
  lang = 'ts',
  copy = false,
  className
}: CodeBlockProps) {
  const html = await highlight(code, lang);

  return (
    <div className={cn('code-block border border-border bg-code', className)}>
      <div className="flex h-9 items-center justify-between gap-3 border-b border-border pr-1 pl-3">
        <span className="font-mono text-xs text-faint">{filename}</span>
        {copy ? <CopyButton value={code} /> : null}
      </div>
      <div className="overflow-x-auto p-4" dangerouslySetInnerHTML={{ __html: html }} />
    </div>
  );
}
