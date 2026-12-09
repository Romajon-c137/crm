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
  LayoutGrid,
  BarChart2,
  Settings,
  LogOut,
  ListTodo,
  MessagesSquare,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, usePathname } from "@/i18n/navigation";
import { useTranslations } from "next-intl";
import { useSearchParams } from "next/navigation";
import { closestCenter, DndContext, KeyboardSensor, MouseSensor, TouchSensor, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { arrayMove, SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { cn } from "@/lib/utils";
import { Badge } from "./ui/badge";
import { useAbility } from "@/hooks/useAbility";
import { useLogout, useMe } from "@/hooks/useAuth";
import { useWorkspace } from "@/hooks/useWorkspace";
import { useChannels } from "@/hooks/useChat";
import { useChatSocketContext } from "@/hooks/useChatSocket";
import { isDesktopOnlyRoute } from "@/lib/mobileAccess";

import { WorkspaceBrand } from "@/components/workspace-navigation";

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

function SortableTile({ id, children }: { id: string; children: React.ReactNode }) {
  const { listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }}
      {...listeners} className={cn("relative min-w-0", isDragging && "z-10 rounded-lg bg-sidebar shadow-md")}>
      {children}
    </div>
  );
}

type SidebarItem = { key: string; path: string; icon: typeof LayoutGrid; label: string };

function SidebarTiles({ items, storageKey, isMobile, render }: {
  items: SidebarItem[];
  storageKey: string;
  isMobile: boolean;
  render: (item: SidebarItem) => React.ReactNode;
}) {
  const [savedOrder, setSavedOrder] = useState<string[]>([]);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { delay: 240, tolerance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 240, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  useEffect(() => {
    try {
      const value: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
      if (Array.isArray(value)) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- read browser preferences after hydration
        setSavedOrder([...new Set(value.filter((entry): entry is string => typeof entry === "string"))]);
      }
    } catch { /* The default order is usable when storage is unavailable. */ }
  }, [storageKey]);

  const byId = new Map(items.map((item) => [item.key, item]));
  const ids = [...new Set([...savedOrder.filter((id) => byId.has(id)), ...byId.keys()])];
  const visibleIds = ids.filter((id) => !isMobile || isMobileSidebarItem(byId.get(id)!));

  function reorder({ active, over }: DragEndEvent) {
    if (!over || active.id === over.id) return;
    const from = ids.indexOf(String(active.id));
    const to = ids.indexOf(String(over.id));
    if (from < 0 || to < 0) return;
    const reordered = arrayMove(ids, from, to);
    setSavedOrder(reordered);
    try {
      localStorage.setItem(storageKey, JSON.stringify(reordered));
    } catch { /* Keep the new order for the current view. */ }
  }

  return (
    <nav id="sidebar-nav" className="grid grid-cols-1 gap-1">
      <DndContext id="sidebar-dnd" sensors={sensors} collisionDetection={closestCenter} onDragEnd={reorder}>
        <SortableContext items={visibleIds} strategy={verticalListSortingStrategy}>
          {visibleIds.map((id) => {
            const item = byId.get(id)!;
            return (
              <SortableTile key={id} id={id}>
                {render(item)}
              </SortableTile>
            );
          })}
        </SortableContext>
      </DndContext>
    </nav>
  );
}

function isMobileSidebarItem(item: SidebarItem) {
  return item.key !== "team" && !isDesktopOnlyRoute(item.path);
}

export function AppSidebar() {
  const { mutate: logout } = useLogout();
  const { data: me } = useMe();
  const { can } = useAbility();
  const { data: workspace } = useWorkspace();
  const { data: channels } = useChannels();
  const { soundEnabled, toggleSound } = useChatSocketContext();
  const pathName = usePathname();
  const settingsTab = useSearchParams().get("tab");
  const t = useTranslations("sidebar");
  const { isMobile, setOpenMobile } = useSidebar();
  const previousPath = useRef(pathName);
  const totalUnread = channels?.reduce((sum, channel) => sum + channel.unreadCount, 0) ?? 0;
  const canReadDeals = !me || can("read", "Deal");
  const crmActive = pathName.startsWith("/pipeline") || pathName.startsWith("/contacts");

  useEffect(() => {
    if (previousPath.current === pathName) return;
    previousPath.current = pathName;
    setOpenMobile(false);
  }, [pathName, setOpenMobile]);

  const items: SidebarItem[] = [
    { key: "chat", path: "/chat", icon: MessagesSquare, label: t("nav.chat") },
    ...((canReadDeals || can("read", "Contact"))
      ? [{ key: "crm", path: canReadDeals ? "/pipeline" : "/contacts", icon: LayoutGrid, label: "CRM" }]
      : []),
    { key: "tasks", path: "/tasks", icon: ListTodo, label: t("nav.tasks") },
    { key: "team", path: "/settings", icon: Users, label: t("nav.team") },
    { key: "reports", path: "/reports", icon: BarChart2, label: t("nav.reports") },
    { key: "settings", path: "/settings", icon: Settings, label: t("nav.settings") },
  ];

  function tile({ key, path, icon: Icon, label }: (typeof items)[number]) {
    const inTeam = pathName === "/settings" && settingsTab === "members";
    const active = key === "crm" ? crmActive
      : key === "team" ? inTeam
      : key === "settings" ? pathName === path && !inTeam
      : pathName === path || pathName.startsWith(`${path}/`);
    return (
      <Link key={key} href={key === "team" ? "/settings?tab=members" : key === "settings" ? "/settings?tab=workspace-info" : path} onClick={() => setOpenMobile(false)} aria-label={label}
        draggable={false} title={label} aria-current={active ? "page" : undefined}
        className={cn(
          "group/tile flex min-w-0 flex-col items-center gap-0.5 rounded-lg px-0.5 py-1 text-center text-xs font-semibold outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
          active ? "bg-primary/5 text-primary ring-1 ring-inset ring-primary/30" : "text-foreground hover:bg-muted/60",
          (key === "team" || isDesktopOnlyRoute(path)) && "max-md:hidden",
        )}>
        <span className={cn(
          "relative grid place-items-center rounded-2xl",
          "size-10",
          active ? "bg-secondary text-primary" : "bg-muted text-muted-foreground group-hover/tile:text-foreground",
        )}>
          <Icon size={22} aria-hidden="true" />
          {key === "chat" && totalUnread > 0 && (
            <Badge variant="destructive" className="absolute -top-1 -right-1 h-5 min-w-5 rounded-full px-1 text-[10px]">
              {totalUnread > 99 ? "99+" : totalUnread}
            </Badge>
          )}
        </span>
        <span className="max-w-full wrap-anywhere">{label}</span>
      </Link>
    );
  }

  return (
    <Sidebar collapsible="offcanvas" className="border-border">
      <SidebarHeader className="shrink-0 items-center gap-1 border-b border-border px-1 py-2">
        <WorkspaceBrand compact tile />
        <Badge variant="secondary" className="h-[18px] rounded-full px-1.5 text-[10px] text-primary">
          {workspace?.plan ? capitalize(workspace.plan) : t("planFree")}
        </Badge>
      </SidebarHeader>
      <SidebarContent className="gap-1 px-1 py-1.5">
        {me && (
          <SidebarTiles key={`${me.tenantId}:${me.id}`} storageKey={`nstore:sidebar-order:${me.tenantId}:${me.id}`}
            items={items} isMobile={isMobile} render={tile} />
        )}
      </SidebarContent>
      <SidebarFooter className="items-center border-t border-border px-1 py-2">
        <Avatar className="size-7 shrink-0" title={me?.name}>
          {me?.avatarUrl && <AvatarImage src={me.avatarUrl} alt={me?.name ?? ""} />}
          <AvatarFallback className="border-0 bg-secondary text-[11px] font-semibold text-primary">
            {getInitials(me?.name) || "NM"}
          </AvatarFallback>
        </Avatar>
        <div className="flex flex-wrap justify-center">
          <Button type="button" variant="ghost" size="icon-xs" onClick={toggleSound}
            aria-label={t(soundEnabled ? "soundOff" : "soundOn")} title={t(soundEnabled ? "soundOff" : "soundOn")}
            className="text-muted-foreground">
            {soundEnabled ? <Volume2 aria-hidden="true" /> : <VolumeX aria-hidden="true" />}
          </Button>
          <Button type="button" variant="ghost" size="icon-xs" className="text-muted-foreground"
            aria-label={t("logout")} title={t("logout")} onClick={() => logout()}>
            <LogOut aria-hidden="true" />
          </Button>
        </div>
      </SidebarFooter>
    </Sidebar>
  );
}
