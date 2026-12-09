"use client";

import { LayoutGrid, MessagesSquare } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { useAbility } from "@/hooks/useAbility";
import { useMe } from "@/hooks/useAuth";
import { useChannels } from "@/hooks/useChat";
import { cn } from "@/lib/utils";

export function MobileWorkspaceNavigation() {
  const t = useTranslations("mobileWorkspace");
  const pathname = usePathname();
  const { data: me } = useMe();
  const { can } = useAbility();
  const { data: channels } = useChannels();
  const canReadDeals = !me || can("read", "Deal");
  const unread = channels?.reduce((total, channel) => total + channel.unreadCount, 0) ?? 0;
  const crmActive = ["/pipeline", "/contacts", "/reports", "/dashboard", "/tasks", "/activities"]
    .some((route) => pathname === route || pathname.startsWith(`${route}/`));
  const chatActive = pathname === "/chat" || pathname.startsWith("/chat/");
  const item = "flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring";

  return (
    <nav aria-label={t("navigation")} className="flex min-h-14 shrink-0 gap-2 border-t bg-background px-2 pt-1 pb-[max(0.25rem,env(safe-area-inset-bottom))] md:hidden print:hidden">
      {(canReadDeals || can("read", "Contact")) && (
        <Link href={canReadDeals ? "/pipeline" : "/contacts"} aria-current={crmActive ? "page" : undefined}
          className={cn(item, crmActive && "bg-secondary text-primary")}>
          <LayoutGrid size={20} aria-hidden="true" />CRM
        </Link>
      )}
      <Link href="/chat" aria-current={chatActive ? "page" : undefined} className={cn(item, chatActive && "bg-secondary text-primary")}>
        <span className="relative">
          <MessagesSquare size={20} aria-hidden="true" />
          {unread > 0 && <span className="absolute -top-1 -right-3 rounded-full bg-destructive px-1 text-[10px] leading-4 text-white">{unread > 99 ? "99+" : unread}</span>}
        </span>
        {t("chats")}
      </Link>
    </nav>
  );
}
