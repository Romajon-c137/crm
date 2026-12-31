"use client";

import { AlertCircle, Check, CheckCheck, FileText, RotateCw, Reply } from "lucide-react";
import { useRef, useState, useSyncExternalStore } from "react";
import { ImagePreview } from "./ImagePreview";
import { VoicePlayer } from "./VoicePlayer";
import { MessageActions, type ActionProps } from "./MessageActions";
import { useFormatter, useTranslations } from "next-intl";
import { activeWorkspaceContext } from "@/lib/workspace-session";
import { API_BASE_URL } from "@/lib/api";
import { cn } from "@/lib/utils";
import type { WazzupMessage } from "./types";

const OUTGOING = "border-[#C5D8F6] bg-[#DFEAFF]";
const INCOMING = "border-[#DCE7F5] bg-white";
const TEXT = "text-[#1A1A18]";
const OUTGOING_MUTED = "text-[#4D6487]";

function isImageMessage(message: WazzupMessage) {
  const url = message.mediaUrl ?? "";
  return message.type === "image" || /\.(png|jpe?g|webp|gif)(\?|$)/i.test(url);
}

function StatusIcon({ status }: { status: string | null }) {
  if (!status) return null;
  if (status === "read")
    return <CheckCheck size={14} strokeWidth={2.6} className="text-[#008D92]" aria-hidden="true" />;
  if (status === "delivered") return <CheckCheck size={14} className={OUTGOING_MUTED} aria-hidden="true" />;
  if (status === "sent") return <Check size={14} className={OUTGOING_MUTED} aria-hidden="true" />;
  if (status === "failed" || status === "error")
    return <AlertCircle size={14} className="text-[#A32D2D]" aria-hidden="true" />;
  // pending / sending / queued / not confirmed yet
  return <Check size={14} className={OUTGOING_MUTED} aria-hidden="true" />;
}

function subscribeHidden(notify: () => void) {
  window.addEventListener("chat-hidden", notify);
  return () => window.removeEventListener("chat-hidden", notify);
}
function hidden(key: string) {
  try {
    return window.localStorage.getItem(key) === "1";
  } catch {
    return false;
  }
}
interface MessageBubbleProps extends ActionProps {
  sender: string;
  search?: string;
  quoted?: WazzupMessage;
  storageKey: string | null;
  own: boolean;
  grouped: boolean;
  onRetry?: () => void;
}

export function MessageBubble({
  message,
  own,
  grouped,
  sender,
  onRetry,
  quoted,
  search,
  storageKey,
  ...actions
}: MessageBubbleProps) {
  const t = useTranslations("chat.whatsapp");
  const format = useFormatter();
  const key = "wa-hide:" + storageKey + ":" + message.id;
  const isHidden = useSyncExternalStore(
    subscribeHidden,
    () => hidden(key),
    () => false,
  );
  const origin = useRef<{ x: number; y: number; offset: number } | null>(null);
  const [drag, setDrag] = useState(0);
  if (isHidden) return null;
  const muted = own ? OUTGOING_MUTED : "text-[#58708F]";
  function highlight(part: string) {
    if (!search) return part;
    const literal = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return part.split(new RegExp("(" + literal + ")", "giu")).map((piece, index) =>
      index % 2 ? <mark key={index} className="bg-yellow-200 text-inherit">{piece}</mark> : piece,
    );
  }
  const text = message.text ?? "";
  const context = activeWorkspaceContext()?.context;
  const mediaUrl = message.mediaUrl?.startsWith("/inbox/attachments/")
    ? context && actions.chat && `${API_BASE_URL}${message.mediaUrl}?${new URLSearchParams({
        kind: actions.chat.kind, id: actions.chat.id, workspaceContext: context,
      })}`
    : message.mediaUrl;
  const failed = message.status === "failed" || message.status === "error";

  const media =
    !mediaUrl ? null : isImageMessage(message) ? (
      <ImagePreview src={mediaUrl} name={message.mediaName}/ >
  ) : message.type === "audio" || message.type === "voice" ? (
      <VoicePlayer src={mediaUrl} />
    ) : message.type === "video" ? (
      <video
        controls
        preload="metadata"
        src={mediaUrl}
        aria-label={t("attachment")}
        className="max-h-64 max-w-full rounded-lg"
      />
    ) : (
      <a
        href={mediaUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={cn("mb-1 inline-flex items-center gap-1 text-[13px] underline", TEXT)}
      >
        <FileText size={13} aria-hidden="true" />
        {message.mediaName||t("attachment")}
      </a>
    );

  return (
    <div
      onTouchStart={(event) => {
        origin.current = null;
        setDrag(0);
        if (event.currentTarget.closest("[data-deal-conversation]") && !(event.target as Element).closest("[data-message-reply]")) return;
        if (message.deleted || message.id.startsWith("pending-") ||
            message.messageId.startsWith("request:") || event.touches.length !== 1 ||
            (event.target as Element).closest("input, video, audio, [role=slider]")) return;
        const touch = event.touches[0];
        origin.current = { x: touch.clientX, y: touch.clientY, offset: 0 };
      }}
      onTouchMove={(event) => {
        const start = origin.current;
        if (!start) return;
        const dx = event.touches[0].clientX - start.x;
        const dy = Math.abs(event.touches[0].clientY - start.y);
        if (!start.offset && Math.max(Math.abs(dx), dy) < 8) return;
        if (event.touches.length !== 1 || dx <= 0 || dy * 1.3 > dx) {
          origin.current = null;
          setDrag(0);
          return;
        }
        start.offset = Math.min(72, dx);
        setDrag(start.offset);
      }}
      onTouchEnd={() => {
        if ((origin.current?.offset ?? 0) >= 52) actions.onReply();
        origin.current = null;
        setDrag(0);
      }}
      onTouchCancel={() => {
        origin.current = null;
        setDrag(0);
      }}
      className={cn(
        "relative flex w-full overflow-x-clip px-3 max-md:px-2",
        own ? "justify-end" : "justify-start",
        grouped ? "mt-0.5" : "mt-[7px]",
      )}
    >
      {drag > 0 && (
        <Reply
          size={20}
          aria-hidden
          className="absolute left-2 top-1/2 -translate-y-1/2 text-[#2754AE]"
          style={{ opacity: drag / 52 }}
        />
      )}
      <div
        data-message-reply=""
        style={{ transform: drag ? "translateX(" + drag + "px)" : undefined }}
        className={cn(
          !drag && "motion-safe:transition-transform",
          "min-w-0 max-w-[82%] rounded-[13px] border px-2.5 pt-[7px] pb-[5px] min-[850px]:max-w-[min(82%,440px)]",
          TEXT,
          own ? OUTGOING : INCOMING,
          own && !grouped && "rounded-tr-[4px]",
          !own && !grouped && "rounded-tl-[4px]",
        )}
      >
        <p className="mb-0.5 truncate text-[11px] font-semibold leading-4 text-[#2754AE]" title={sender}>{sender}</p>
        {message.replyToMessageId && (
          <div className={cn(
            "mb-1.5 line-clamp-2 rounded-md border-l-[3px] border-[#2754AE] px-2 py-1 text-xs opacity-90",
            own ? "bg-[#2754AE]/[0.08]" : "bg-[#F1F5FA]",
          )}>
            {quoted?.deleted
              ? t("deleted")
              : quoted?.text ||
                (quoted
                  ? t(quoted.type === "voice" || quoted.type === "audio" ? "voice" : "attachment")
                  : t("original"))}
          </div>
        )}
        {media}
        {!media && !text && !message.deleted && <p className={cn("text-[13px] italic", muted)}>{t("attachment")}</p>}
        {text && (
          <p className={cn("whitespace-pre-wrap break-words text-[13px] max-md:wrap-anywhere", TEXT)}>
            {text.split(/(https?:\/\/[^\s]+)/g).map((part, i) =>
              i % 2 ? (
                <a
                  key={i}
                  href={part}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="break-all text-[#2754AE] underline"
                >
                  {highlight(part)}
                </a>
              ) : (
                highlight(part)
              ),
            )}
          </p>
        )}
        <div className="mt-1 flex flex-wrap items-center justify-end gap-1 [&>svg]:shrink-0">
          {message.sentVia && <span className={cn("text-[10px]", muted)}>{message.sentVia === "meta" ? "Meta" : "AstraCalls"}</span>}
          {(message.deleted || message.edited) && (
            <span className={cn("text-[10px]", muted)}>{message.deleted ? t("deleted") : t("edited")}</span>
          )}
          <span className={cn("text-[10px] tabular-nums", muted)}>
            {format.dateTime(new Date(message.sentAt), {
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
          {own && <StatusIcon status={message.status} />}
          {!message.id.startsWith("pending-") && (
            <MessageActions {...actions} message={message} />
          )}
        </div>
        {own && !message.deleted && failed && onRetry && (
          <button
            type="button"
            onClick={onRetry}
            className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-[#A32D2D] hover:underline"
          >
            <RotateCw size={12} aria-hidden="true" />
            {t("retry")}
          </button>
        )}
      </div>
    </div>
  );
}
