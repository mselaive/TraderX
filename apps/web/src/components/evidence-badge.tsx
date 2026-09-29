import type { EvidenceLevel } from "@tradex/core";
import { Flask } from "@/components/icons";
import { cn } from "@/components/ui";
import { EVIDENCE_DESCRIPTION, EVIDENCE_LABEL, EVIDENCE_TONE } from "@/lib/labels";

/** Qué tan probada está una estrategia: matraz, palabra y color de resultado. */
export function EvidenceBadge({ level, className }: { level: EvidenceLevel; className?: string }) {
  return (
    <span
      title={EVIDENCE_DESCRIPTION[level]}
      className={cn(
        "inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap",
        EVIDENCE_TONE[level],
        className,
      )}
    >
      <Flask className="size-3" />
      {EVIDENCE_LABEL[level]}
    </span>
  );
}
