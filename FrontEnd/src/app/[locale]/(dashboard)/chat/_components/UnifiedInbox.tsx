"use client";
import { useEffect, useMemo, useState, type ComponentType } from "react";
import { useLocale, useFormatter } from "next-intl";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  ListFilter,
  MessageSquarePlus,
  MessagesSquare,
  Search,
  X,
} from "lucide-react";
import { ChatAvatar } from "@/components/whatsapp-chat/ChatAvatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { WhatsAppChat } from "@/components/whatsapp-chat/WhatsAppChat";
import { StartChat } from "./StartChat";
import { useChatClients, type ChatClient } from "@/lib/wazzup-cache";
import { useRecentDealVisit } from "@/hooks/useRecentDealVisit";
import { axiosInstance } from "@/lib/api";
import { cn } from "@/lib/utils";
import { Conversation, useProviderInbox } from "./MetaInbox";
import {
  clientKey,
  conversations,
  matches,
  type Channel,
  type Scope,
} from "./conversations";

type Props = {
  tenantId: string;
  userId: string;
  admin: boolean;
  Preview: ComponentType<{ last: NonNullable<ChatClient["lastMessage"]> }>;
};
export function UnifiedInbox({ tenantId, userId, admin, Preview }: Props) {
  const ru = useLocale() === "ru",
    fmt = useFormatter(),
    cache = useQueryClient(),
    params = useSearchParams();
  const t = (a: string, b: string) => (ru ? a : b);
  const scope = tenantId + ":" + userId;
  const provider = params.get("provider"),
    deal = params.get("deal");
  const [channel, setChannel] = useState<Channel | "">(
    provider === "telegram"
      ? "Telegram"
      : provider === "meta"
        ? "WhatsApp"
        : "",
  );
  const [tab, setTab] = useState<Scope>("all");
  const [query, setQuery] = useState("");
  const [selected, pick] = useState("");
  const [creating, create] = useState(false);
  const clients = useChatClients(tenantId, userId);
  const status = useQuery({
    queryKey: ["wazzup-status", tenantId],
    queryFn: async ({ signal }) =>
      (
        await axiosInstance.get<{ connected: boolean; hasHistory?: boolean }>("inbox/status", {
          signal,
        })
      ).data,
  });
  const meta = useProviderInbox(scope, false, admin),
    tg = useProviderInbox(scope, true, admin);
  const reads = useQuery({
    queryKey: ["inbox-reads", scope],
    enabled: admin,
    refetchInterval: 15000,
    queryFn: async ({ signal }) =>
      (
        await axiosInstance.get<Record<string, number>>(
          "inbox/read-positions",
          { signal },
        )
      ).data,
  });
  const rows = useMemo(
    () =>
      conversations(
        clients.data || [],
        !!(status.data?.connected || status.data?.hasHistory),
        admin ? meta.data?.messages || [] : [],
        admin ? tg.data?.messages || [] : [],
        reads.data || {},
      ),
    [clients.data, status.data, admin, meta.data, tg.data, reads.data],
  );
  const direct =
    deal && deal !== "list"
      ? clients.data?.find((c) => c.dealId === deal)
      : undefined;
  const active = rows.find(
    (r) => r.key === (direct ? clientKey(direct) : selected),
  );
  const [pickedContact, setPickedContact] = useState<ChatClient>();
  const current = direct || (pickedContact && clientKey(pickedContact) === selected ? pickedContact : active?.client);
  const opened = !!(selected || (deal && deal !== "list"));
  const thread = direct ? undefined : active?.thread;
  useRecentDealVisit(current?.dealId || active?.dealId || undefined);
  const through = thread?.last.at,
    unseen = active?.unread;
  useEffect(() => {
    if (!selected || !through || !unseen || !admin || !reads.isSuccess) return;
    let busy = false;
    function mark() {
      if (document.hidden || busy) return;
      busy = true;
      void axiosInstance
        .post("inbox/read-positions", { key: selected, at: through })
        .then(() => {
          cache.setQueryData<Record<string, number>>(
            ["inbox-reads", scope],
            (old) => ({
              ...old,
              [selected]: Math.max(old?.[selected] || 0, through!),
            }),
          );
        })
        .catch(() => {
          busy = false;
        });
    }
    mark();
    document.addEventListener("visibilitychange", mark);
    return () => document.removeEventListener("visibilitychange", mark);
  }, [admin, scope, selected, through, unseen, cache, reads.isSuccess]);
  function open(key = "", id?: string) {
    setPickedContact(undefined);
    pick(key);
    const url = new URL(location.href);
    if (id) url.searchParams.set("deal", id);
    else url.searchParams.delete("deal");
    url.searchParams.delete("provider");
    history.replaceState(null, "", url);
  }
  const visible = rows.filter((r) => matches(r, channel, tab, query));
  const sources = [clients, status, ...(admin ? [tg, meta, reads] : [])];
  const loading = sources.some((s) => s.isPending);
  const failed = sources.filter((s) => s.isError);
  const tabs: Record<Scope, string> = {
    all: t("Все", "All"),
    unread: t("Непрочитанные", "Unread"),
  };
  const unread = rows.filter(
    (r) => r.unread && (!channel || channel === r.channel),
  ).length;
  const channels = [
    "",
    "WhatsApp",
    ...(admin ? ["Telegram" as const] : []),
  ] as const;
  const channelLabel = t("Все каналы", "All channels");
  const start = t("Начать чат WhatsApp", "Start WhatsApp chat");
  const search = t("Поиск по чатам", "Search chats");
  return (
    <>
      <aside
        className={cn(
          "flex h-full min-h-0 w-full shrink-0 flex-col border-r bg-background md:w-[340px] lg:w-[384px]",
          opened && "max-md:hidden",
        )}
      >
        <div className="space-y-2 border-b p-3 md:p-4">
          <div className="flex items-center gap-2">
            <h1 className="mr-auto text-xl font-semibold">
              {t("Чаты", "Chats")}
            </h1>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size="sm"
                  variant={channel ? "secondary" : "outline"}
                  aria-label={channel || channelLabel}
                >
                  <ListFilter />
                  {channel || channelLabel}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {channels.map((c) => (
                  <DropdownMenuItem
                    key={c || "all"}
                    onSelect={() => setChannel(c)}
                  >
                    {c || channelLabel}
                    {channel === c && <Check className="ml-auto" />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            {status.data?.connected && (
              <Button
                variant="outline"
                size="icon-sm"
                aria-label={start}
                title={start}
                onClick={() => create(true)}
              >
                <MessageSquarePlus />
              </Button>
            )}
          </div>
          <div className="relative">
            <Search
              size={16}
              className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="text"
              className="px-9"
              aria-label={search}
              placeholder={search}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {query && (
              <Button
                variant="ghost"
                size="icon-sm"
                className="absolute right-1 top-1/2 -translate-y-1/2"
                aria-label={t("Очистить", "Clear")}
                onClick={() => setQuery("")}
              >
                <X />
              </Button>
            )}
          </div>
          <div
            className="flex flex-wrap gap-1"
            role="group"
            aria-label={t("Фильтры чатов", "Chat filters")}
          >
            {(Object.keys(tabs) as Scope[]).map((k) => (
              <Button
                key={k}
                size="sm"
                variant={tab === k ? "secondary" : "ghost"}
                aria-pressed={tab === k}
                onClick={() => setTab(k)}
              >
                {tabs[k]}
                {k === "unread" && unread > 0 && (
                  <span className="text-primary">{unread}</span>
                )}
              </Button>
            ))}
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain max-md:pb-[var(--nav-clearance)]">
          {!!failed.length && (
            <div className="p-3 text-sm" role="alert">
              {t("Часть данных недоступна.", "Some data is unavailable.")}{" "}
              <Button
                size="sm"
                variant="outline"
                onClick={() => failed.forEach((s) => void s.refetch())}
              >
                {t("Повторить", "Retry")}
              </Button>
            </div>
          )}
          {visible.map((r) => {
            const date = new Date(r.at);
            const last = r.thread?.last;
            return (
              <button
                key={r.key}
                className="flex w-full items-center gap-3 border-b px-4 py-3 text-left hover:bg-muted aria-pressed:bg-secondary"
                aria-pressed={r.key === active?.key}
                onClick={() => open(r.key, r.client?.dealId)}
              >
                <ChatAvatar src={r.avatar} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="flex-1 truncate font-semibold">
                      {r.name}
                    </span>
                    <time className="text-xs text-muted-foreground">
                      {fmt.dateTime(
                        date,
                        date.toDateString() === new Date().toDateString()
                          ? { hour: "2-digit", minute: "2-digit" }
                          : { day: "numeric", month: "short" },
                      )}
                    </time>
                  </span>
                  <span className="flex items-center gap-1 text-sm text-muted-foreground">
                    {r.client?.lastMessage && (
                      <Preview last={r.client.lastMessage} />
                    )}
                    {last && (
                      <Preview
                        last={{
                          text: last.text || last.filename || null,
                          type: last.kind,
                          status: last.status,
                          direction: last.outgoing ? "outbound" : "inbound",
                        }}
                      />
                    )}
                    {r.unread > 0 && (
                      <span className="ml-auto shrink-0 rounded-full bg-primary px-1.5 text-xs font-semibold leading-5 text-primary-foreground">
                        {r.unread}
                      </span>
                    )}
                  </span>
                  {last?.line && (
                    <span className="block truncate text-xs text-muted-foreground">
                      {last.line}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
          {!visible.length && (
            <p
              className="p-5 text-center text-sm text-muted-foreground"
              role="status"
            >
              {loading
                ? t("Загрузка…", "Loading…")
                : query || tab !== "all" || channel
                  ? t("Нет подходящих переписок", "No matching chats")
                  : t("Пока нет переписок", "No conversations yet")}
            </p>
          )}
          {(tg.data?.limited || meta.data?.limited) && (
            <p className="p-3 text-xs text-muted-foreground">
              {t(
                "Для некоторых каналов показаны только последние сообщения.",
                "Only recent messages are shown for some channels.",
              )}
            </p>
          )}
        </div>
      </aside>
      {creating && (
        <StartChat scope={scope} clients={clients.data || []}
          onClose={() => create(false)}
          onPick={(c) => {
            create(false);
            open(clientKey(c), c.dealId);
            setPickedContact(c);
          }}
        />
      )}
      {opened ? (
        <div
          data-deal-conversation="true"
          className="flex min-h-0 min-w-0 flex-1 flex-col"
        >
          {thread ? (
            <Conversation
              key={active!.key}
              item={thread}
              dealId={active?.dealId}
              back={() => open()}
              reload={() => void (thread.last.telegram ? tg : meta).refetch()}
            />
          ) : current?.phone && (status.data?.connected || status.data?.hasHistory) ? (
            <WhatsAppChat
              key={current.dealId || current.id}
              kind={current.dealId ? "deal" : "contact"}
              id={current.dealId || current.id}
              contact={current}
              className="h-full w-full"
              onBack={() => open()}
            />
          ) : (
            <div className="flex items-center gap-2 p-4">
              <Button
                size="icon"
                variant="ghost"
                aria-label={t("Назад", "Back")}
                onClick={() => open()}
              >
                <ArrowLeft />
              </Button>
              {loading ? "…" : t("Чат недоступен", "Chat unavailable")}
            </div>
          )}
        </div>
      ) : (
        <div className="hidden flex-1 flex-col items-center justify-center gap-3 bg-muted/30 text-sm text-muted-foreground md:flex">
          <MessagesSquare size={32} />
          {t("Выберите переписку", "Select a conversation")}
        </div>
      )}
    </>
  );
}
