"use client";
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeft,
  Check,
  CheckCheck,
  Clock,
  FileText,
  Mic,
  Paperclip,
  Send,
  X,
} from "lucide-react";
import { Link } from "@/i18n/navigation";
import { useLocale, useFormatter, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { VoiceRecorder } from "@/components/whatsapp-chat/VoiceRecorder";
import { useApiError } from "@/hooks/useApiError";
import { axiosInstance } from "@/lib/api";
import { cn } from "@/lib/utils";

type Message = {
  id: string;
  telegram?: boolean;
  hybrid?: boolean;
  contactId?: string | null;
  connectionId: string;
  peer: string;
  name?: string;
  line: string;
  at: number;
  outgoing: boolean;
  text: string;
  filename?: string;
  kind: "text" | "image" | "video" | "audio" | "document" | "unknown";
  status?: "accepted" | "sent" | "delivered" | "read" | "failed";
};
type Feed = { limited: boolean; messages: Message[] };
function endpoint(m: Message) {
  return m.telegram ? "telegram/inbox" : "meta-whatsapp/inbox";
}
export function threads(messages: Message[]) {
  const map = new Map<
    string,
    {
      key: string;
      title: string;
      messages: Message[];
      last: Message;
      anchor?: Message;
    }
  >();
  for (const m of messages) {
    const key = m.connectionId + ":" + m.peer;
    const item = map.get(key) ?? {
      key,
      title: m.telegram ? m.peer : "+" + m.peer,
      messages: [] as Message[],
      last: m,
      anchor: undefined,
    };
    item.last = m;
    item.messages.push(m);
    if (!m.outgoing) {
      item.anchor = m;
      if (m.name) item.title = m.name;
    }
    map.set(key, item);
  }
  return [...map.values()].sort((a, b) => b.last.at - a.last.at);
}
export type Thread = ReturnType<typeof threads>[number];

export function useProviderInbox(
  scope: string,
  telegram: boolean,
  enabled: boolean,
) {
  return useQuery({
    enabled,
    queryKey: ["meta-inbox", scope, telegram],
    queryFn: async ({ signal }) =>
      (
        await axiosInstance.get<Feed>(
          telegram ? "telegram/inbox" : "meta-whatsapp/inbox",
          { signal },
        )
      ).data,
    refetchInterval: telegram ? 3000 : 6000,
    gcTime: 0,
    retry: false,
  });
}

export function Conversation({
  item,
  back,
  reload,
  dealId,
}: {
  dealId?: string;
  item: Thread;
  back: () => void;
  reload: () => void;
}) {
  const t = useTranslations("chat.metaInbox"),
    fmt = useFormatter();
  const list = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [item.last.id]);
  const ru = useLocale() === "ru";
  const anchor = item.last.telegram ? item.last : item.anchor;
  return (
    <section
      data-deal-conversation="true"
      className="flex min-h-0 min-w-0 flex-1 flex-col"
    >
      <header className="flex items-center gap-2 border-b p-3">
        <Button
          size="icon"
          variant="ghost"
          aria-label={t("back")}
          onClick={back}
        >
          <ArrowLeft />
        </Button>
        <div className="min-w-0 flex-1">
          <h2 className="truncate font-semibold">{item.title}</h2>
          <p className="truncate text-xs text-muted-foreground">
            {item.title.startsWith("+")
              ? ""
              : (item.last.telegram ? "" : "+") + item.last.peer + " · "}
            {item.last.line}
          </p>
        </div>
        {dealId && (
          <Button asChild size="sm" variant="outline">
            <Link href={`/pipeline/${dealId}`}>{ru ? "Сделка" : "Deal"}</Link>
          </Button>
        )}
      </header>
      <div
        ref={list}
        className="flex-1 space-y-2 overflow-auto bg-secondary/50 p-3 md:p-5"
      >
        {item.messages.map((m, i) => {
          const Icon =
            m.status === "accepted"
              ? Clock
              : m.status === "sent"
                ? Check
                : CheckCheck;
          return (
            <div key={m.id}>
              {(!i ||
                new Date(item.messages[i - 1].at).toDateString() !==
                  new Date(m.at).toDateString()) && (
                <p className="my-3 text-center text-xs text-muted-foreground">
                  {fmt.dateTime(new Date(m.at), {
                    day: "numeric",
                    month: "long",
                    year: "numeric",
                  })}
                </p>
              )}
              <div
                className={cn(
                  "w-fit max-w-[88%] rounded-2xl px-3 py-2 text-sm shadow-sm md:max-w-[70%]",
                  m.outgoing
                    ? "ml-auto rounded-br-sm bg-blue-100 text-slate-900"
                    : "rounded-bl-sm bg-background",
                )}
              >
                {m.kind === "unknown" ? (
                  <em>{t("unknown")}</em>
                ) : (
                  m.kind !== "text" && <Attachment m={m} />
                )}
                {m.text && (
                  <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">
                    {m.text}
                  </p>
                )}
                <div className="mt-1 flex items-center justify-end gap-1 text-[11px] opacity-80">
                  {fmt.dateTime(new Date(m.at), {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                  {m.status === "failed" ? (
                    <span className="text-red-700">{t("failed")}</span>
                  ) : (
                    m.status && (
                      <span title={t(m.status)} aria-label={t(m.status)}>
                        <Icon
                          className={cn(
                            "size-4",
                            m.status === "read" && "text-blue-700",
                          )}
                        />
                      </span>
                    )
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>
      {item.last.hybrid ? (
        <p className="border-t p-4 text-center text-sm text-muted-foreground">
          {ru ? "Архив Meta. Для ответа откройте основной чат WhatsApp." : "Meta archive. Reply in the primary WhatsApp chat."}
        </p>
      ) : anchor && (anchor.telegram || now < anchor.at + 86400000) ? (
        <Reply anchor={anchor} reload={reload} />
      ) : (
        <p className="border-t p-4 text-center text-sm text-muted-foreground">
          {t("closed")}
        </p>
      )}
    </section>
  );
}

function Attachment({ m }: { m: Message }) {
  const t = useTranslations("chat.metaInbox");
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      request.current?.abort();
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  async function open() {
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    try {
      const { data } = await axiosInstance.get<Blob>(
        endpoint(m) + "/" + m.id + "/media",
        {
          responseType: "blob",
          signal: controller.signal,
        },
      );
      if (!controller.signal.aborted) setUrl(URL.createObjectURL(data));
    } catch {
      if (!controller.signal.aborted) toast.error(t("unavailable"));
    } finally {
      setBusy(false);
    }
  }
  if (!url)
    return (
      <Button
        className="max-w-full"
        variant="outline"
        size="sm"
        disabled={busy}
        onClick={open}
      >
        <FileText />
        <span className="truncate">{m.filename || t(m.kind)}</span>
      </Button>
    );
  if (m.kind === "audio")
    return <audio className="w-56 max-w-full" controls src={url} />;
  if (m.kind === "video")
    return <video className="max-h-64 max-w-full" controls src={url} />;
  return (
    <a
      className="block break-all underline"
      download={m.filename || m.kind}
      href={url}
    >
      {m.kind === "image" ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="max-h-64 rounded-lg" src={url} alt={t("image")} />
      ) : (
        m.filename || t("document")
      )}
    </a>
  );
}

function Reply({ anchor, reload }: { anchor: Message; reload: () => void }) {
  const t = useTranslations("chat.metaInbox"),
    error = useApiError();
  const [text, write] = useState(""),
    [file, attach] = useState<File>(),
    [recording, record] = useState(false),
    [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const audio = file?.type.startsWith("audio/");
  async function send() {
    if (busy || (!file && !text.trim())) return;
    setBusy(true);
    const data = new FormData();
    if (!audio) data.set("text", text.trim());
    if (file) data.set("file", file);
    if (audio && file?.type !== "audio/mpeg") data.set("voice", "true");
    try {
      await axiosInstance.post(
        endpoint(anchor) + "/" + anchor.id + "/reply",
        data,
        {
          headers: { "Content-Type": "multipart/form-data" },
          timeout: 45000,
        },
      );
      if (!audio) write("");
      attach(undefined);
    } catch (e) {
      toast.error(error(e, t("error")));
    } finally {
      setBusy(false);
      reload();
    }
  }
  return (
    <div className="border-t bg-background p-2 md:p-3">
      {recording ? (
        <VoiceRecorder
          onCancel={() => record(false)}
          onReady={(f) => {
            record(false);
            attach(f);
          }}
        />
      ) : (
        <>
          {file && (
            <div className="mb-2 flex items-center gap-2 text-sm">
              <Paperclip className="size-4" />
              <span className="truncate">{file.name}</span>
              <Button
                size="icon-sm"
                variant="ghost"
                disabled={busy}
                aria-label={t("remove")}
                onClick={() => attach(undefined)}
              >
                <X />
              </Button>
            </div>
          )}
          <form
            className="flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <input
              type="file"
              hidden
              ref={input}
              accept="image/jpeg,image/png,video/mp4,application/pdf,audio/mpeg,audio/mp4,audio/ogg"
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                if (f.size > (f.type.startsWith("image/") ? 5 : 10) * 1048576)
                  return toast.error(t("size"));
                attach(f);
              }}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={busy}
              aria-label={t("attach")}
              onClick={() => input.current?.click()}
            >
              <Paperclip />
            </Button>
            <Input
              className="min-w-0 flex-1"
              placeholder={t("text")}
              aria-label={t("text")}
              value={text}
              onChange={(e) => write(e.target.value)}
              disabled={busy || audio}
              maxLength={file ? 1024 : 4096}
            />
            {!file && !text.trim() ? (
              <Button
                type="button"
                key="mic"
                variant="ghost"
                size="icon"
                aria-label={t("voice")}
                onClick={() => record(true)}
              >
                <Mic />
              </Button>
            ) : (
              <Button
                type="submit"
                key="send"
                size="icon"
                disabled={
                  busy || (!audio && text.trim().length > (file ? 1024 : 4096))
                }
                aria-label={t("send")}
              >
                <Send />
              </Button>
            )}
          </form>
        </>
      )}
    </div>
  );
}
