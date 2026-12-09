"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, MessageCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { WazzupChatButton } from "@/components/WazzupChatButton";
import { WazzupFrame } from "@/components/WazzupFrame";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useMe } from "@/hooks/useAuth";
import { useRecentDeal, useRecentDealVisit } from "@/hooks/useRecentDealVisit";
import { useGetDealDetail } from "@/hooks/useDeals";
import { DealLeftPanel } from "../../pipeline/_components/DealLeftPanel";
import { axiosInstance } from "@/lib/api";
import { cn } from "@/lib/utils";

type Client = { id: string; name: string; phone: string | null; dealId: string; avatarUrl?: string | null; lastMessage?: { text: string | null } | null };
type OpenChat = { client: Client; state: "loading" | "ready" | "error"; url?: string };

function DealDetails({ id }: { id: string }) {
  const chatT = useTranslations("chat.clients");
  const query = useGetDealDetail(id);
  const deal = query.data;

  if (query.isPending) return <p role="status" className="text-sm text-muted-foreground">{chatT("loading")}</p>;
  if (!deal || query.isError) return <Button size="sm" variant="outline" onClick={() => void query.refetch()}>{chatT("retry")}</Button>;

  return (
    <DealLeftPanel deal={deal} detailsOnly className="w-full min-w-0 max-w-none overflow-visible border-r-0 pb-0" />
  );
}

export function ClientChats() {
  const { data: me } = useMe();
  return me ? <ClientChatView key={`${me.tenantId}:${me.id}`} tenantId={me.tenantId} userId={me.id} /> : null;
}

function ClientChatView({ tenantId, userId }: { tenantId: string; userId: string }) {
  const t = useTranslations("chat.clients");
  const dealT = useTranslations("pipeline.card");
  const [search, setSearch] = useState("");
  const [chat, setChat] = useState<OpenChat | null>(null);
  useRecentDealVisit(chat?.url ? chat.client.dealId : undefined);
  const recentDealId = useRecentDeal((state) => state.id);
  const [showDeal, setShowDeal] = useState(false);
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);

  const clients = useQuery({
    queryKey: ["wazzup-clients", tenantId, userId],
    queryFn: async ({ signal }) => (await axiosInstance.get<Client[]>("wazzup/clients", { signal })).data,
    refetchInterval: 30_000,
  });
  const status = useQuery({
    queryKey: ["wazzup-status", tenantId],
    queryFn: async ({ signal }) => (await axiosInstance.get<{ connected: boolean }>("wazzup/status", { signal })).data,
  });

  useEffect(() => {
    if (!chat || !clients.data || clients.data.some((client) => client.dealId === chat.client.dealId)) return;
    pending.current?.abort();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- close the selected conversation when the server removes it from the active list
    setChat(null);
    setShowDeal(false);
  }, [chat, clients.data]);

  const query = search.trim().toLowerCase();
  const visibleClients = clients.data?.filter(({ name, phone }) =>
    name.toLowerCase().includes(query) || phone?.includes(query),
  );

  function close() {
    pending.current?.abort();
    setChat(null);
    setShowDeal(false);
  }

  async function open(client: Client) {
    pending.current?.abort();
    if (!client.phone || !status.data?.connected) {
      setChat({ client, state: "error" });
      return;
    }
    const request = new AbortController();
    pending.current = request;
    setChat({ client, state: "loading" });
    try {
      const { data } = await axiosInstance.post<{ url: string }>(
        "wazzup/chat", { kind: "deal", id: client.dealId }, { signal: request.signal },
      );
      if (!request.signal.aborted) setChat({ client, state: "ready", url: data.url });
    } catch {
      if (!request.signal.aborted) setChat({ client, state: "error" });
    }
  }

  return (
    <div className="flex min-h-0 min-w-0 flex-1">
      <aside className={cn("flex w-full shrink-0 flex-col border-r bg-background md:w-72", chat && "max-md:hidden")}>
        <div className="flex min-w-0 items-center gap-2 border-b p-2 md:block md:space-y-2 md:p-3">
          <WazzupChatButton />
          <Input className="min-w-0 max-md:h-11 max-md:text-base" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t("search")} aria-label={t("search")} />
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {clients.isPending && <p className="p-3 text-sm text-muted-foreground" role="status">{t("loading")}</p>}
          {clients.isError && <Button variant="outline" onClick={() => void clients.refetch()}>{t("retry")}</Button>}
          {visibleClients?.length === 0 && <p className="p-3 text-sm text-muted-foreground">{t(query ? "noResults" : "empty")}</p>}
          {visibleClients?.map((client) => (
            <button key={client.id} type="button" disabled={status.isPending} onClick={() => {
              if (chat?.client.id === client.id) return;
              setShowDeal(false);
              void open(client);
            }}
              aria-pressed={chat?.client.id === client.id}
              data-recent-deal={(recentDealId === client.dealId) || undefined}
              className={cn("flex w-full items-center gap-3 rounded-lg px-3 py-2 text-left hover:bg-muted", chat?.client.id === client.id && "bg-secondary text-primary")}>
              <Avatar className="size-9">
                {client.avatarUrl && <AvatarImage src={client.avatarUrl} alt="" referrerPolicy="no-referrer" />}
                <AvatarFallback>{client.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join("").toUpperCase()}</AvatarFallback>
              </Avatar>
              <span className="min-w-0">
                <span className="block truncate text-sm font-medium">{client.name}</span>
                {client.lastMessage && (
                  <span className="block truncate text-xs text-muted-foreground">{client.lastMessage.text ?? t("attachment")}</span>
                )}
              </span>
            </button>
          ))}
        </div>
      </aside>
      <section className={cn("flex min-h-0 min-w-0 flex-1 flex-col bg-background lg:flex-row", !chat && "max-md:hidden", chat?.url && "md:bg-muted/40")}>
        {chat && (
          <aside className="flex min-h-0 shrink-0 flex-col border-b bg-background lg:flex-row lg:border-b-0 lg:border-l">
            <div className="flex shrink-0 items-center lg:w-9">
              <Button size="icon" variant="ghost" className="md:hidden" aria-label={t("back")} onClick={close}><ArrowLeft /></Button>
              <Button type="button" size="icon-sm" variant="ghost" title={dealT("details")} aria-label={dealT("details")}
                className="w-full rounded-none lg:h-full"
                aria-expanded={showDeal} aria-controls="chat-deal-details"
                onClick={() => setShowDeal((expanded) => !expanded)}>
                <ChevronRight className={cn("transition-transform max-lg:rotate-90", showDeal && "rotate-180 max-lg:-rotate-90")} aria-hidden="true" />
              </Button>
            </div>
            <div id="chat-deal-details" hidden={!showDeal} className="min-h-0 max-h-[40vh] overflow-auto border-t lg:w-[360px] lg:max-h-none lg:border-t-0 lg:border-l">
              {showDeal && <DealDetails key={chat.client.dealId} id={chat.client.dealId} />}
            </div>
          </aside>
        )}
        {chat?.url ? (
          <div className="flex min-h-0 min-w-0 flex-1 lg:order-first lg:grow-0 lg:basis-[720px]">
            <WazzupFrame key={chat.client.id} className="min-h-0 w-full border-0 bg-background" url={chat.url} />
          </div>
        ) : (
          <div className="m-auto flex max-w-sm flex-col items-center gap-3 p-6 text-center text-sm text-muted-foreground lg:order-first">
            <MessageCircle aria-hidden="true" />
            <p role="status">{!chat ? t("select") : chat.state === "loading" ? t("loading") :
              !chat.client.phone ? t("noPhone") : status.data?.connected === false ? t("disconnected") : t("error")}</p>
            {chat?.state === "error" && chat.client.phone && status.data?.connected &&
              <Button variant="outline" onClick={() => void open(chat.client)}>{t("retry")}</Button>}
          </div>
        )}
      </section>
    </div>
  );
}
