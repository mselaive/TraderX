"use client";

import { useState } from "react";
import { Check, Copy } from "@/components/icons";
import { Button } from "@/components/ui";

export function CopyCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="flex items-center gap-2">
      <code className="flex h-10 items-center rounded border border-rule bg-inset px-3 font-mono text-base text-ink">{code}</code>
      <Button type="button" variant="secondary" onClick={copy} aria-live="polite">
        {copied ? <Check className="size-4 text-bull" /> : <Copy className="size-4" />}
        {copied ? "Copiado" : "Copiar"}
      </Button>
    </div>
  );
}
