"use client";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  useSidebar,
} from "@/components/ui/sidebar";
import { Avatar, AvatarFallback, AvatarImage } from "./ui/avatar";
import { Button } from "./ui/button";
import {
  ChevronDown,
  Funnel,
  BarChart2,
  Settings,
  LogOut,
  FileText,
  Shield,
  ListTodo,
  MessageSquare,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { sidebarPreference, writeSidebarPreference } from "@/lib/sidebar-preferences";
import { Link, usePathname } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { Badge } from "./ui/badge";
import { useAbility } from "@/hooks/useAbility";
import { useLogout, useMe } from "@/hooks/useAuth";
import { useWorkspace } from "@/hooks/useWorkspace";
import { useChannels } from "@/hooks/useChat";
import { useChatSocketContext } from "@/hooks/useChatSocket";
import { isDesktopOnlyRoute } from "@/lib/mobileAccess";

import { SidebarBurger, WorkspaceBrand } from "@/components/workspace-navigation";

const capitalize = (s: string) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

function getInitials(name?: string): string {
  if (!name) return "";
  const parts = name.trim().split(/\s+/);
  if (parts.length >= 2) {
    const first = parts[0][0];
    const last = parts[parts.length - 1][0];
    return (first + last).toUpperCase();
  }
  return parts[0] ? parts[0][0].toUpperCase() : '';
}

const navGroups = [
  { key: "tasks", path: "/tasks", icon: ListTodo },
  {
    key: "chat",
    path: "/chat",
    icon: MessageSquare,
  },
  {
    key: "reports",
    path: "/reports",
    icon: BarChart2,
  },
  {
    key: "administration",
    roles: ["ADMIN", "MANAGER"],
    items: [
      { icon: Shield, key: "roles", path: "/roles" },
      { icon: FileText, key: "auditLogs", path: "/audit-logs" },
    ],
  },
  {
    key: "settings",
    path: "/settings",
    icon: Settings,
  },
];
export function AppSidebar({ defaultShowMore = false }: { defaultShowMore?: boolean }) {
  const { mutate: logout } = useLogout();
  const { data: me } = useMe();
  const { can } = useAbility();
  const { data: workspace } = useWorkspace();
  const { data: channels } = useChannels();
  const { soundEnabled, toggleSound } = useChatSocketContext();
  const pathName = usePathname();
  const t = useTranslations("sidebar");
  const { open, isMobile, setOpenMobile } = useSidebar();
  const [showMore, setShowMore] = useState(defaultShowMore);
  const previousPath = useRef(pathName);
  const compact = !open && !isMobile;
  const totalUnread = channels?.reduce((sum, channel) => sum + channel.unreadCount, 0) ?? 0;
  const canReadDeals = !me || can("read", "Deal");
  const crmActive = pathName.startsWith("/pipeline") || pathName.startsWith("/contacts");

  useEffect(() => {
    if (previousPath.current === pathName) return;
    previousPath.current = pathName;
    setOpenMobile(false);
  }, [pathName, setOpenMobile]);

  const itemClass = (active: boolean) => cn(
    "flex min-w-0 items-center gap-2 rounded-lg py-2 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
    compact ? "justify-center px-1" : "px-3",
    active ? "bg-secondary text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground",
  );

  return (
    <Sidebar collapsible="icon" className="border-border">
      <SidebarHeader className="shrink-0 gap-1 border-b border-border p-2">
        <div className="flex min-h-8 items-center gap-1">
          <SidebarBurger />
          {!compact && <WorkspaceBrand />}
        </div>
        {!compact && (
          <Badge variant="secondary" className="ml-1 h-[18px] self-start rounded-full px-1.5 text-[10px] text-primary">
            {workspace?.plan ? capitalize(workspace.plan) : t("planFree")}
          </Badge>
        )}
      </SidebarHeader>
      <SidebarContent className="space-y-1 p-2">
        {(canReadDeals || can("read", "Contact")) && (
          <Link href={canReadDeals ? "/pipeline" : "/contacts"} onClick={() => setOpenMobile(false)}
            aria-label="CRM" title={compact ? "CRM" : undefined}
            aria-current={crmActive ? "page" : undefined}
            className={itemClass(crmActive)}>
            <Funnel size={16} className="shrink-0" aria-hidden="true" />
            {!compact && "CRM"}
          </Link>
        )}
        <Button type="button" variant="ghost" size="sm"
          className={cn("w-full gap-2 text-muted-foreground", !compact && "justify-start")}
          aria-label={t(showMore ? "hideSections" : "showSections")}
          title={compact ? t(showMore ? "hideSections" : "showSections") : undefined}
          aria-expanded={showMore} aria-controls="secondary-sidebar-nav" onClick={() => {
            setShowMore(!showMore);
            writeSidebarPreference(sidebarPreference.sections, !showMore);
          }}>
          <ChevronDown className={cn("transition-transform", showMore && "rotate-180")} aria-hidden="true" />
          {!compact && t(showMore ? "hideSections" : "showSections")}
        </Button>
        <nav id="secondary-sidebar-nav" hidden={!showMore} className="space-y-1">
          {navGroups.map((group) => {
            if (group.roles && (!me?.role || !group.roles.includes(me.role))) return null;
            const items = group.path && group.icon
              ? [{ key: group.key, path: group.path, icon: group.icon }]
              : group.items ?? [];
            return (
              <div key={group.key} className={cn("space-y-0.5", items.every(({ path }) => isDesktopOnlyRoute(path)) && "max-md:hidden")}>
                {!group.path && !compact && (
                  <div className="px-3 pt-2 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                    {t(`nav.${group.key}`)}
                  </div>
                )}
                {items.map(({ key, path, icon: Icon }) => {
                  const label = t(`nav.${key}`);
                  const active = pathName === path || pathName.startsWith(`${path}/`);
                  return (
                    <div key={path} className={cn("relative", isDesktopOnlyRoute(path) && "max-md:hidden")}>
                      <Link href={path} onClick={() => setOpenMobile(false)} aria-label={label}
                        aria-current={active ? "page" : undefined} title={compact ? label : undefined}
                        className={cn(itemClass(active), key === "chat" && !compact && "pr-8")}>
                        <Icon size={16} className="shrink-0" aria-hidden="true" />
                        {!compact && <span className="min-w-0 flex-1 truncate">{label}</span>}
                        {key === "chat" && totalUnread > 0 && (
                          <Badge className={cn("h-4 min-w-4 rounded-full px-1 text-[10px]", compact && "absolute right-0.5 top-0.5")}>
                            {totalUnread > 99 ? "99+" : totalUnread}
                          </Badge>
                        )}
                      </Link>
                      {key === "chat" && !compact && (
                        <Button type="button" variant="ghost" size="icon-xs" onClick={toggleSound}
                          aria-label={t(soundEnabled ? "soundOff" : "soundOn")}
                          title={t(soundEnabled ? "soundOff" : "soundOn")}
                          className="absolute right-1 top-1/2 -translate-y-1/2 text-muted-foreground max-md:min-h-0 max-md:min-w-0">
                          {soundEnabled ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
                        </Button>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })}
        </nav>
      </SidebarContent>
      <SidebarFooter className="border-t border-border p-2">
        <div className="flex min-w-0 items-center gap-1.5">
          <Avatar className="size-7 shrink-0" title={me?.name}>
            {me?.avatarUrl && <AvatarImage src={me.avatarUrl} alt={me?.name ?? ""} />}
            <AvatarFallback className="border-0 bg-[#D4E8F5] text-[11px] font-semibold text-[#1A5C7A]">
              {getInitials(me?.name) || "NM"}
            </AvatarFallback>
          </Avatar>
          {!compact && (
            <div className="min-w-0 flex-1">
              <p className="truncate text-xs font-medium text-foreground">{me?.name || t("defaultUserName")}</p>
              <p className="text-[11px] text-muted-foreground">
                {me?.role ? capitalize(me.role.toLowerCase().replaceAll("_", " ")) : t("defaultRole")}
              </p>
            </div>
          )}
          <Button type="button" variant="ghost" size="icon-xs" className="ml-auto text-muted-foreground"
            aria-label={t("logout")} title={t("logout")} onClick={() => logout()}>
            <LogOut aria-hidden="true" />
          </Button>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
