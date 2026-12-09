"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useMe } from "@/hooks/useAuth";
import { useRecentDealVisit } from "@/hooks/useRecentDealVisit";
import { WazzupFrame } from "@/components/WazzupFrame";
import { axiosInstance } from "@/lib/api";

export function WazzupChatButton({ kind, id, compact = false, disabled = false }: (
  { kind: "contact" | "deal"; id: string } | { kind?: undefined; id?: undefined }
) & {
  compact?: boolean;
  disabled?: boolean;
}) {
  const t = useTranslations("settings.wazzup");
  const { data: me } = useMe();
  const [url, setUrl] = useState<string>();
  const [busy, setBusy] = useState(false);
  useRecentDealVisit(kind === "deal" && url ? id : undefined);
  const { data } = useQuery({
    queryKey: ["wazzup-status", me?.tenantId],
    queryFn: async () => (await axiosInstance.get<{ connected: boolean }>("wazzup/status")).data,
    enabled: Boolean(me),
  });

  if (!compact && !data?.connected) return null;

  async function open() {
    setBusy(true);
    try {
      const response = await axiosInstance.post<{ url: string }>(kind ? "wazzup/chat" : "wazzup/chats", kind ? { kind, id } : undefined);
      setUrl(response.data.url);
    } catch {
      toast.error(t("chatError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button size={compact ? "icon-sm" : "sm"} variant={compact ? "ghost" : "outline"}
        className={compact ? "size-8 min-h-8" : undefined}
        disabled={disabled || busy || !data?.connected} onClick={() => void open()} aria-label={kind ? "WhatsApp · Wazzup" : t("openChats")}>
        <MessageCircle size={15} />
        {!compact && <span className={kind ? "max-md:hidden" : undefined}>{kind ? "Wazzup" : t("openChats")}</span>}
      </Button>
      <Sheet open={Boolean(url)} onOpenChange={(visible) => { if (!visible) setUrl(undefined); }}>
        <SheetContent aria-describedby={undefined} className="gap-0 data-[side=right]:w-full data-[side=right]:sm:max-w-3xl">
          <SheetTitle className="border-b px-4 py-3">Wazzup</SheetTitle>
          {url && <WazzupFrame className="min-h-0 w-full flex-1 border-0" url={url} />}
        </SheetContent>
      </Sheet>
    </>
  );
}
