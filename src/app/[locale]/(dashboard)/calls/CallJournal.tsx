"use client";
import { VoicePlayer } from "@/components/whatsapp-chat/VoicePlayer";
import { useSwipeTabs } from "@/hooks/useSwipeTabs";
import { Skeleton } from "@/components/ui/skeleton";
import { useEffect, useRef, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { CreateDealSheet } from "../pipeline/_components/CreateDealSheet";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import {
  PhoneIncoming,
  PhoneOutgoing,
  PhoneMissed,
  Phone,
  Play,
  Copy,
  Plus,
  Moon,
  ArrowUpRight,
  CalendarDays,
  Download,
  X,
  Ellipsis,
  SlidersHorizontal,
  RefreshCw,
  Search,
  Settings2,
} from "lucide-react";
import { toast } from "sonner";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useClientCall } from "@/hooks/useClientCall";
import { useMe } from "@/hooks/useAuth";
import { usePhoneLines } from "@/hooks/usePhoneLines";
import { axiosInstance } from "@/lib/api";

type Call = {
  dealId?: string | null;
  dealNumber?: number;
  category?: string;
  outside?: boolean | null;
  callback?: Call | null;
  connectionId: string;
  callId: string;
  started: string;
  answered: string | null;
  ended: string | null;
  phone: string;
  employee: string | null;
  extension: string | null;
  direction: "inbound" | "outbound";
  contactId: string | null;
  client: string | null;
  line: string;
};
const ALL_TIME_START = "1970-01-01";

function day(value: Date) {
  return [
    value.getFullYear(),
    String(value.getMonth() + 1).padStart(2, "0"),
    String(value.getDate()).padStart(2, "0"),
  ].join("-");
}
function ago(n: number) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return day(d);
}
function result(c: Call) {
  if (c.ended)
    return c.answered
      ? "answered"
      : c.direction === "inbound"
        ? "missed"
        : "noanswer";
  if (Date.now() - Date.parse(c.started) > 86400000) return "unknown";
  return c.answered ? "talk" : "ringing";
}
function Duration({ c }: { c: Call }) {
  const live = !c.ended && result(c) !== "unknown";
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [live]);
  if (live)
    return duration(Math.max(0, now - Date.parse(c.answered || c.started)));

  if (!c.answered || !c.ended) return "";
  return duration(Date.parse(c.ended) - Date.parse(c.answered));
}
function duration(ms: number) {
  const n = Math.max(0, Math.round(ms / 1000));
  return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
}
function Recording({
  call,
  active,
  activate,
}: {
  call: Call;
  active: boolean;
  activate: () => void;
}) {
  const ru = useLocale() === "ru";
  const [src, setSrc] = useState("");
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const request = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      request.current?.abort();
      if (src) URL.revokeObjectURL(src);
    },
    [src],
  );
  useEffect(() => {
    if (!active) {
      request.current?.abort();

      setSrc("");
      setLoading(false);
    }
  }, [active]);
  async function load() {
    activate();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setFailed(false);
    try {
      const res = await axiosInstance.get<Blob>(
        "telephony/connections/" + call.connectionId + "/recording",
        {
          params: { callId: call.callId },
          signal: controller.signal,
          responseType: "blob",
          timeout: 35000,
        },
      );
      if (!res.data.type.startsWith("audio/") || !res.data.size)
        throw new Error();
      if (!controller.signal.aborted) setSrc(URL.createObjectURL(res.data));
    } catch {
      if (!controller.signal.aborted) setFailed(true);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }
  return (
    <>
      <button
        className="col-start-3 row-start-1 inline-flex items-center justify-center gap-1 rounded-lg bg-primary/10 text-primary hover:bg-primary/15 transition-colors text-[11px] font-semibold h-9 px-2 max-[360px]:px-1"
        disabled={loading}
        aria-label={
          src ? (ru ? "Закрыть" : "Close") : ru ? "Слушать" : "Listen"
        }
        onClick={src ? () => setSrc("") : load}
      >
        {loading ? (
          <RefreshCw size={14} className="animate-spin" />
        ) : src ? (
          <X size={15} />
        ) : (
          <Play size={12} fill="currentColor" />
        )}
        <span className="max-[360px]:hidden">
          {src ? (ru ? "Закрыть" : "Close") : ru ? "Слушать" : "Listen"}
        </span>
      </button>
      {src && (
        <div className="col-span-full row-start-5 flex items-center justify-between gap-2 border-t pt-1 mt-1">
          <div className="flex-1 min-w-0">
            <VoicePlayer src={src} autoPlay />
          </div>
          <a
            className="p-2 text-primary"
            aria-label={ru ? "Скачать" : "Download"}
            href={src}
            download={"call-" + call.callId + ".mp3"}
          >
            <Download size={18} />
          </a>
        </div>
      )}
      {failed && (
        <span
          role="alert"
          className="col-span-full row-start-5 text-xs text-muted-foreground"
        >
          {ru
            ? "Запись недоступна. Попробуйте позже."
            : "Recording unavailable. Try again later."}
        </span>
      )}
    </>
  );
}
function DealAction({ call: c, close }: { call: Call; close: () => void }) {
  const client = useQueryClient();
  function change(open: boolean) {
    if (!open) {
      void client.invalidateQueries({ queryKey: ["telephony", "journal"] });
      close();
    }
  }
  return (
    <CreateDealSheet
      open
      onOpenChange={change}
      defaultContact={
        c.contactId ? { id: c.contactId, name: c.client || c.phone } : undefined
      }
      defaultPhone={!c.contactId ? c.phone : undefined}
    />
  );
}
const dealActionStyle =
  "row-start-1 col-start-4 grid place-items-center size-9 rounded-lg bg-primary/10 text-primary hover:bg-primary/15 transition-colors";
function CallCard({
  jump,
  call: c,
  active,
  activate,
}: {
  jump: (call: Call) => void;
  call: Call;
  active: boolean;
  activate: () => void;
}) {
  const t = useTranslations("telephony"),
    locale = useLocale();
  const requestCall = useClientCall(c.phone);
  const inbound = c.direction === "inbound";
  const ru = locale === "ru";
  const [deal, setDeal] = useState(false);
  const [more, setMore] = useState(false);

  const status = result(c),
    miss = status === "missed",
    answered = status === "answered";
  const Icon = miss ? PhoneMissed : inbound ? PhoneIncoming : PhoneOutgoing;
  const label = ru
    ? inbound
      ? "Входящий"
      : "Исходящий"
    : inbound
      ? "Incoming"
      : "Outgoing";
  const outcome = ru
    ? miss
      ? "Пропущен"
      : answered
        ? "Отвечен"
        : t(status)
    : t(status);
  const agent = c.employee || (c.extension ? "#" + c.extension : c.line);
  const route = inbound ? c.phone + " → " + agent : agent + " → " + c.phone;
  const stamp = new Date(c.started);
  return (
    <article
      id={"call-" + c.connectionId + ":" + c.callId}
      className="rounded-xl border bg-card overflow-hidden"
    >
      <div className="grid grid-cols-[auto_minmax(0,1fr)_auto_auto] gap-x-1.5 px-2.5 py-2 sm:px-4 sm:gap-x-3 items-start">
        <time
          className="col-start-1 row-start-1 text-sm font-semibold tabular-nums pt-px"
          dateTime={c.started}
        >
          {stamp.toLocaleTimeString(locale, {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </time>
        <div className="col-start-2 row-start-1 min-w-0">
          {c.client && c.contactId ? (
            <Link
              className="block truncate font-semibold text-base leading-5 hover:text-primary"
              href={"/contacts/" + c.contactId}
            >
              {c.client}
            </Link>
          ) : (
            <button
              type="button"
              className="block text-left hover:text-primary font-semibold text-base leading-5 break-all tabular-nums"
              onClick={requestCall}
              disabled={!requestCall}
            >
              {c.phone}
            </button>
          )}
          <button
            type="button"
            className="block text-left hover:text-primary text-[11px] text-muted-foreground leading-4 break-words"
            title={route}
            onClick={requestCall}
            disabled={!requestCall}
          >
            {route}
          </button>
        </div>
        {c.ended && <Recording call={c} active={active} activate={activate} />}
        {c.dealId ? (
          <Link
            href={`/pipeline/${c.dealId}`}
            className={dealActionStyle}
            aria-label={
              (ru ? "Открыть сделку" : "Open deal") +
              (c.dealNumber ? " №" + c.dealNumber : "")
            }
          >
            <ArrowUpRight size={20} />
          </Link>
        ) : (
          <button
            type="button"
            className={dealActionStyle}
            aria-label={ru ? "Создать сделку" : "Create deal"}
            onClick={() => setDeal(true)}
          >
            <Plus size={20} />
          </button>
        )}
        <div className="col-span-full row-start-2 flex items-center gap-1.5 mt-1 text-xs text-muted-foreground">
          <span className="inline-flex items-center gap-1">
            <Icon size={14} className="text-primary" />
            <span className="max-md:sr-only">{label}</span>
          </span>
          <span aria-hidden>·</span>
          <span
            className={
              c.category === "missed" ? "font-medium text-destructive" : ""
            }
          >
            {c.category === "outside"
              ? ru
                ? "Нерабочее время"
                : "After hours"
              : c.category === "returned"
                ? ru
                  ? "Обработан"
                  : "Handled"
                : outcome}
          </span>
          {c.outside && c.category !== "outside" && (
            <Moon
              size={13}
              aria-label={ru ? "Вне графика" : "After hours"}
              className="text-muted-foreground"
            />
          )}
          <span className="ml-auto text-xs text-muted-foreground tabular-nums font-normal">
            <Duration c={c} />
          </span>
          <button
            className="px-2 py-1 text-muted-foreground"
            aria-label={ru ? "Действия" : "Actions"}
            aria-expanded={more}
            onClick={() => setMore(!more)}
          >
            <Ellipsis size={17} />
          </button>
        </div>
        {miss && c.callback && (
          <div className="col-span-full row-start-3 text-xs font-medium">
            <button
              className="text-primary underline underline-offset-2 py-1"
              onClick={() => c.callback && jump(c.callback)}
            >
              {ru ? "Перезвонили" : "Called back"} ·{" "}
              {new Date(c.callback.started).toLocaleTimeString(locale, {
                hour: "2-digit",
                minute: "2-digit",
              })}{" "}
              ↗
            </button>
          </div>
        )}
        {deal && !c.dealId && (
          <DealAction call={c} close={() => setDeal(false)} />
        )}
      </div>
      {more && (
        <div className="border-t flex flex-wrap gap-2 items-center p-2">
          <div className="basis-full text-xs text-muted-foreground">
            {c.line} · {c.employee} {c.extension && "#" + c.extension}{" "}
            {c.dealNumber && " · №" + c.dealNumber}
          </div>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t("copy")}
            onClick={() =>
              navigator.clipboard.writeText(c.phone).then(
                () => toast.success(t("copied")),
                () => toast.error(t("error")),
              )
            }
          >
            <Copy />
          </Button>
          <Button
            disabled={!requestCall}
            onClick={requestCall}
            className="min-h-10 flex-1 sm:flex-none"
          >
            <Phone />
            {t("call")}
          </Button>
        </div>
      )}
    </article>
  );
}
function CallSkeleton() {
  return (
    <div role="status" aria-busy="true" className="space-y-2 py-2">
      {Array.from({ length: 6 }, (_, i) => (
        <div
          key={i}
          className="rounded-xl border bg-card p-3 flex gap-3 items-start"
        >
          <Skeleton className="h-4 w-10" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-2/3" />
            <Skeleton className="h-3 w-full" />
            <Skeleton className="h-3 w-1/2" />
          </div>
          <Skeleton className="size-9" />
        </div>
      ))}
    </div>
  );
}
export function CallJournal({ contactId }: { contactId?: string }) {
  const t = useTranslations("telephony"),
    locale = useLocale();
  const me = useMe(),
    admin = me.data?.role === "ADMIN",
    lines = usePhoneLines(!!me.data);
  const enabled = !!lines.data?.some((l) => l.enabled && l.verified);
  // Deal panels hide date controls. Always show the contact's full history.
  const [from, setFrom] = useState(() => contactId ? ALL_TIME_START : ago(0));
  const [selectedEnd, setTo] = useState(() => ago(0));
  const to = contactId ? ago(0) : selectedEnd;
  const [filter, setFilter] = useState("all"),
    [search, setSearch] = useState(""),
    [open, setOpen] = useState(""),
    [dates, setDates] = useState(false);
  const start = new Date(from + "T00:00:00"),
    end = new Date(to + "T00:00:00");
  end.setDate(end.getDate() + 1);
  const valid = start < end;
  const [term, setTerm] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setTerm(search), 300);
    return () => clearTimeout(timer);
  }, [search]);
  const scope = JSON.stringify([from, to, filter, term]);
  const [position, move] = useState({ scope, page: 1 });
  if (position.scope !== scope) move({ scope, page: 1 });
  const page = position.scope === scope ? position.page : 1;
  const top = useRef<HTMLDivElement>(null);
  const cache = useQueryClient();
  const journal = (filter: string, page: number) => ({
    queryKey: [
      "telephony",
      "journal",
      JSON.stringify([from, to, filter, term]),
      page,
      contactId,
      me.data?.tenantId,
      me.data?.id,
    ],
    staleTime: 5000,
    queryFn: async ({ signal }: { signal: AbortSignal }) =>
      (
        await axiosInstance.get<{
          items: Call[];
          total: number;
          counts: Record<string, number>;
          outsidePending: number;
        }>("telephony/journal", {
          params: {
            from: start.toISOString(),
            until: end.toISOString(),
            page,
            filter,
            search: term,
            contactId,
          },
          signal,
        })
      ).data,
  });
  const calls = useQuery({
    ...journal(filter, page),
    enabled: enabled && valid,
    refetchInterval: 10000,
  });
  const total = calls.data?.total ?? 0,
    pages = Math.max(1, Math.ceil(total / 25));
  if (calls.data && page > pages) move({ scope, page: pages });
  const go = (page: number) => {
    move({ scope, page });
    top.current?.scrollTo(0, 0);
  };
  const pager = (
    <nav className="flex items-center justify-center gap-2 text-sm">
      <Button
        variant="outline"
        size="sm"
        disabled={page <= 1}
        onClick={() => go(page - 1)}
      >
        {locale === "ru" ? "Назад" : "Prev"}
      </Button>
      <span>
        {page} / {pages} · {total}
      </span>
      <Button
        variant="outline"
        size="sm"
        disabled={page >= pages}
        onClick={() => go(page + 1)}
      >
        {locale === "ru" ? "Далее" : "Next"}
      </Button>
    </nav>
  );
  const period = scope + ":" + page;
  const data = calls.data?.items;
  const [snapshot, setSnapshot] = useState<{
    period: string;
    data?: Call[];
    added: Set<Call>;
  }>({ period, added: new Set() });
  if (snapshot.data !== data || snapshot.period !== period) {
    const added = new Set<Call>();
    if (page === 1 && snapshot.period === period && snapshot.data && data) {
      const known = new Set(
        snapshot.data.map((c) => c.connectionId + ":" + c.callId),
      );
      for (const c of data) {
        if (
          !known.has(c.connectionId + ":" + c.callId) &&
          Date.now() - Date.parse(c.started) < 120000
        )
          added.add(c);
      }
    }
    setSnapshot({ period, data: data, added });
  }
  const rows = data ?? [];
  const tabs = [
    "all",
    "missed",
    "returned",
    "outside",
    "inbound",
    "outbound",
    "answered",
  ] as const;
  const index = tabs.findIndex((k) => k === filter);

  const strip = useRef<HTMLDivElement>(null);
  const swipe = useSwipeTabs(index, tabs.length, selectTab);
  const previous = useRef(filter);
  function selectTab(next: number) {
    if (next < 0 || next >= tabs.length || next === index) return;
    setTarget("");
    setOpen("");
    setFilter(tabs[next]);
  }
  useEffect(() => {
    const rail = strip.current;
    const selected = rail?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (!rail || !selected) return;
    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const rect = selected.getBoundingClientRect(),
      bounds = rail.getBoundingClientRect();
    if (rect.left < bounds.left || rect.right > bounds.right)
      rail.scrollBy({
        left: rect.left - bounds.left + (rect.width - bounds.width) / 2,
        behavior: reduce ? "instant" : "smooth",
      });
    if (previous.current !== filter) {
      previous.current = filter;
      top.current?.scrollTo({ top: 0 });
    }
  }, [filter, index, enabled]);
  const counters = useRef<typeof calls.data>(undefined);
  useEffect(() => {
    if (calls.data) counters.current = calls.data;
  }, [calls.data]);
  useEffect(() => {
    if (!enabled || !valid || !calls.data || term || page !== 1) return;
    const timer = setTimeout(() => {
      for (const neighbor of [tabs[index - 1], tabs[index + 1]]) {
        if (neighbor)
          void cache.prefetchQuery({ ...journal(neighbor, 1), retry: false });
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [
    cache,
    enabled,
    valid,
    index,
    from,
    to,
    term,
    page,
    contactId,
    me.data?.tenantId,
    me.data?.id,
    !!calls.data,
  ]);
  const [expanded, setExpanded] = useState(false);
  const [target, setTarget] = useState("");
  function jump(call: Call) {
    if (contactId) {
      setFrom(ALL_TIME_START);
      setTo(ago(0));
      setFilter("all");
      move({
        scope: JSON.stringify([ALL_TIME_START, ago(0), "all", ""]),
        page: 1,
      });
      setTarget("call-" + call.connectionId + ":" + call.callId);
      return;
    }
    const date = day(new Date(call.started));
    setFrom(date);
    setTo(date);
    setFilter("outbound");
    setSearch(call.phone);
    setTerm(call.phone);
    move({
      scope: JSON.stringify([date, date, "outbound", call.phone]),
      page: 1,
    });
    setTarget("call-" + call.connectionId + ":" + call.callId);
    setExpanded(true);
  }
  useEffect(() => {
    if (!target || !calls.data || calls.isFetching) return;
    const el = document.getElementById(target);
    if (!el && page < pages) {
      move({ scope, page: page + 1 });
      return;
    }
    setTarget("");
    if (!el) {
      toast.error(t("empty"));
      return;
    }
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.animate(
      [
        { boxShadow: "0 0 0 3px var(--primary)" },
        { boxShadow: "0 0 0 3px transparent" },
      ],
      { duration: 3000 },
    );
  }, [target, calls.data, calls.isFetching, page, pages, scope, t]);
  const settings = admin && (
    <Button asChild variant="outline">
      <Link href="/settings?tab=telephony">
        <Settings2 />
        <span className="hidden md:inline">{t("phone")}</span>
      </Link>
    </Button>
  );
  if (me.isLoading || lines.isLoading) return <CallSkeleton />;

  if (!enabled)
    return (
      <div className="p-6 space-y-4">
        <p>
          {!admin && !lines.isError
            ? locale === "ru"
              ? "Нет привязанных внутренних номеров"
              : "No linked extensions"
            : t(lines.isError ? "error" : "start")}
        </p>
        {settings}
      </div>
    );
  return (
    <div
      ref={top}
      className="flex-1 min-h-0 overflow-x-hidden overflow-y-auto bg-muted/30 pb-28"
    >
      <div className="mx-auto max-w-4xl p-2.5 md:p-4 space-y-1 md:space-y-3">
        {!contactId && (
          <header className="flex items-center gap-2">
            <h1 className="text-lg md:text-2xl font-semibold mr-auto">
              {t("title")}
            </h1>
            <Button
              variant="ghost"
              size="icon"
              aria-label={t("retry")}
              onClick={() => calls.refetch()}
              disabled={!valid}
            >
              <RefreshCw className={calls.isFetching ? "animate-spin" : ""} />
            </Button>
            <Button
              variant="outline"
              size="icon"
              aria-expanded={expanded}
              aria-label={locale === "ru" ? "Фильтры" : "Filters"}
              className="md:hidden"
              onClick={() => setExpanded(!expanded)}
            >
              <SlidersHorizontal />
            </Button>
            {settings}
          </header>
        )}
        <div
          className={
            (contactId ? "hidden" : expanded ? "flex" : "hidden md:flex") +
            " flex-wrap gap-2 items-center"
          }
        >
          <div className="relative w-full md:flex-1 md:min-w-52">
            <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
            <Input
              type="search"
              maxLength={200}
              className="pl-9 pr-10 bg-card [&::-webkit-search-cancel-button]:hidden"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("search")}
              aria-label={t("search")}
            />
            {search && (
              <button
                type="button"
                className="absolute right-0 top-0 grid size-9 place-items-center text-muted-foreground hover:text-primary"
                aria-label={locale === "ru" ? "Очистить поиск" : "Clear search"}
                onClick={() => {
                  setSearch("");
                  setTerm("");
                  setTarget("");
                }}
              >
                <X size={16} />
              </button>
            )}
          </div>
          {(
            [
              ["today", 0],
              ["week", 6],
              ["month", 29],
            ] as const
          ).map(([key, n]) => (
            <Button
              key={key}
              variant={from === ago(n) && to === ago(0) ? "secondary" : "ghost"}
              onClick={() => {
                setFrom(ago(n));
                setTo(ago(0));
              }}
            >
              {t(key)}
            </Button>
          ))}
          <Button
            variant="outline"
            aria-expanded={dates}
            onClick={() => setDates(!dates)}
          >
            <CalendarDays />
            {t("range")}
          </Button>
          <Button
            variant={from === ALL_TIME_START ? "secondary" : "ghost"}
            onClick={() => {
              setFrom(ALL_TIME_START);
              setTo(ago(0));
            }}
          >
            {locale === "ru" ? "За всё время" : "All time"}
          </Button>
          {dates && (
            <div className="flex items-center gap-1 max-w-full">
              <Input
                aria-label={t("range") + " 1"}
                type="date"
                className="w-36 min-w-0"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
              –
              <Input
                aria-label={t("range") + " 2"}
                type="date"
                className="w-36 min-w-0"
                value={to}
                onChange={(e) => setTo(e.target.value)}
              />
            </div>
          )}
        </div>
        <div
          ref={strip}
          role="group"
          aria-label={locale === "ru" ? "Статус звонка" : "Call status"}
          className="sticky top-0 z-10 grid grid-flow-col auto-cols-[minmax(max-content,1fr)] items-stretch gap-1 overflow-x-auto rounded-lg border bg-card p-1 [scrollbar-width:none]"
        >
          {tabs.map((k, i) => {
            const active = k === filter;
            const count = (calls.data ?? counters.current)?.counts?.[k];
            return (
              <button
                type="button"
                key={k}
                aria-pressed={active}
                onClick={() => selectTab(i)}
                className={
                  "inline-flex h-10 items-center justify-center gap-1.5 whitespace-nowrap rounded-md px-3 text-xs font-medium transition-colors motion-reduce:transition-none " +
                  (active
                    ? "bg-primary/10 text-primary"
                    : "text-muted-foreground hover:bg-muted hover:text-foreground")
                }
              >
                {k === "returned"
                  ? locale === "ru"
                    ? "Перезвонили"
                    : "Called back"
                  : k === "outside"
                    ? locale === "ru"
                      ? "Нерабочее время"
                      : "After hours"
                    : t(k)}
                <span
                  className={
                    "min-w-4 tabular-nums text-[11px] " +
                    (k === "missed" && count ? "text-destructive" : "")
                  }
                >
                  {count ?? "–"}
                </span>
              </button>
            );
          })}
        </div>
        <div
          {...swipe}
          className="min-h-[55dvh] space-y-2 [touch-action:pan-y_pinch-zoom]"
          aria-busy={calls.isFetching}
        >
          {valid && calls.isLoading ? (
            <CallSkeleton />
          ) : !valid || calls.isError || !rows.length ? (
            <div className="rounded-2xl border bg-card py-16 text-center text-sm text-muted-foreground">
              <Phone className="mx-auto mb-3" />
              {t(
                !valid
                  ? "invalid"
                  : calls.isError
                    ? "error"
                    : total
                      ? "nothing"
                      : "empty",
              )}
            </div>
          ) : (
            <>
              <div className="hidden md:block">{pages > 1 && pager}</div>
              {rows.map((c, index) => {
                const date = new Date(c.started),
                  key = c.connectionId + ":" + c.callId;
                const label =
                  day(date) === ago(0)
                    ? t("today")
                    : day(date) === ago(1)
                      ? t("yesterday")
                      : "";
                return (
                  <div key={key} className="!mt-2">
                    {(!index ||
                      day(date) !== day(new Date(rows[index - 1].started))) && (
                      <h2 className="py-2 text-sm font-semibold text-muted-foreground">
                        {label}{" "}
                        {date.toLocaleDateString(locale, {
                          day: "numeric",
                          month: "long",
                          year: "numeric",
                        })}
                      </h2>
                    )}
                    <div
                      className={
                        snapshot.added.has(c) ? "call-arrival" : undefined
                      }
                      onAnimationEnd={(e) => {
                        if (e.target === e.currentTarget)
                          e.currentTarget.classList.remove("call-arrival");
                      }}
                    >
                      <div>
                        <CallCard
                          jump={jump}
                          call={c}
                          active={open === key}
                          activate={() => setOpen(key)}
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
              {pages > 1 && pager}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
