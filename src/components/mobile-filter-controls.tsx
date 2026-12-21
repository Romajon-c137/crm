"use client";

import { useId, useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function MobileFilterControls({ children, active = false }: { children: React.ReactNode; active?: boolean }) {
  const t = useTranslations("mobileWorkspace");
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      <Button type="button" variant={active ? "secondary" : "outline"} size="icon"
        className="size-11 shrink-0 md:hidden" title={t("filters")} aria-label={t("filters")}
        aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
        <SlidersHorizontal aria-hidden="true" />
      </Button>
      <div id={id} className={cn("md:contents", open
        ? "order-last flex w-full flex-wrap items-center gap-2 rounded-lg border bg-muted/35 p-2"
        : "hidden")}>
        {children}
      </div>
    </>
  );
}
