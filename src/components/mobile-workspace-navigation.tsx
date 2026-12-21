"use client";

import { usePhoneLines } from "@/hooks/usePhoneLines";
import {useState} from "react";
import { ChevronUp, LayoutGrid, MessagesSquare, Phone } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { useAbility } from "@/hooks/useAbility";
import { useMe } from "@/hooks/useAuth";
import { useChannels } from "@/hooks/useChat";
import { cn } from "@/lib/utils";

import { useWorkspace } from "@/hooks/useWorkspace";

export function MobileWorkspaceNavigation() {
  const t = useTranslations("mobileWorkspace");
  const pathname = usePathname();
  const { data: me } = useMe();
  const lineQuery = usePhoneLines(!!me);
  const showCalls = lineQuery.data?.some(line => line.enabled && line.verified) ?? false;
  const callsActive = pathname === "/calls";
  const callsLabel = useTranslations("telephony")("title");
  const { can } = useAbility();
  const { data: channels } = useChannels();
  const canReadDeals = !me || can("read", "Deal");
  const unread = channels?.reduce((total, channel) => total + channel.unreadCount, 0) ?? 0;
  const crmActive = ["/pipeline", "/contacts", "/reports", "/tasks", "/activities"]
    .some((route) => pathname === route || pathname.startsWith(`${route}/`));
  const chatActive = pathname === "/chat" || pathname.startsWith("/chat/");
  const { data: workspace } = useWorkspace();
  const hidden = workspace?.hiddenMenuItems ?? [];
  const [expanded,toggle]=useState(false);
  const more=useTranslations("workspaceOptions")("hiddenItems");
  const enabled = [
    { key: "crm", enabled: canReadDeals || can("read", "Contact"), active: crmActive },
    { key: "chat", enabled: true, active: chatActive },
    { key: "calls", enabled: showCalls, active: callsActive },
  ].filter(entry => entry.enabled && !hidden.includes(entry.key));
  const folded=enabled.some(e=>hidden.includes("more:"+e.key));
  const visible=enabled.filter(e=>expanded||!hidden.includes("more:"+e.key));
  const count=visible.length+Number(folded);
  if (!count||!workspace) return null;
  const activeIndex = visible.findIndex(entry => entry.active);
  const has = (key: string) => visible.some(entry => entry.key === key);
  const item = "relative flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-full px-2 py-1 text-xs font-medium text-muted-foreground focus-visible:outline-2 focus-visible:outline-ring";

  return (
    <nav aria-label={t("navigation")} data-workspace-nav
      className="fixed inset-x-4 bottom-[calc(0.75rem+env(safe-area-inset-bottom,0px))] z-40 mx-auto flex max-w-md rounded-full border border-[#DCE7F5] bg-white p-1 shadow-[0_5px_22px_rgba(24,53,102,0.16)] md:hidden print:hidden">
      <span aria-hidden className="pointer-events-none absolute inset-1">
        <span className={cn("block h-full rounded-full bg-[#E8F0FF] transition-[transform,opacity] duration-300 ease-out motion-reduce:transition-none",
          activeIndex < 0 && "opacity-0")}
          style={{ width: `${100 / count}%`, transform: `translateX(${Math.max(0, activeIndex) * 100}%)` }} />
      </span>
      {has("crm") && (
        <Link href={canReadDeals ? "/pipeline" : "/contacts"} aria-current={crmActive ? "page" : undefined}
          className={cn(item, crmActive && "text-primary")}>
          <LayoutGrid size={20} aria-hidden="true" />CRM
        </Link>
      )}
      {has("chat") && <Link href="/chat" aria-current={chatActive ? "page" : undefined} className={cn(item, chatActive && "text-primary")}>
        <span className="relative">
          <MessagesSquare size={20} aria-hidden="true" />
          {unread > 0 && <span className="absolute -top-1 -right-3 rounded-full bg-destructive px-1 text-[10px] leading-4 text-white">{unread > 99 ? "99+" : unread}</span>}
        </span>
        {t("chats")}
      </Link>}
      {has("calls") && <Link href="/calls" aria-current={callsActive ? "page" : undefined} className={cn(item, callsActive && "text-primary")}>
        <Phone size={20} aria-hidden="true" />{callsLabel}
      </Link>}
      {folded&&<button type="button" className={item} aria-label={more} aria-expanded={expanded} onClick={()=>toggle(v=>!v)}><ChevronUp size={18} className={cn("motion-safe:transition-transform",expanded&&"rotate-180")}/></button>}
    </nav>
  );
}
