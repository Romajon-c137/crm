"use client";

import { useApiError } from "@/hooks/useApiError";

import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ChevronDown, Copy, Forward, Pencil, Reply, Trash2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { axiosInstance } from "@/lib/api";
import { ClientPicker, type Client } from "./ShareDialog";
import type { WazzupMessage, WazzupChatRef } from "./types";

export interface ActionProps {
  message: WazzupMessage;
  userId?: string;
  chat: WazzupChatRef;
  onReply: () => void;
  onChange: (text?: string) => Promise<void>;
}

export function MessageActions({ message: m, userId, chat, onReply, onChange }: ActionProps) {
  const t = useTranslations("chat.whatsapp");
  const apiError = useApiError();
  const [dialog, setDialog] = useState<"edit" | "remove" | "pick" | "forward" | "retry" | null>(null);
  const [text, setText] = useState("");
  const [target, setTarget] = useState<Client>();
  const [busy, setBusy] = useState(false);
  const cache = useQueryClient();
  const confirmed = !m.messageId.startsWith("request:") && !m.deleted;
  const mine = confirmed && !!userId && m.direction === "outbound" && m.authorId === userId;
  async function perform() {
    if (busy) return;
    setBusy(true);
    try {
      if(dialog==="retry"){
        await axiosInstance.post("inbox/messages/retry",{...chat,messageId:m.messageId});
        void cache.invalidateQueries({predicate:q=>q.queryKey[0]==="wazzup-messages" && q.queryKey[3]===chat.kind && q.queryKey[4]===chat.id});
        void cache.invalidateQueries({queryKey:["wazzup-clients"]});
      } else if (dialog === "forward" && target) {
        await axiosInstance.post("inbox/messages/forward", {
          ...chat,
          messageId: m.messageId,
          dealId: target.dealId,
        });
        void cache.invalidateQueries({ predicate:q=>q.queryKey[0]==="wazzup-messages" && q.queryKey[3]==="deal" && q.queryKey[4]===target.dealId });
        void cache.invalidateQueries({ queryKey: ["wazzup-clients"] });
        toast.success(t("forwarded"));
      } else if (dialog === "edit") await onChange(text.trim());
      else if (dialog === "remove") await onChange();
      setDialog(null);
    } catch (error) {
      toast.error(apiError(error, t("actionError")));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            aria-label={t("actions")}
            className="ml-1 grid size-5 shrink-0 place-items-center rounded-full opacity-70 hover:bg-black/10 hover:opacity-100"
          >
            <ChevronDown size={15} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="rounded-xl">
          {confirmed && (
            <DropdownMenuItem onSelect={onReply}>
              <Reply />
              {t("reply")}
            </DropdownMenuItem>
          )}
          {!m.deleted && (m.text || m.mediaUrl) && (
            <DropdownMenuItem
              onSelect={async () => {
                try {
                  await navigator.clipboard.writeText(m.text || m.mediaUrl || "");
                  toast.success(t("copied"));
                } catch {
                  toast.error(t("actionError"));
                }
              }}
            >
              <Copy />
              {t("copy")}
            </DropdownMenuItem>
          )}
          {confirmed && (m.text || m.mediaUrl) && (
            <DropdownMenuItem onSelect={() => setDialog("pick")}>
              <Forward />
              {t("forward")}
            </DropdownMenuItem>
          )}
          {mine && (m.status==="error"||m.status==="failed") && <DropdownMenuItem onSelect={()=>setDialog("retry")}>{t("retry")}</DropdownMenuItem>}
        {mine && m.sentVia !== "meta" && m.type === "text" && (
            <DropdownMenuItem
              onSelect={() => {
                setText(m.text ?? "");
                setDialog("edit");
              }}
            >
              <Pencil />
              {t("edit")}
            </DropdownMenuItem>
          )}
          {mine && m.sentVia !== "meta" && (
            <DropdownMenuItem onSelect={() => setDialog("remove")} className="text-red-600">
              <Trash2 />
              {t("remove")}
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      {dialog === "pick" && (
        <ClientPicker
          forward
          onClose={() => setDialog(null)}
          onPick={(client) => {
            setTarget(client);
            setDialog("forward");
          }}
        />
      )}
      {dialog && dialog !== "pick" && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !busy) setDialog(null);
          }}
        >
          <DialogContent aria-describedby={undefined} className="max-w-sm">
            <DialogTitle>{t(dialog)}</DialogTitle>
            {dialog === "edit" ? (
              <Textarea value={text} maxLength={4096} onChange={(e) => setText(e.target.value)} />
            ) : (
              <p>
                {dialog === "remove"
                  ? t("confirmRemove")
                  : dialog==="retry"?t("retry"):t("confirmForward", { name: (target?.name ?? "") + " " + (target?.phone ?? "") })}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="outline" disabled={busy} onClick={() => setDialog(null)}>
                {t("cancel")}
              </Button>
              <Button
                variant={dialog === "remove" ? "destructive" : "default"}
                disabled={busy || (dialog === "edit" && !text.trim())}
                onClick={() => void perform()}
              >
                {t(dialog === "edit" ? "save" : dialog)}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
