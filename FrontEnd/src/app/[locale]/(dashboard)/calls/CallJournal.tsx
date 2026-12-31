"use client";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { VideoRecordingDialog } from "@/components/wa-calls/video-recording";
import { RepeatDial, root, type JournalRow } from "@/components/wa-calls/phone";
import { VoicePlayer } from "@/components/whatsapp-chat/VoicePlayer";
import { useSwipeTabs } from "@/hooks/useSwipeTabs";
import { Skeleton } from "@/components/ui/skeleton";
import { useEffect, useRef, useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { CreateDealSheet } from "../pipeline/_components/CreateDealSheet";
import { useQueryClient, useQuery } from "@tanstack/react-query";
import {
  Video,
  PhoneCall,
  UserRound,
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

type Callback = Pick<Call, "connectionId" | "callId" | "started" | "phone">;
type Call = {
  wa?: JournalRow;
  dealId?: string | null;
  dealNumber?: number;
  category?: string;
  outside?: boolean | null;
  callback?: Callback | null;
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
function whatsappCall(row: JournalRow): Call {
  return {
    wa: row,
    connectionId: "whatsapp",
    callId: row.id,
    started: row.createdAt,
    answered: row.answeredAt ?? null,
    ended: row.endedAt,
    client: row.name ?? null,
    contactId: row.contactId ?? null,
    dealId: row.dealId,
    phone: row.phone,
    employee: row.employee ?? null,
    extension: null,
    line: row.line,
    direction: row.direction === "inbound" ? "inbound" : "outbound",
    category: row.category,
    outside: row.outside,
    callback: row.callback && {
      connectionId: "whatsapp",
      callId: row.callback.id,
      started: row.callback.started,
      phone: row.phone,
    },
  };
}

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
  if (c.wa?.status === "ended" && !c.answered) return "unknown";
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

  if (c.wa?.seconds) return duration(c.wa.seconds * 1000);
  if (!c.answered || !c.ended) return "";
  return duration(Date.parse(c.ended) - Date.parse(c.answered));
}
function duration(ms: number) {
  const n = Math.max(0, Math.round(ms / 1000));
  return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
}
const grid =
  "items-center gap-x-2 px-2 @min-[660px]:px-4 @min-[660px]:grid-cols-[3.5rem_minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)_5.5rem_2rem]";
function Recording({ call, close }: { call: Call; close: () => void }) {
  const ru = useLocale() === "ru";
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);
  const whatsapp = !!call.wa;
  useEffect(() => {
    const controller = new AbortController();
    setSrc("");
    setFailed(false);
    let url: string | undefined;
    const path = whatsapp
      ? root +
        "calls/" +
        call.callId +
        "/recordings/audio"
      : "telephony/connections/" + call.connectionId + "/recording";
    void axiosInstance
      .get<Blob>(path, {
        params: whatsapp ? undefined : { callId: call.callId },
        signal: controller.signal,
        responseType: "blob",
        timeout: 35000,
      })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        if (!data.size || (!whatsapp && !data.type.startsWith("audio/")))
          throw Error();
        url = URL.createObjectURL(data);
        setSrc(url);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [call.connectionId, call.callId, whatsapp]);
  return (
    <div className="flex items-center gap-2 border-t bg-muted/30 px-2 py-1 @min-[660px]:px-4">
      <div className="min-w-0 flex-1 text-xs text-muted-foreground [&>div]:w-full">
        {failed ? (
          ru ? (
            "Запись недоступна. Попробуйте позже."
          ) : (
            "Recording unavailable. Try again later."
          )
        ) : !src ? (
          <RefreshCw className="size-4 animate-spin" />
        ) : (
          <VoicePlayer src={src} autoPlay />
        )}
      </div>
      {src && !call.wa && (
        <a
          className="p-1 text-primary"
          aria-label={ru ? "Скачать" : "Download"}
          href={src}
          download={"call-" + call.callId + ".mp3"}
        >
          <Download size={18} />
        </a>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        onClick={close}
        aria-label={ru ? "Закрыть" : "Close"}
      >
        <X />
      </Button>
    </div>
  );
}
function DealAction({ call: c, close }: { call: Call; close: () => void }) {
  const client = useQueryClient();
  function change(open: boolean) {
    if (!open) {
      void client.invalidateQueries({
        queryKey: [c.wa ? "wa" : "telephony", "journal"],
      });
      close();
    }
  }
  return (
    <CreateDealSheet
      open
      onOpenChange={change}
      defaultContact={
        c.contactId ? { id: c.contactId, name: c.client || c.phone, phone: c.phone } : undefined
      }
      defaultPhone={!c.contactId ? c.phone : undefined}
    />
  );
}
const dealActionStyle =
  "grid place-items-center size-9 rounded-lg bg-primary/10 text-primary hover:bg-primary/15 transition-colors";
function CallCard({
  jump,
  call: c,
  active,
  activate,
}: {
  jump: (call: Callback) => void;
  call: Call;
  active: boolean;
  activate: () => void;
}) {
  const t = useTranslations("telephony"),
    locale = useLocale();
  const requestCall = useClientCall(c.wa ? null : c.phone);
  const inbound = c.direction === "inbound";
  const ru = locale === "ru";
  const [deal, setDeal] = useState(false);
  const [more, setMore] = useState(false);

  const status = result(c),
    miss = status === "missed",
    answered = status === "answered";
  const returned = c.category === "returned" || !!c.callback;
  const Icon = returned
    ? PhoneCall
    : miss
      ? PhoneMissed
      : inbound
        ? PhoneIncoming
        : PhoneOutgoing;
  const label = ru
    ? inbound
      ? "Входящий"
      : "Исходящий"
    : inbound
      ? "Incoming"
      : "Outgoing";
  const reasons: Record<string, string> = {
    busy: ru ? "Занято" : "Busy",
    failed: ru ? "Ошибка" : "Failed",
    declined: ru ? "Отклонён" : "Declined",
    cancelled: ru ? "Отменён" : "Cancelled",
    ended: ru ? "Завершён" : "Ended",
  };
  const outcome =
    (c.wa && reasons[c.wa.status]) ||
    (ru ? (miss ? "Пропущен" : answered ? "Отвечен" : t(status)) : t(status));
  const agent = c.employee || (c.extension ? "#" + c.extension : c.line);
  const stamp = new Date(c.started);
  const videoCall = !!c.wa?.video;
  // A video call must open its video recording dialog even when all that
  // survived is the separately labelled audio fallback. Never select MP3
  // solely because it happens to be ready first.
  const ready = c.wa
    ? videoCall
      ? !!c.answered && !!c.ended || c.wa.files.length > 0
      : c.wa.files.some(f => f.kind === "audio" && f.status === "ready")
    : !!(c.ended && c.answered);
  const pending = c.wa?.files.some((f) =>
    ["pending", "processing"].includes(f.status),
  );
  const color = returned
    ? "text-emerald-600 dark:text-emerald-400"
    : miss
      ? "text-destructive"
      : "text-muted-foreground";
  const state =
    c.category === "outside"
      ? ru
        ? "Нерабочее время"
        : "After hours"
      : returned
        ? ru
          ? "Перезвонили"
          : "Called back"
        : outcome;
  const actions = ru ? "Действия" : "Actions";
  return (
    <article
      id={"call-" + c.connectionId + ":" + c.callId}
      className="border-b bg-card"
    >
      <div
        className={
          grid +
          " grid relative min-h-[70px] grid-cols-[minmax(0,1fr)_auto] grid-rows-[auto_auto] py-2 hover:bg-muted/40 @min-[660px]:min-h-[65px] @min-[660px]:grid-rows-1"
        }
      >
        <time
          className={
            "col-start-2 text-right text-xs tabular-nums text-muted-foreground @min-[660px]:col-start-1 @min-[660px]:row-span-1 @min-[660px]:self-center @min-[660px]:text-left @min-[660px]:text-[13px] " +
            (ready || pending
              ? "row-start-1 self-end"
              : "row-span-2 row-start-1")
          }
          dateTime={c.started}
        >
          {stamp.toLocaleTimeString(locale, {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </time>
        <div className="col-start-1 row-span-2 row-start-1 flex min-w-0 items-center gap-2 @min-[660px]:col-start-2 @min-[660px]:row-span-1 @min-[660px]:gap-3">
          <button
            type="button"
            title={label + " · " + actions}
            aria-label={label + " · " + actions}
            aria-expanded={more}
            onClick={() => setMore(!more)}
            className={
              "grid size-9 shrink-0 place-items-center rounded-full after:absolute after:inset-0 " +
              (returned
                ? "bg-emerald-500/10 " + color
                : miss
                  ? "bg-destructive/10 " + color
                  : "bg-primary/10 text-primary")
            }
          >
            <Icon size={18} />
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-1 text-[15px] font-medium @min-[660px]:text-sm">
              {c.wa?.video && <Video size={14} className="shrink-0" />}
              {c.client && c.contactId ? (
                <Link
                  className="relative truncate hover:text-primary"
                  href={"/contacts/" + c.contactId}
                >
                  {c.client}
                </Link>
              ) : (
                <span className="truncate">{c.client || c.phone}</span>
              )}
              {c.outside && (
                <Moon size={13} className="shrink-0 text-muted-foreground" />
              )}
            </div>
            {c.client && (
              <div className="hidden truncate text-xs text-muted-foreground @min-[660px]:block">
                {c.phone}
              </div>
            )}
            <div
              className={"mt-1 truncate text-xs @min-[660px]:hidden " + color}
            >
              {state}
              <span className="text-muted-foreground"> · {agent}</span>
            </div>
          </div>
        </div>
        <div className="hidden min-w-0 items-center gap-2 text-[13px] text-muted-foreground @min-[660px]:flex">
          <span className="grid size-6 shrink-0 place-items-center rounded-full bg-muted">
            <UserRound size={15} />
          </span>
          <span className="truncate" title={agent}>
            {agent}
          </span>
        </div>
        <div
          className={
            "hidden items-center gap-2 text-[13px] @min-[660px]:flex " + color
          }
        >
          <span className="size-1.5 shrink-0 rounded-full bg-current" />
          {state}
        </div>
        <div className="col-start-2 row-start-2 justify-self-end self-start text-xs tabular-nums text-muted-foreground @min-[660px]:col-start-5 @min-[660px]:row-start-1 @min-[660px]:justify-self-start @min-[660px]:self-center @min-[660px]:text-[13px]">
          {ready ? (
            <button
              className="group relative flex min-h-8 items-center gap-1 @min-[660px]:gap-2"
              aria-expanded={active}
              aria-label={
                active ? (ru ? "Закрыть" : "Close")
                  : videoCall ? (ru ? "Смотреть видеозапись" : "Watch video recording")
                  : ru ? "Слушать" : "Listen"
              }
              onClick={activate}
            >
              <span
                className={
                  "grid size-6 place-items-center rounded-full group-hover:bg-primary group-hover:text-primary-foreground @min-[660px]:size-8 " +
                  (active
                    ? "bg-primary text-primary-foreground"
                    : "bg-primary/10 text-primary")
                }
              >
                {active ? (
                  <X size={14} />
                ) : (
                  <Play size={12} fill="currentColor" />
                )}
              </span>
              <Duration c={c} />
            </button>
          ) : pending ? (
            <RefreshCw size={15} className="animate-spin" />
          ) : !c.ended && status !== "unknown" ? (
            <Duration c={c} />
          ) : (
            <span className="hidden @min-[660px]:inline">—</span>
          )}
        </div>
        <button
          className="relative hidden size-8 place-items-center rounded-md text-muted-foreground hover:bg-muted @min-[660px]:grid"
          aria-label={actions}
          aria-expanded={more}
          onClick={() => setMore(!more)}
        >
          <Ellipsis size={18} />
        </button>
      </div>
      {active && ready && (c.wa?.video
        ? <VideoRecordingDialog call={c.wa} close={activate} />
        : <Recording call={c} close={activate} />)}
      {deal && !c.dealId && (
        <DealAction call={c} close={() => setDeal(false)} />
      )}
      {more && (
        <div className="border-t flex flex-wrap gap-2 items-center p-2">
          <div className="basis-full text-xs text-muted-foreground">
            {label} · {c.phone} · {c.line} {c.employee && "· " + c.employee}{" "}
            {c.extension && "#" + c.extension}{" "}
            {c.dealNumber && " · №" + c.dealNumber}
          </div>
          {c.dealId ? (
            <Link
              href={`/pipeline/${c.dealId}`}
              className={dealActionStyle}
              aria-label={ru ? "Открыть сделку" : "Open deal"}
            >
              <ArrowUpRight size={20} />
            </Link>
          ) : (
            <button
              className={dealActionStyle}
              aria-label={ru ? "Создать сделку" : "Create deal"}
              onClick={() => setDeal(true)}
            >
              <Plus size={20} />
            </button>
          )}
          {c.callback && (
            <Button
              variant="link"
              onClick={() => c.callback && jump(c.callback)}
            >
              {ru ? "Перезвонили" : "Called back"} ·{" "}
              {new Date(c.callback.started).toLocaleTimeString(locale, {
                hour: "2-digit",
                minute: "2-digit",
              })}{" "}
              ↗
            </Button>
          )}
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
          {c.wa ? (
            <RepeatDial phone={c.phone} name={c.wa.name} avatar={c.wa.avatar} video={c.wa.video} />
          ) : (
            <Button
              disabled={!requestCall}
              onClick={requestCall}
              className="min-h-10 flex-1 sm:flex-none"
            >
              <Phone />
              {t("call")}
            </Button>
          )}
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
export function CallJournal({
  contactId,
  whatsapp = false,
  focused,
  jumpTo,
}: {
  contactId?: string;
  whatsapp?: boolean;
  focused?: string;
  jumpTo?: { id: string; at: number };
}) {
  const t = useTranslations("telephony"),
    locale = useLocale();
  const me = useMe(),
    admin = me.data?.role === "ADMIN",
    lines = usePhoneLines(!!me.data && !whatsapp);
  const enabled =
    whatsapp || !!lines.data?.some((l) => l.enabled && l.verified);
  // Deal panels hide date controls. Always show the contact's full history.
  const initialDay = jumpTo ? day(new Date(jumpTo.at)) : ago(0);
  const [from, setFrom] = useState(() =>
    contactId || focused ? ALL_TIME_START : initialDay,
  );
  const [selectedEnd, setTo] = useState(initialDay);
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
  const [kind, setKind] = useState("");
  const [employee, setEmployee] = useState("");
  const [employeeInput, setEmployeeInput] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setEmployee(employeeInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [employeeInput]);
  const scope = JSON.stringify([from, to, filter, term, kind, employee]);
  const [position, move] = useState({ scope, page: 1 });
  if (position.scope !== scope) move({ scope, page: 1 });
  const page = position.scope === scope ? position.page : 1;
  const top = useRef<HTMLDivElement>(null);
  const cache = useQueryClient();
  const journal = (filter: string, page: number) => ({
    queryKey: [
      whatsapp ? "wa" : "telephony",
      "journal",
      focused,
      kind,
      employee,
      JSON.stringify([from, to, filter, term]),
      page,
      contactId,
      me.data?.tenantId,
      me.data?.id,
    ],
    staleTime: 5000,
    queryFn: async ({ signal }: { signal: AbortSignal }) => {
      if (whatsapp) {
        const { data } = await axiosInstance.get<{
          items: JournalRow[];
          total: number;
          counts: Record<string, number>;
        }>(root + "calls", {
          params: {
            from: start.toISOString(),
            to: end.toISOString(),
            page,
            filter,
            callId: focused,
            q: term,
            kind: kind || undefined,
            employee: employee || undefined,
          },
          signal,
        });
        return {
          total: data.total,
          counts: data.counts,
          items: data.items.map(whatsappCall),
        };
      }
      return (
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
      ).data;
    },
  });
  const calls = useQuery({
    ...journal(filter, page),
    enabled: enabled && valid,
    refetchInterval: whatsapp ? 15000 : 10000,
  });
  const { refetch } = calls;
  useEffect(() => {
    if (!whatsapp || !valid) return;
    const refresh = () => void refetch({ cancelRefetch: false });
    window.addEventListener("wa-change", refresh);
    return () => window.removeEventListener("wa-change", refresh);
  }, [whatsapp, valid, refetch]);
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
    if (whatsapp || !enabled || !valid || !calls.data || term || page !== 1)
      return;
    const timer = setTimeout(() => {
      for (const neighbor of [tabs[index - 1], tabs[index + 1]]) {
        if (neighbor)
          void cache.prefetchQuery({ ...journal(neighbor, 1), retry: false });
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [
    cache,
    whatsapp,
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
  const [target, setTarget] = useState(
    jumpTo ? "call-whatsapp:" + jumpTo.id : "",
  );
  function jump(call: Callback) {
    if (focused) {
      window.history.pushState(null, "", "?waCall=" + call.callId);
      return;
    }
    if (contactId) {
      setFrom(ALL_TIME_START);
      setTo(ago(0));
      setFilter("all");
      move({
        scope: JSON.stringify([ALL_TIME_START, ago(0), "all", "", "", ""]),
        page: 1,
      });
      setTarget("call-" + call.connectionId + ":" + call.callId);
      return;
    }
    setKind("");
    setEmployeeInput("");
    setEmployee("");
    const date = day(new Date(call.started));
    setFrom(date);
    setTo(date);
    setFilter("outbound");
    setSearch(call.phone);
    setTerm(call.phone);
    move({
      scope: JSON.stringify([date, date, "outbound", call.phone, "", ""]),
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
    if (whatsapp) {
      el.animate(
        [
          { backgroundColor: "transparent" },
          { backgroundColor: "#fef3c7", color: "#422006" },
          { backgroundColor: "transparent" },
        ],
        {
          duration: 350,
          iterations: matchMedia("(prefers-reduced-motion: reduce)").matches
            ? 1
            : 2,
          delay: 300,
        },
      );
      return;
    }
    el.animate(
      [
        { boxShadow: "0 0 0 3px var(--primary)" },
        { boxShadow: "0 0 0 3px transparent" },
      ],
      { duration: 3000 },
    );
  }, [target, calls.data, calls.isFetching, page, pages, scope, t, whatsapp]);
  const settings = admin && !whatsapp && (
    <Button asChild variant="outline">
      <Link href="/settings?tab=telephony">
        <Settings2 />
        <span className="hidden md:inline">{t("phone")}</span>
      </Link>
    </Button>
  );
  if (me.isLoading || (!whatsapp && lines.isLoading)) return <CallSkeleton />;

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
        {focused && (
          <Link
            href="/calls?journal=whatsapp"
            className="inline-flex py-2 text-sm text-primary underline"
          >
            {locale === "ru" ? "Все звонки WhatsApp" : "All WhatsApp calls"}
          </Link>
        )}
        {!contactId && !focused && (
          <header className="flex items-center gap-2">
            <h1 className="text-lg md:text-2xl font-semibold mr-auto">
              {t("title")}
              {whatsapp && " WhatsApp"}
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
            (contactId || focused
              ? "hidden"
              : expanded
                ? "flex"
                : "hidden md:flex") + " flex-wrap gap-2 items-center"
          }
        >
          <div
            className={
              whatsapp ? "flex w-full flex-wrap gap-2 items-center" : "contents"
            }
          >
            <div
              className={
                whatsapp
                  ? "relative w-full md:flex-1 md:min-w-72"
                  : "relative w-full md:flex-1 md:min-w-52"
              }
            >
              <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
              <Input
                type="search"
                maxLength={whatsapp ? 80 : 200}
                className="pl-9 pr-10 bg-card [&::-webkit-search-cancel-button]:hidden"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={
                  whatsapp
                    ? locale === "ru"
                      ? "Имя, номер или сотрудник"
                      : "Name, phone or employee"
                    : t("search")
                }
                aria-label={t("search")}
              />
              {search && (
                <button
                  type="button"
                  className="absolute right-0 top-0 grid size-9 place-items-center text-muted-foreground hover:text-primary"
                  aria-label={
                    locale === "ru" ? "Очистить поиск" : "Clear search"
                  }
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
            {whatsapp && (
              <>
                <Input
                  className="min-w-0 flex-1 basis-32 bg-card"
                  placeholder={locale === "ru" ? "Сотрудник" : "Employee"}
                  aria-label={locale === "ru" ? "Сотрудник" : "Employee"}
                  maxLength={100}
                  value={employeeInput}
                  onChange={(e) => setEmployeeInput(e.target.value)}
                />
                <Select
                  value={kind || "all"}
                  onValueChange={(value) =>
                    setKind(value === "all" ? "" : value)
                  }
                >
                  <SelectTrigger
                    className="bg-card"
                    aria-label={locale === "ru" ? "Тип звонка" : "Call type"}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">
                      {locale === "ru" ? "Все типы" : "All types"}
                    </SelectItem>
                    <SelectItem value="audio">
                      {locale === "ru" ? "Аудио" : "Audio"}
                    </SelectItem>
                    <SelectItem value="video">
                      {locale === "ru" ? "Видео" : "Video"}
                    </SelectItem>
                  </SelectContent>
                </Select>
              </>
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
          className="@container min-h-[55dvh] [touch-action:pan-y_pinch-zoom]"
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
              <div
                className={
                  grid +
                  " hidden py-3 text-xs font-medium text-muted-foreground @min-[660px]:grid"
                }
              >
                {(locale === "ru"
                  ? ["Время", "Клиент", "Сотрудник", "Статус", "Запись"]
                  : ["Time", "Client", "Employee", "Status", "Recording"]
                ).map((text) => (
                  <span key={text}>{text}</span>
                ))}
              </div>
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
                  <div key={key}>
                    {(!index ||
                      day(date) !== day(new Date(rows[index - 1].started))) && (
                      <h2 className="rounded-md bg-muted px-2 py-2 text-xs font-medium text-muted-foreground @min-[660px]:px-4">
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
                          activate={() => setOpen(open === key ? "" : key)}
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
