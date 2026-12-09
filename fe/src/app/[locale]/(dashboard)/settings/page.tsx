"use client";

import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { Languages } from "lucide-react";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import {
  Building2, Users, Mail, User, Lock, CreditCard, FileText, Bell, Puzzle, BarChart2, Workflow, Shield,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import { useLogout, useMe } from "@/hooks/useAuth";
import { MOBILE_BREAKPOINT } from "@/hooks/use-mobile";
import { DesktopOnlyStub } from "@/components/desktop-only";
import { isDesktopOnlySettingsTab } from "@/lib/mobileAccess";
import { parseSettingsTabParam } from "@/lib/aiAnalyzeState";
import { Link } from "@/i18n/navigation";

import { WorkspaceInfo } from "./_components/WorkspaceInfo";
import { MembersRoles }  from "./_components/MembersRoles";
import { InvitationsList } from "./_components/InvitationsList";
import { ProfileSettings } from "./_components/ProfileSettings";
import { PasswordSettings } from "./_components/PasswordSettings";
import { PipelinesSettings } from "./_components/PipelinesSettings";
import { AiIntegrationSettings } from "./_components/AiIntegrationSettings";
import { DealFieldsSettings } from "./_components/DealFieldsSettings";
import { WazzupSettings } from "./_components/WazzupSettings";

// ── Nav structure ─────────────────────────────────────────────────────────────
export type SettingsTab =
  | "workspace-info" | "members" | "invitations" | "pipeline-stages" | "pipelines"
  | "profile" | "password" | "language"
  | "billing" | "invoices"
  | "notifications" | "integrations" | "channels" | "deal-fields";

const NAV_GROUPS: {
  labelKey: string;
  // adminOnly items are hidden from other roles and while the user loads
  items: { id: SettingsTab; labelKey: string; Icon: typeof Building2; adminOnly?: boolean }[];
}[] = [
  {
    labelKey: "groupWorkspace",
    items: [
      { id: "workspace-info", labelKey: "workspaceInfo", Icon: Building2 },
      { id: "members",        labelKey: "members",       Icon: Users      },
      { id: "invitations",    labelKey: "invitations",   Icon: Mail       },
      { id: "pipelines", labelKey: "pipelines", Icon: Workflow, adminOnly: true },
      { id: "deal-fields", labelKey: "dealFields", Icon: FileText, adminOnly: true },
    ],
  },
  {
    labelKey: "groupAccount",
    items: [
      { id: "profile",  labelKey: "profile",  Icon: User },
      { id: "password", labelKey: "password", Icon: Lock },
      { id: "language", labelKey: "language", Icon: Languages },
    ],
  },
  {
    labelKey: "groupBilling",
    items: [
      { id: "billing",  labelKey: "billing",  Icon: CreditCard },
      { id: "invoices", labelKey: "invoices", Icon: FileText   },
    ],
  },
  {
    labelKey: "groupSystem",
    items: [
      { id: "notifications", labelKey: "notifications", Icon: Bell   },
      { id: "integrations",  labelKey: "integrations",  Icon: Puzzle, adminOnly: true },
      { id: "channels", labelKey: "wazzupNav", Icon: Puzzle, adminOnly: true },
    ],
  },
];

// ── Placeholder for unbuilt tabs ───────────────────────────────────────────────
function ComingSoonContent({ label }: { label: string }) {
  const t = useTranslations("settings");
  return (
    <div className="flex flex-col items-center justify-center" style={{ minHeight: 420 }}>
      <div className="size-14 rounded-full flex items-center justify-center mb-4 bg-[#EEEDFE] dark:bg-secondary">
        <BarChart2 size={24} className="text-[#534AB7] dark:text-primary" />
      </div>
      <p className="text-[#1A1A18] dark:text-foreground mb-1.5" style={{ fontSize: 15, fontWeight: 600 }}>{label}</p>
      <p className="text-[#6B6B67] dark:text-muted-foreground" style={{ fontSize: 13 }}>{t("comingSoon")}</p>
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────
export default function SettingsPage() {
  const t = useTranslations("settings");
  const sidebarT = useTranslations("sidebar.nav");
  const [activeTab, setActiveTab] = useState<SettingsTab>("workspace-info");
  const query = useSearchParams().toString();
  const { data: me } = useMe();
  const { mutate: logout } = useLogout();
  const logoutT = useTranslations("sidebar");
  const isAdmin = me?.role === "ADMIN";
  const canManage = isAdmin || me?.role === "MANAGER";

  // Вкладка из ссылки (?tab=integrations, например из подсказки у кнопки AI) и,
  // на телефоне, замена недоступной стартовой вкладки на profile.
  useEffect(() => {
    const requested = parseSettingsTabParam(
      query,
      [...NAV_GROUPS.flatMap((g) => g.items.map((i) => i.id)), "pipeline-stages"],
    );
    const isPhone = window.innerWidth < MOBILE_BREAKPOINT;
    if (requested || isPhone) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- sync the requested tab with the viewport after hydration
      setActiveTab((tab) => {
        const next = requested === "pipeline-stages" ? "pipelines" : requested ?? tab;
        return isPhone && isDesktopOnlySettingsTab(next) ? "profile" : next;
      });
    }
  }, [query]);

  const activeItem = NAV_GROUPS.flatMap((g) => g.items).find((i) => i.id === activeTab);
  const activeLabel = activeItem ? t(`nav.${activeItem.labelKey}`) : "";

  return (
    <div className="flex flex-col flex-1 min-w-0 overflow-hidden">

      {/* ── Top bar ─────────────────────────────────────────────────────────── */}
      <header
        className="shrink-0 border-b border-[#E8E7E2] dark:border-border bg-white dark:bg-card flex items-center px-6 gap-3 max-md:hidden"
        style={{ height: 56 }}
      >
        <h1 className="text-[#1A1A18] dark:text-foreground tracking-tight" style={{ fontSize: 15, fontWeight: 600, lineHeight: 1 }}>
          {t("title")}
        </h1>
      </header>

      {/* ── Body ─────────────────────────────────────────────────────────────── */}
      <div className="flex flex-1 overflow-hidden bg-[#F8F8F7] dark:bg-background max-md:flex-col">

        {/* ── Settings sub-nav ────────────────────────────────────────────────── */}
        <aside
          className="shrink-0 overflow-y-auto border-r border-[#E8E7E2] dark:border-border bg-white dark:bg-card hidden md:block md:w-[220px]"
        >
          <div className="p-4">
            <p className="text-[#1A1A18] dark:text-foreground mb-4" style={{ fontSize: 16, fontWeight: 500 }}>{t("title")}</p>

            <div className="flex flex-col gap-5">
              {NAV_GROUPS.map((group) => (
                <div
                  key={group.labelKey}
                  className={cn(group.items.every((item) => isDesktopOnlySettingsTab(item.id)) && "max-md:hidden")}
                >
                  {/* Group label */}
                  <p
                    className="text-[#6B6B67] dark:text-muted-foreground mb-1.5 tracking-wider"
                    style={{ fontSize: 10, fontWeight: 600, textTransform: "uppercase" }}
                  >
                    {t(`nav.${group.labelKey}`)}
                  </p>

                  {/* Items */}
                  <div className="flex flex-col gap-0.5">
                    {group.items.filter((item) => !item.adminOnly || isAdmin).map(({ id, labelKey, Icon }) => {
                      const active = activeTab === id;
                      return (
                        <button
                          key={id}
                          onClick={() => {
                            setActiveTab(id);
                            const url = new URL(window.location.href);
                            url.searchParams.set("tab", id);
                            window.history.replaceState(null, "", url);
                          }}
                          className={cn(
                            "flex items-center gap-2 w-full px-2.5 py-2 rounded-lg transition-colors text-left cursor-pointer",
                            isDesktopOnlySettingsTab(id) && "max-md:hidden",
                            active
                              ? "bg-[#EEEDFE] dark:bg-secondary text-[#534AB7] dark:text-primary"
                              : "text-[#6B6B67] dark:text-muted-foreground hover:bg-[#F8F8F7] dark:hover:bg-muted hover:text-[#1A1A18] dark:hover:text-foreground"
                          )}
                          style={{ fontSize: 13, fontWeight: active ? 500 : 400, border: "none" }}
                        >
                          <Icon size={15} strokeWidth={active ? 2.2 : 1.8} />
                          {t(`nav.${labelKey}`)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              {canManage && (
                <div className="max-md:hidden">
                  <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {sidebarT("administration")}
                  </p>
                  <div className="flex flex-col gap-0.5">
                    {[
                      { href: "/roles", label: sidebarT("roles"), Icon: Shield },
                      { href: "/audit-logs", label: sidebarT("auditLogs"), Icon: FileText },
                    ].map(({ href, label, Icon }) => (
                      <Link key={href} href={href} className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-[13px] text-muted-foreground hover:bg-muted hover:text-foreground">
                        <Icon size={15} strokeWidth={1.8} aria-hidden="true" />
                        {label}
                      </Link>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </aside>

        {/* ── Settings content ─────────────────────────────────────────────────── */}
        <main className="min-h-0 flex-1 overflow-y-auto p-3 md:p-6">
          <div className="mb-3 flex items-center gap-2 md:hidden">
            <select aria-label={t("title")} value={activeTab}
              className="min-h-11 min-w-0 flex-1 rounded-md border bg-background px-2 text-base"
              onChange={(event) => {
                const id = event.target.value as SettingsTab;
                setActiveTab(id);
                const url = new URL(window.location.href);
                url.searchParams.set("tab", id);
                window.history.replaceState(null, "", url);
              }}>
              {NAV_GROUPS.flatMap((group) => group.items)
                .filter(({ id, adminOnly }) => !isDesktopOnlySettingsTab(id) && (!adminOnly || isAdmin))
                .map(({ id, labelKey }) => <option key={id} value={id}>{t(`nav.${labelKey}`)}</option>)}
            </select>
            <button type="button" className="min-h-11 rounded-md px-2 text-sm text-muted-foreground" onClick={() => logout()}>
              {logoutT("logout")}
            </button>
          </div>
          {isDesktopOnlySettingsTab(activeTab) && (
            <div className="flex min-h-[320px] flex-col md:hidden">
              <DesktopOnlyStub />
            </div>
          )}
          <div className={cn(isDesktopOnlySettingsTab(activeTab) && "contents max-md:hidden")}>
            {activeTab === "workspace-info" && <WorkspaceInfo />}
            {activeTab === "members"        && <MembersRoles />}
            {activeTab === "invitations"    && <InvitationsList />}
            {activeTab === "profile"        && <ProfileSettings />}
            {activeTab === "language" && <div className="grid max-w-sm gap-3"><h2 className="text-sm font-semibold">{activeLabel}</h2><LanguageSwitcher /></div>}
            {activeTab === "password"       && <PasswordSettings />}
            {activeTab === "pipelines" && isAdmin && <PipelinesSettings />}
            {activeTab === "deal-fields" && isAdmin && me && <DealFieldsSettings key={me.tenantId} tenantId={me.tenantId} />}
            {activeTab === "integrations"   && isAdmin && <AiIntegrationSettings />}
            {activeTab === "channels" && isAdmin && me && <WazzupSettings key={me.tenantId} tenantId={me.tenantId} />}
            {!["workspace-info", "members", "invitations", "pipeline-stages", "pipelines", "profile", "password", "language", "integrations", "channels", "deal-fields"].includes(activeTab) && (
              <ComingSoonContent label={activeLabel} />
            )}
          </div>
        </main>

      </div>
    </div>
  );
}
