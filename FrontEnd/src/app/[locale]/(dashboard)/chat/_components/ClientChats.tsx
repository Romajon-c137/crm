"use client";
import { useEffect, useRef } from "react";
import {
  FileText,
  ImageIcon,
  Video,
  Mic,
  Check,
  CheckCheck,
  AlertCircle,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useMe } from "@/hooks/useAuth";
import { UnifiedInbox } from "./UnifiedInbox";
type Last = {
  text: string | null;
  type?: string;
  deleted?: boolean;
  direction?: string;
  status?: string | null;
  sentAt?: string;
};
function Status({ status }: { status?: string | null }) {
  if (!status) return null;
  const Icon =
    status === "read" || status === "delivered"
      ? CheckCheck
      : status === "sent"
        ? Check
        : status === "error" || status === "failed"
          ? AlertCircle
          : Check;
  return (
    <Icon
      size={15}
      aria-hidden
      className={
        status === "read"
          ? "shrink-0 text-[#008D92]"
          : status === "failed" || status === "error"
            ? "shrink-0 text-[#A32D2D]"
            : "shrink-0 text-muted-foreground"
      }
    />
  );
}
function Preview({ last }: { last: Last }) {
  const t = useTranslations("chat.whatsapp");
  if (last.deleted) return <span className="italic">{t("deleted")}</span>;
  const type = last.type ?? "text";
  const Icon =
    type === "image"
      ? ImageIcon
      : type === "video"
        ? Video
        : type === "voice" || type === "audio"
          ? Mic
          : type !== "text"
            ? FileText
            : null;
  return (
    <>
      <Status status={last.direction === "outbound" ? last.status : null} />
      {Icon && <Icon size={15} className="shrink-0" aria-hidden />}
      <span className="truncate">
        {last.text ||
          t(type === "voice" || type === "audio" ? "voice" : "attachment")}
      </span>
    </>
  );
}

export function ClientChats() {
  const { data: me } = useMe();
  const panel = useChatViewport();
  return (
    <div ref={panel} data-chat-tabs className="flex min-h-0 min-w-0 flex-1">
      {me && (
        <UnifiedInbox
          key={[me.tenantId, me.id, me.role].join(":")}
          tenantId={me.tenantId}
          userId={me.id}
          admin={me.role === "ADMIN"}
          Preview={Preview}
        />
      )}
    </div>
  );
}
// iOS can move the visual viewport when the keyboard opens without resizing 100dvh.
function useChatViewport() {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    const element = panel.current?.closest("main");
    if (!viewport || !element) return;

    function resize() {
      if (!viewport || !element || viewport.scale !== 1) return;
      element.style.setProperty(
        "--conversation-height",
        viewport.height + "px",
      );
      element.style.setProperty(
        "--conversation-top",
        viewport.offsetTop + "px",
      );
    }

    resize();
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", resize);
      element.style.removeProperty("--conversation-height");
      element.style.removeProperty("--conversation-top");
    };
  }, []);
  return panel;
}
