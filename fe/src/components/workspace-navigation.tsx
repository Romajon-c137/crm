"use client";

import { useState } from "react";
import Image from "next/image";
import { Menu } from "lucide-react";
import { useTranslations } from "next-intl";
import logoImg from "@/app/favicon.ico";
import { useWorkspace } from "@/hooks/useWorkspace";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useSidebar } from "@/components/ui/sidebar";

export function SidebarBurger() {
  const t = useTranslations("sidebar");
  const { isMobile, openMobile, open, toggleSidebar } = useSidebar();
  const expanded = isMobile ? openMobile : open;
  const label = t(expanded ? "hideMenu" : "openMenu");

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className="text-muted-foreground"
      aria-expanded={expanded}
      aria-label={label}
      title={label}
      onClick={toggleSidebar}
    >
      <Menu aria-hidden="true" />
    </Button>
  );
}

export function WorkspaceBrand({ compact = false }: { compact?: boolean }) {
  const { data: workspace, isPending } = useWorkspace();
  const { setOpenMobile } = useSidebar();
  const [failedLogoUrl, setFailedLogoUrl] = useState<string | null>(null);
  const name = workspace?.name?.trim() || "NSTORE";
  const logoUrl = workspace?.logoUrl;

  return (
    <Link
      href="/dashboard"
      aria-label={name}
      title={compact ? name : undefined}
      onClick={() => setOpenMobile(false)}
      className="flex min-w-0 items-center gap-2 rounded-md text-sm font-semibold text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {isPending ? (
        <Skeleton className="size-6 shrink-0 rounded-md" />
      ) : logoUrl && logoUrl !== failedLogoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element -- workspace logo can use an external host
        <img src={logoUrl} alt="" width={24} height={24} className="size-6 shrink-0 rounded-md object-contain"
          onError={() => setFailedLogoUrl(logoUrl)} />
      ) : (
        <Image src={logoImg} alt="" width={24} height={24} unoptimized className="size-6 shrink-0 rounded-md" />
      )}
      {!compact && (isPending ? <Skeleton className="h-3.5 w-20" /> : <span className="truncate">{name}</span>)}
    </Link>
  );
}
