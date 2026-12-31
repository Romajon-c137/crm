"use client";

import { WorkspaceOptions } from "./_components/WorkspaceOptions";
import { ContactTools } from "./_components/ContactTools";
import { DeviceOptions } from "./_components/DeviceOptions";
import { DealLayoutSettings } from "../pipeline/_components/DealLayout";
import dynamic from "next/dynamic";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import {
  ChevronDown,
  ArrowUpRight,
  Building2,
  Users,
  UserRound,
  Workflow,
  Database,
  CreditCard,
  Sparkles,
  Megaphone,
  Search,
  MessagesSquare,
} from "lucide-react";
import { useLogout, useMe } from "@/hooks/useAuth";
import { useWorkspace } from "@/hooks/useWorkspace";
import { useAbility } from "@/hooks/useAbility";
import { useIsMobile } from "@/hooks/use-mobile";
import { isDesktopOnlySettingsTab } from "@/lib/mobileAccess";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { WorkspacePushButton } from "@/components/workspace-push-button";
import { MenuSettings } from "./_components/MenuSettings";
import { TelephonySettings } from "./_components/TelephonySettings";
import { TelegramSettings } from "./_components/TelegramSettings";
import { ChatImport } from "@/components/chat-import/ChatImport";
import { PrimaryChat } from "@/components/PrimaryChat";
import { LineCard, useText } from "@/components/wa-calls/phone";
import { ChannelCatalog, ChannelHeader, catalogUrl } from "./_components/ChannelCatalog";
import "./settings.css";
import { AccountSecurity } from "./_components/AccountSecurity";
import { PhoneInvitations } from "./_components/PhoneInvitations";
import { CampaignExclusions } from "../campaigns/_components/CampaignExclusions";
import { WorkspaceInfo } from "./_components/WorkspaceInfo";
import { MembersRoles } from "./_components/MembersRoles";
import { InvitationsList } from "./_components/InvitationsList";
import { ProfileSettings } from "./_components/ProfileSettings";
import { PasswordSettings } from "./_components/PasswordSettings";
import { PipelinePreferences } from "./_components/PipelinePreferences";
import { AiIntegrationSettings } from "./_components/AiIntegrationSettings";
import { DealCreationSettings } from "./_components/DealCreationSettings";
import { DealFieldsSettings } from "./_components/DealFieldsSettings";
import { MetaWhatsappSettings } from "./_components/MetaWhatsappSettings";
import { WazzupSettings } from "./_components/WazzupSettings";

export type SettingsTab =
  | "payments"
  | "limits"
  | "dataTools"
  | "marketing"
  | "automation"
  | "ai"
  | "layout"
  | "team"
  | "company"
  | "security"
  | "routing"
  | "exclusions"
  | "import"
  | "tunnels"
  | "menu"
  | "workspace-info"
  | "members"
  | "invitations"
  | "pipeline-stages"
  | "pipelines"
  | "profile"
  | "password"
  | "language"
  | "billing"
  | "invoices"
  | "notifications"
  | "integrations"
  | "chat-import"
  | "whatsapp-calls"
  | "channel-catalog"
  | "channels"
  | "telegram"
  | "meta-whatsapp"
  | "telephony"
  | "deal-creation"
  | "deal-fields";

const ImportExcelDialog = dynamic(
  () => import("../contacts/_components/ImportExcelDialog"),
);

function ContactImport() {
  const [open, setOpen] = useState(false);
  const h = useTranslations("settingsHub");
  return (
    <div className="settings-panel flex flex-wrap items-center justify-between gap-3">
      <span className="text-muted-foreground">Excel · XLSX, XLS, CSV</span>
      <Button onClick={() => setOpen(true)}>{h("import")}</Button>
      {open && <ImportExcelDialog isOpen={open} onOpenChange={setOpen} />}
    </div>
  );
}

function Plan() {
  const workspace = useWorkspace();
  const h = useTranslations("settingsHub");
  if (workspace.isError)
    return (
      <Button onClick={() => void workspace.refetch()}>{h("retry")}</Button>
    );
  return (
    <p className="settings-panel text-lg font-semibold">
      {workspace.data?.plan === "free"
        ? h("free")
        : (workspace.data?.plan ?? "…")}
    </p>
  );
}

type Item =
  | { id: SettingsTab; label: string; view: React.ReactNode; allowed?: boolean }
  | { href: string; label: string; allowed?: boolean };
type Group = { name: string; Icon: typeof Building2; items: Item[] };

export default function SettingsPage() {
  const tr = useText();
  const h = useTranslations("settingsHub");
  const t = useTranslations("settings");
  const nav = useTranslations("sidebar.nav");
  const campaigns = useTranslations("campaigns");
  const sidebar = useTranslations("sidebar");
  const { data: me } = useMe();
  const { can } = useAbility();
  const { mutate: logout } = useLogout();
  const mobile = useIsMobile();
  const params = useSearchParams();
  const [accordion, setAccordion] = useState<{
    tab: string | null;
    name: string | null;
    query: string;
  }>();
  const [menuOpen, setMenuOpen] = useState(false);
  const [search, setSearch] = useState("");
  const opt = useTranslations("workspaceOptions");
  const workspaceQuery = useWorkspace();
  const workspace = workspaceQuery.data;
  const creation = useTranslations("dealCreation");
  const center = useTranslations("channelCenter");
  const disabled = workspace?.hiddenMenuItems ?? [];
  const admin = me?.role === "ADMIN";
  const chat = !!workspace && !disabled.includes("chat");
  const calls = !!workspace && !disabled.includes("calls");
  const manager = admin || me?.role === "MANAGER";
  const requested = params.get("tab");
  const tab = ["pipeline-stages", "routing", "tunnels"].includes(
    requested ?? "",
  )
    ? "pipelines"
    : requested === "layout"
      ? "deal-fields"
      : requested;
  const groups: Group[] = [
    {
      name: h("account"),
      Icon: UserRound,
      items: [
        { id: "profile", label: t("nav.profile"), view: <ProfileSettings /> },
        { id: "security", label: h("security"), view: <AccountSecurity /> },
        {
          id: "password",
          label: t("nav.password"),
          view: <PasswordSettings />,
        },
        {
          id: "language",
          label: opt("appearance"),
          view: (
            <div className="divide-y rounded-xl border bg-card text-sm">
              <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <span>{t("nav.language")}</span>
                <LanguageSwitcher className="w-full sm:w-48 border-border bg-background text-sm [&>svg:first-child]:hidden" />
              </div>
              <DeviceOptions />
            </div>
          ),
        },
        {
          id: "notifications",
          label: t("nav.notifications"),
          view: (
            <div className="divide-y rounded-xl border bg-card text-sm">
              <div className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
                <span>{opt("push")}</span>
                <WorkspacePushButton unavailable={h("unavailable")} />
              </div>
              <DeviceOptions reminders />
            </div>
          ),
        },
        { href: "/workspaces", label: h("workspaces") },
      ],
    },
    {
      name: h("company"),
      Icon: Building2,
      items: [
        {
          id: "workspace-info",
          label: t("nav.workspaceInfo"),
          view: <WorkspaceInfo />,
        },
        {
          id: "menu",
          label: t("nav.menu"),
          allowed: admin,
          view: <MenuSettings />,
        },
        {
          id: "company",
          label: opt("company"),
          allowed: admin,
          view: <WorkspaceOptions key={me?.tenantId} section="company" />,
        },
      ],
    },
    {
      name: h("team"),
      Icon: Users,
      items: [
        { id: "members", label: t("nav.members"), view: <MembersRoles /> },
        {
          id: "invitations",
          label: t("nav.invitations"),
          allowed: manager,
          view: (
            <div className="space-y-5">
              <PhoneInvitations admin={admin} />
              <InvitationsList />
            </div>
          ),
        },
        { href: "/roles", label: nav("roles"), allowed: manager && !mobile },
        {
          href: "/audit-logs",
          label: nav("auditLogs"),
          allowed: manager && !mobile,
        },
        {
          id: "team",
          label: opt("team"),
          allowed: admin,
          view: <WorkspaceOptions key={me?.tenantId} section="team" />,
        },
      ],
    },
    {
      name: h("sales"),
      Icon: Workflow,
      items: [
        {
          id: "pipelines",
          label: t("nav.pipelines"),
          allowed: admin,
          view: me && (
            <PipelinePreferences
              key={me.tenantId + requested}
              tenantId={me.tenantId}
              disabled={disabled}
              initialRouting={requested === "routing"}
            />
          ),
        },
        {
          id: "deal-creation",
          label: creation("settings"),
          allowed: admin,
          view: me && admin && <DealCreationSettings key={me.tenantId} tenantId={me.tenantId} />,
        },
        {
          id: "deal-fields",
          label: opt("layout"),
          view: me && (
            <DealLayoutSettings
              key={me.tenantId + ":" + me.id}
              detailsOnly={false}
              disabled={false}
            >
              {admin && <DealFieldsSettings tenantId={me.tenantId} />}
            </DealLayoutSettings>
          ),
        },
        {
          id: "automation",
          label: opt("automation"),
          allowed: admin,
          view: <WorkspaceOptions key={me?.tenantId} section="automation" />,
        },
      ],
    },
    {
      name: h("communication"),
      Icon: MessagesSquare,
      items: [
        {
          id: "channel-catalog",
          label: h("communication"),
          allowed: admin && (chat || calls),
          view: me && <ChannelCatalog key={me.tenantId} tenantId={me.tenantId} chat={chat} calls={calls} />,
        },
        {
          id: "channels",
          label: t("nav.wazzupNav"),
          allowed: admin && !!workspace,
          view: me && (
            <>{chat && <PrimaryChat provider="wazzup" tenantId={me.tenantId} />}<WazzupSettings key={me.tenantId} tenantId={me.tenantId} /></>
          ),
        },
        {
          id: "meta-whatsapp",
          label: t("metaWhatsapp.title"),
          allowed: admin && !!workspace,
          view: me && (
            <MetaWhatsappSettings key={me.tenantId} tenantId={me.tenantId} />
          ),
        },
        {
          id: "telegram",
          label: "Telegram",
          allowed: admin && chat,
          view: me && <TelegramSettings key={me.tenantId} tenantId={me.tenantId} />,
        },
        {
          id: "whatsapp-calls",
          label: tr("WhatsApp · Чаты и звонки", "WhatsApp · Chats and calls"),
          allowed: admin && (calls || chat),
          view: me && <>{chat && <PrimaryChat provider="astra" tenantId={me.tenantId} />}<LineCard key={me.tenantId} /></>,
        },
        {
          id: "telephony",
          label: t("nav.telephony"),
          allowed: admin && !!workspace,
          view: <TelephonySettings />,
        },
      ],
    },
    {
      name: h("ai"),
      Icon: Sparkles,
      items: [
        {
          id: "integrations",
          label: t("nav.integrations"),
          allowed: admin,
          view: <AiIntegrationSettings />,
        },
        {
          id: "ai",
          label: opt("ai"),
          allowed: admin,
          view: <WorkspaceOptions key={me?.tenantId} section="ai" />,
        },
      ],
    },
    {
      name: h("marketing"),
      Icon: Megaphone,
      items: [
        {
          id: "exclusions",
          label: h("stopList"),
          allowed: admin,
          view: <CampaignExclusions />,
        },
        { href: "/campaigns", label: campaigns("title"), allowed: admin },
        {
          id: "marketing",
          label: opt("marketing"),
          allowed: admin,
          view: <WorkspaceOptions key={me?.tenantId} section="marketing" />,
        },
      ],
    },
    {
      name: h("data"),
      Icon: Database,
      items: [
        {
          id: "chat-import",
          label: tr("Импорт чатов WhatsApp", "Import WhatsApp chats"),
          allowed: admin && chat,
          view: me && <ChatImport key={me.tenantId} tenantId={me.tenantId} />,
        },
        {
          id: "import",
          label: h("import"),
          allowed: can("import", "Contact"),
          view: <ContactImport />,
        },
        {
          id: "dataTools",
          label: opt("dataTools"),
          allowed: admin,
          view: me && <ContactTools tenant={me.tenantId} />,
        },
      ],
    },
    {
      name: h("subscription"),
      Icon: CreditCard,
      items: [
        { id: "billing", label: h("plan"), allowed: admin, view: <Plan /> },
        {
          id: "limits",
          label: opt("limits"),
          allowed: admin,
          view: <WorkspaceOptions key={me?.tenantId} section="limits" />,
        },
        {
          id: "payments",
          label: opt("payments"),
          allowed: admin,
          view: <WorkspaceOptions key={me?.tenantId} section="payments" />,
        },
      ],
    },
  ];
  const visible = groups
    .map((group) => ({
      ...group,
      items: group.items.filter(
        (item) =>
          item.allowed !== false &&
          !(disabled.includes("team") && group.name === h("team")) &&
          !(disabled.includes("campaigns") && group.name === h("marketing")) &&
          !(
            disabled.includes("crm") &&
            (group.name === h("sales") || group.name === h("data"))
          ) &&
          !(
            "id" in item &&
            (((item.id === "channels" || item.id === "meta-whatsapp") && disabled.includes("chat")) ||
              (item.id === "telephony" && disabled.includes("calls")) ||
              (item.id === "automation" && disabled.includes("tasks")))
          ) &&
          !("id" in item && mobile && isDesktopOnlySettingsTab(item.id)),
      ),
    }))
    .filter((group) => group.items.length);
  const current =
    visible.find((g) => g.items.some((i) => "id" in i && i.id === tab)) ??
    visible[0];
  const active =
    current?.items.find((i) => "id" in i && i.id === tab) ?? current?.items[0];
  const channelSection = current?.items.some(item => "id" in item && item.id === "channel-catalog");
  const channelRequested = ["channel-catalog", "channels", "meta-whatsapp", "telegram", "telephony", "whatsapp-calls"].includes(tab ?? "");
  const wide = channelSection || (
    active &&
    "id" in active &&
    ["members", "invitations", "pipelines", "tunnels", "dataTools"].includes(
      active.id,
    ));
  const ownHeading =
    active &&
    "id" in active &&
    [
      "profile",
      "workspace-info",
      "members",
      "password",
      "integrations",
      "meta-whatsapp",
      "channels",
      "telegram",
      "telephony",
      "whatsapp-calls",
    ].includes(active.id);
  const q = search.trim().toLowerCase();
  const matchesItem = (item: Item) => {
    const key = "id" in item ? item.id : item.href;
    const terms = [item.label, key];
    if (key === "channel-catalog" && chat) terms.push("Telegram", "WABA", "Wazzup", "Meta");
    if (key === "channel-catalog" && calls) terms.push("WhatsApp", "AstraCalls", t("nav.telephony"));
    if (key === "workspace-info") {
      for (const field of [
        "companyName",
        "industry",
        "size",
        "website",
        "address",
        "regionalTitle",
        "callsTitle",
        "callMode",
        "slugLabel",
        "uploadLogo",
      ]) {
        terms.push(t("workspace." + field));
      }
    }
    if (key === "pipelines")
      terms.push(h("routing"), h("tunnels"), "WhatsApp", t("nav.telephony"));
    if (key === "deal-fields") terms.push(t("nav.dealFields"));
    if (key === "integrations") terms.push("AI");
    if (key === "security") terms.push("Google", "email", h("phone"));
    return terms.some((term) => term.toLowerCase().includes(q));
  };
  const matches = visible.filter(
    (g) => g.name.toLowerCase().includes(q) || g.items.some(matchesItem),
  );
  const href = (item: Item) =>
    "id" in item ? "/settings?tab=" + item.id : item.href;

  const closeMenu = () => {
    setMenuOpen(false);
    setSearch("");
  };
  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-muted/40">
      <header className="flex min-h-14 shrink-0 items-center justify-between gap-3 border-b bg-card px-4 md:px-6">
        <h1 className="font-semibold">{t("title")}</h1>
        <Button variant="ghost" size="sm" onClick={() => logout()}>
          {sidebar("logout")}
        </Button>
      </header>
      <div className="relative flex min-h-0 flex-1 flex-col md:flex-row">
        <button
          type="button"
          aria-expanded={menuOpen}
          aria-controls="settings-nav"
          onClick={() => setMenuOpen(!menuOpen)}
          className="flex h-12 shrink-0 items-center justify-between border-b bg-card px-4 text-sm font-medium text-primary md:hidden"
        >
          {current?.name}
          <ChevronDown size={18} className={menuOpen ? "rotate-180" : ""} />
        </button>
        <nav
          id="settings-nav"
          aria-label={t("title")}
          className={
            (menuOpen ? "flex" : "hidden") +
            " absolute inset-x-0 bottom-0 top-12 z-20 shrink-0 flex-col gap-4 overflow-y-auto border-r bg-card p-3 pb-24 md:static md:flex md:w-60 md:pb-6 lg:w-72 lg:p-4"
          }
        >
          <label className="flex shrink-0 items-center gap-2 rounded-xl border bg-muted/50 px-3 text-muted-foreground focus-within:ring-2 focus-within:ring-primary">
            <Search size={16} />
            <input
              type="search"
              className="h-10 min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none"
              aria-label={t("nav.search")}
              placeholder={t("nav.search")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <div className="space-y-1">
            {matches.map((group) => {
              const { name, Icon, items } = group;
              const selected = group === current;
              if (items.some(item => "id" in item && item.id === "channel-catalog")) return (
                <Link key={name} href={catalogUrl} aria-current={selected ? "page" : undefined}
                  onClick={() => { setAccordion(undefined); closeMenu(); }}
                  className="flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-medium transition-colors hover:bg-muted aria-[current=page]:bg-primary/10 aria-[current=page]:text-primary">
                  <Icon size={18} aria-hidden />{name}
                </Link>
              );
              const children =
                q && !name.toLowerCase().includes(q)
                  ? items.filter(matchesItem)
                  : items;
              const expanded =
                accordion && accordion.tab === tab && accordion.query === q
                  ? accordion.name === name
                  : selected || !!q;
              return (
                <div key={name}>
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() =>
                      setAccordion({
                        tab,
                        name: expanded ? null : name,
                        query: q,
                      })
                    }
                    className={
                      "flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-medium transition-colors " +
                      (selected
                        ? "bg-primary/10 text-primary"
                        : "hover:bg-muted")
                    }
                  >
                    <Icon size={18} className="shrink-0" />
                    <span className="flex-1">{name}</span>
                    <ChevronDown
                      size={15}
                      className={
                        "motion-safe:transition-transform motion-safe:duration-200 " +
                        (expanded ? "" : "-rotate-90 text-muted-foreground")
                      }
                    />
                  </button>
                  <div
                    inert={!expanded}
                    className={
                      "grid motion-safe:transition-[grid-template-rows,opacity] motion-safe:duration-200 motion-safe:ease-in-out " +
                      (expanded
                        ? "grid-rows-[1fr] opacity-100"
                        : "grid-rows-[0fr] opacity-0")
                    }
                  >
                    <div className="min-h-0 overflow-hidden">
                      <div className="my-1 ml-5 space-y-0.5 border-l pl-3">
                        {children.map((i) => (
                          <Link
                            key={href(i)}
                            href={href(i)}
                            onClick={() => {
                              setAccordion(undefined);
                              closeMenu();
                            }}
                            aria-current={i === active ? "page" : undefined}
                            className="flex items-center justify-between gap-2 rounded-lg px-3 py-2 text-sm text-muted-foreground hover:bg-muted hover:text-foreground aria-[current=page]:bg-primary aria-[current=page]:font-medium aria-[current=page]:text-primary-foreground"
                          >
                            {i.label}
                            {"href" in i && (
                              <ArrowUpRight size={14} className="shrink-0" />
                            )}
                          </Link>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
            {!matches.length && (
              <p role="status" className="px-3 text-sm text-muted-foreground">
                {t("nav.empty")}
              </p>
            )}
          </div>
        </nav>
        {channelRequested && !channelSection ? (
          <div className="settings-content">
            <h2 className="settings-title">{h("communication")}</h2>
            {!me || (admin && workspaceQuery.isPending) ? (
              <p role="status">{center("checking")}</p>
            ) : admin && workspaceQuery.isError ? (
              <div className="flex flex-wrap items-center gap-3" role="alert">
                {center("error")}
                <Button variant="outline" disabled={workspaceQuery.isFetching} onClick={() => void workspaceQuery.refetch()}>{h("retry")}</Button>
              </div>
            ) : <p role="status">{center("access")}</p>}
          </div>
        ) : active && "id" in active && (
          <div
            key={active.id}
            className="min-h-0 min-w-0 flex-1 overflow-auto pb-24 md:pb-8"
          >
            <div className="settings-content" data-channels={channelSection || undefined} data-wide={!!wide}>
              {!ownHeading && (
                <h2 className="settings-title">{active.label}</h2>
              )}
              {(active.id === "channels" || active.id === "meta-whatsapp" || active.id === "telegram" || active.id === "telephony" || active.id === "whatsapp-calls") && (
                <ChannelHeader channel={active.id} title={active.label} />
              )}
              {active.view}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
