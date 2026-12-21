import type { ReactNode } from "react";

export function DetailField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,36%)_minmax(0,1fr)] items-baseline gap-x-3 py-1">
      <span className="text-[11px] leading-snug text-muted-foreground">{label}</span>
      <div className="min-w-0 text-sm font-medium text-foreground">{children}</div>
    </div>
  );
}

export const detailFieldTriggerClass = "flex min-h-9 w-full min-w-0 items-center justify-between gap-2 rounded-md border border-transparent px-2 py-1.5 text-left text-sm font-medium transition-colors hover:bg-muted/60 focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/30";
