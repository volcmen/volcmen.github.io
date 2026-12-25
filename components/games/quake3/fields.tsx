import { Copy } from 'lucide-react';
import { type ReactNode, useState } from 'react';

import { Button } from '@/components/ui/button';

export const FIELD =
  'h-10 w-full min-w-0 rounded-md border border-border bg-background px-3 text-sm text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:opacity-60';

export const PANEL = 'rounded-lg border border-border bg-card p-4 text-card-foreground';

export function Labelled({ label, children }: { label: string; children: ReactNode }) {
  return (
    // The control is the child that each caller passes in.
    <label className="flex flex-col gap-1 text-sm">
      <span>{label}</span>
      {children}
    </label>
  );
}

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState('');
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(text);
    } catch {
      window.prompt(label, text);
    }
  };
  return (
    <Button type="button" variant="outline" size="sm" onClick={copy}>
      <Copy className="size-4" aria-hidden />
      <span aria-live="polite">{copied === text ? 'Copied' : label}</span>
    </Button>
  );
}
