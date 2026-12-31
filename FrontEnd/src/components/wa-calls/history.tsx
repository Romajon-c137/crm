"use client";
import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@/i18n/navigation";
import { useLocale } from "next-intl";
import {
  ArrowUpRight,
  Phone,
  PhoneIncoming,
  PhoneOutgoing,
  PhoneMissed,
  Video,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogTrigger,
  DialogDescription,
} from "@/components/ui/dialog";
import { VoicePlayer } from "@/components/whatsapp-chat/VoicePlayer";
import { axiosInstance } from "@/lib/api";
import { useMe } from "@/hooks/useAuth";
import { RepeatDial, Row, root, usePhone, useText } from "./phone";
import { VideoRecordingAction } from "./video-recording";

export function AudioFile({
  id,
  preload = false,
}: {
  id: string;
  preload?: boolean;
}) {
  const t = useText();
  const [src, setSrc] = useState("");
  const [requested, request] = useState(preload);
  const [error, setError] = useState(false);
  useEffect(() => {
    if (!requested) return;
    const controller = new AbortController();
    let url: string | undefined;
    void axiosInstance
      .get(root + "calls/" + id + "/recordings/audio", {
        responseType: "blob",
        signal: controller.signal,
      })
      .then(({ data }) => {
        if (controller.signal.aborted) return;
        url = URL.createObjectURL(data);
        setSrc(url);
      })
      .catch(() => {
        if (controller.signal.aborted) return;
        setError(true);
        request(false);
      });
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, requested]);
  return src ? (
    <VoicePlayer src={src} autoPlay={!preload} />
  ) : (
    <Button
      variant="outline"
      disabled={requested}
      onClick={() => request(true)}
    >
      {requested
        ? t("Загрузка…", "Loading…")
        : error
          ? t("Ошибка записи", "Recording error")
          : t("Слушать", "Play")}
    </Button>
  );
}
export function History({
  callId,
  contactId,
  dealId,
  chat = false,
}: {
  callId?: string;
  contactId?: string;
  dealId?: string;
  chat?: boolean;
}) {
  const { line } = usePhone(),
    me = useMe().data,
    t = useText(),
    locale = useLocale();
  const [page, move] = useState(1);
  const result = useQuery({
    queryKey: [
      "wa",
      me?.tenantId,
      me?.id,
      callId,
      contactId,
      dealId,
      chat,
      page,
    ],
    enabled: !!line?.enabled,
    refetchInterval: (query) =>
      query.state.data?.items.some(
        (r: Row) =>
          ["starting", "ringing", "accepting", "connected"].includes(
            r.status,
          ) ||
          r.files.some((f) => ["pending", "processing"].includes(f.status)),
      )
        ? 5000
        : false,
    gcTime: 0,
    queryFn: async () => {
      const params: Record<string, unknown> = {
        callId,
        contactId,
        dealId,
        page,
        chat: chat ? "1" : undefined,
      };
      return (
        await axiosInstance.get<{ items: Row[]; more: boolean }>(
          root + "calls",
          { params },
        )
      ).data;
    },
  });
  if (!line?.enabled || (!result.data?.items.length && page === 1)) return null;
  const statuses: Record<string, string> = {
    ended: t("Завершён", "Ended"),
    missed: t("Пропущен", "Missed"),
    completed: t("Завершён", "Completed"),
    busy: t("Занято", "Busy"),
    failed: t("Ошибка", "Failed"),
    declined: t("Отклонён", "Declined"),
    cancelled: t("Отменён", "Cancelled"),
    unanswered: t("Нет ответа", "No answer"),
    connected: t("Разговор", "Connected"),
    ringing: t("Вызов", "Ringing"),
    accepting: t("Ответ", "Answering"),
    starting: t("Соединение", "Connecting"),
  };
  const directions = {
    inbound: t("Входящий", "Incoming"),
    outbound: t("Исходящий", "Outgoing"),
  };
  return (
    <section
      className={
        "flex flex-col gap-2 overflow-auto bg-background p-2 md:gap-4 md:p-4 " +
        (chat ? "max-h-36 shrink-0" : "")
      }
    >
      <strong>{t("Звонки WhatsApp", "WhatsApp calls")}</strong>
      {callId && (
        <Link
          className="w-fit text-sm text-primary underline"
          href="/calls?journal=whatsapp"
        >
          {t("Все звонки WhatsApp", "All WhatsApp calls")}
        </Link>
      )}
      {result.isError
        ? t("Не удалось загрузить", "Load failed")
        : result.isPending
          ? "…"
          : !result.data.items.length
            ? t("Нет звонков", "No calls")
            : result.data.items.map((r) => (
                <article
                  className="flex flex-wrap items-center gap-2 rounded-xl border p-2 text-sm md:gap-4 md:p-4"
                  key={r.id}
                >
                  {r.video ? <Video /> : <Phone />}
                  <strong>
                    {r.name} {r.phone}
                  </strong>
                  <time>{new Date(r.createdAt).toLocaleString(locale)}</time>
                  <span>
                    {directions[r.direction as keyof typeof directions]} ·{" "}
                    {statuses[r.status]} · {Math.floor(r.seconds / 60)}:
                    {String(r.seconds % 60).padStart(2, "0")}
                  </span>
                  <span>{r.employee}</span>
                  {r.video
                    ? (r.seconds > 0 || r.files.length > 0) && <VideoRecordingAction call={r} />
                    : r.files.filter(f => f.kind === "audio").map(f =>
                      f.status === "ready" ? (
                        <AudioFile key={f.kind} id={r.id} />
                      ) : (
                        <span key={f.kind}>
                          {["pending", "processing"].includes(f.status)
                            ? t("Обрабатывается", "Processing")
                            : t("Ошибка записи", "Recording error")}
                        </span>
                      ),
                    )}
                  <RepeatDial phone={r.phone} name={r.name} avatar={r.avatar} video={r.video} />
                </article>
              ))}
      {(page > 1 || result.data?.more) && (
        <div className="flex items-center gap-2">
          <Button disabled={page === 1} onClick={() => move(page - 1)}>
            ←
          </Button>
          {page}
          <Button disabled={!result.data?.more} onClick={() => move(page + 1)}>
            →
          </Button>
        </div>
      )}
    </section>
  );
}

export function useChatCalls(
  kind: "deal" | "contact",
  id: string,
  messages: { sentAt: string }[],
  older: boolean,
  search: string,
  phone?: string | null,
) {
  const { line } = usePhone(),
    me = useMe().data,
    t = useText(),
    locale = useLocale();
  const digits = phone
    ?.replace(/[+\s().-]/g, "")
    .replace(/^0?([2579]\d{8})$/, "996$1");
  const isEnabled = !!line?.enabled && !!digits && !search.trim();
  const from = older ? messages[0]?.sentAt : undefined;
  const result = useQuery<Row[]>({
    queryKey: ["wa", me?.tenantId, me?.id, "chat", kind, id, digits, from],
    enabled: isEnabled,
    refetchInterval: (query) =>
      query.state.data?.some((call: Row) =>
        call.files.some((file) =>
          ["pending", "processing"].includes(file.status),
        ),
      )
        ? 5000
        : false,
    gcTime: 0,
    queryFn: async ({ signal }) => {
      const unique = new Map<string, Row>();
      let before: string | undefined;
      for (;;) {
        const { data }: { data: { items: Row[]; more: boolean } } =
          await axiosInstance.get(root + "calls", {
            signal,
            params: {
              [kind + "Id"]: id,
              chat: "1",
              phone: digits,
              from,
              before,
            },
          });
        for (const item of data.items) unique.set(item.id, item);
        if (
          !data.more ||
          !data.items.length ||
          before === data.items.at(-1)?.id
        )
          break;
        before = data.items.at(-1)?.id;
      }
      return Array.from(unique.values()).reverse();
    },
  });
  const { refetch } = result;
  useEffect(() => {
    if (!isEnabled) return;
    const update = () => void refetch({ cancelRefetch: false });
    window.addEventListener("wa-change", update);
    return () => window.removeEventListener("wa-change", update);
  }, [isEnabled, refetch]);
  const groups = new Map<number, Row[]>();
  if (line?.enabled && !search.trim()) {
    let pos = 0;
    for (const call of result.data ?? []) {
      while (
        pos < messages.length &&
        Date.parse(messages[pos].sentAt) <= Date.parse(call.createdAt)
      )
        pos++;
      if (!groups.has(pos)) groups.set(pos, []);
      groups.get(pos)!.push(call);
    }
  }
  return (at: number) =>
    groups.get(at)?.map((call) => {
      const inbound = call.direction === "inbound";
      const missed =
        inbound &&
        ["missed", "unanswered", "failed", "busy", "declined"].includes(
          call.status,
        );
      const Icon = missed
        ? PhoneMissed
        : inbound
          ? PhoneIncoming
          : PhoneOutgoing;
      const direction = missed
        ? t("Пропущенный", "Missed")
        : inbound
          ? t("Входящий", "Incoming")
          : t("Исходящий", "Outgoing");
      const type = call.video
        ? t("видеозвонок", "video call")
        : t("звонок", "call");
      const date = new Date(call.createdAt);
      const duration = call.seconds
        ? Math.floor(call.seconds / 60) +
          ":" +
          String(call.seconds % 60).padStart(2, "0")
        : "";
      const outcome: Record<string, string> = {
        unanswered: t("Нет ответа", "No answer"),
        failed: t("Ошибка", "Failed"),
        busy: t("Занято", "Busy"),
        declined: t("Отклонён", "Declined"),
        cancelled: t("Отменён", "Cancelled"),
        connected: t("Разговор", "Connected"),
        ringing: t("Вызов", "Ringing"),
      };
      return (
        <Dialog key={call.id}>
          <DialogTrigger className="mx-auto my-1 flex min-h-11 max-w-full items-center gap-2 rounded-2xl border bg-card px-3 py-2 text-xs text-card-foreground shadow-sm hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
            <Icon
              size={16}
              aria-hidden
              className={missed ? "text-destructive" : "text-primary"}
            />
            <span className="flex flex-col gap-0.5">
              <span
                className={
                  missed ? "font-medium text-destructive" : "font-medium"
                }
              >
                {direction} {type}
              </span>
              <span className="text-muted-foreground">
                <time dateTime={call.createdAt}>
                  {date.toLocaleString(locale, {
                    day: "numeric",
                    month: "short",
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </time>
                {(duration || (!missed && outcome[call.status])) &&
                  " · " + (duration || outcome[call.status])}
              </span>
            </span>
          </DialogTrigger>
          <DialogContent className="max-w-[min(22rem,calc(100vw-2rem))]">
            <div className="pr-7">
              <DialogTitle className="flex items-center gap-2">
                <Icon
                  className={
                    missed ? "size-5 text-destructive" : "size-5 text-primary"
                  }
                />
                {direction} {type}
              </DialogTitle>
              <DialogDescription className="mt-1">
                {date.toLocaleString(locale)}
                {duration && " · " + duration}
              </DialogDescription>
            </div>
            {call.video && (call.seconds > 0 || call.files.length > 0) ? (
              <VideoRecordingAction call={call} />
            ) : call.files.some(file => file.kind === "audio") ? (
              call.files.filter(file => file.kind === "audio").map((file) =>
                file.status === "ready" ? (
                  <AudioFile
                    preload
                    key={file.kind}
                    id={call.id}
                  />
                ) : (
                  <span
                    key={file.kind}
                    className="text-sm text-muted-foreground"
                  >
                    {["pending", "processing"].includes(file.status)
                      ? t("Запись обрабатывается", "Processing recording")
                      : t("Запись недоступна", "Recording unavailable")}
                  </span>
                ),
              )
            ) : (
              <span className="text-sm text-muted-foreground">
                {outcome[call.status] ||
                  t("Нет доступной записи", "No recording available")}
              </span>
            )}
            <Link
              className="inline-flex items-center gap-1 justify-self-end text-sm text-primary hover:underline"
              href={`/calls?journal=whatsapp&highlight=${encodeURIComponent(call.id)}&at=${date.getTime()}`}
            >
              {t("Открыть в звонках", "Open in calls")}{" "}
              <ArrowUpRight className="size-4" />
            </Link>
          </DialogContent>
        </Dialog>
      );
    });
}
