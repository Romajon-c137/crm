"use client";

import { UserRound } from "lucide-react";
import { useTranslations } from "next-intl";
import { WorkspacePushButton } from "@/components/workspace-push-button";
import { WorkspaceBrand } from "@/components/workspace-navigation";
import { Link } from "@/i18n/navigation";

export function MobileTopbar() {
  const t = useTranslations("mobileWorkspace");
  return (
    <header className="grid shrink-0 grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-x-2 border-b bg-background px-3 md:hidden print:hidden">
      <div className="col-start-1 row-start-1 flex h-10 min-w-0 items-center">
        <WorkspaceBrand />
      </div>
      <WorkspacePushButton />
      <Link href="/settings?tab=profile" aria-label={t("profile")} className="col-start-3 row-start-1 grid size-9 place-items-center rounded-md text-muted-foreground">
        <UserRound size={18} aria-hidden="true" />
      </Link>
    </header>
  );
}
