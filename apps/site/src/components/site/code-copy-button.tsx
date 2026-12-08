'use client';

import { CopyButton } from '@/components/site/copy-button';
import { track, type CodeTabId } from '@/lib/analytics';

type CodeCopyButtonProps = {
  tab: CodeTabId;
  code: string;
};

export function CodeCopyButton({ tab, code }: CodeCopyButtonProps) {
  return <CopyButton value={code} onCopy={() => track('code_copy', { tab })} />;
}
