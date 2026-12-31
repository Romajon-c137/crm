"use client";

import {useWorkspace} from "@/hooks/useWorkspace";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { MessageCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Link } from "@/i18n/navigation";
import { useMe } from "@/hooks/useAuth";
import { useRecentDealVisit } from "@/hooks/useRecentDealVisit";
import type { ChatContact } from "@/components/whatsapp-chat/ChatHeader";
import { WhatsAppChat } from "@/components/whatsapp-chat/WhatsAppChat";
import { axiosInstance } from "@/lib/api";

type WazzupChatButtonProps = (
  | { kind: "contact" | "deal"; id: string; contact: ChatContact }
  | { kind?: undefined; id?: undefined; contact?: undefined }
) & { compact?: boolean; disabled?: boolean };

export function WazzupChatButton({ kind, id, contact, compact, disabled }: WazzupChatButtonProps) {
  const t = useTranslations("settings.wazzup");
  const { data: me } = useMe();
  const {data:menuWorkspace}=useWorkspace();
  const [open, setOpen] = useState(false);
  useRecentDealVisit(kind === "deal" && open ? id : undefined);
  const { data } = useQuery({
    queryKey: ["wazzup-status", me?.tenantId],
    queryFn: async () => (await axiosInstance.get<{ connected: boolean; hasHistory?: boolean }>("inbox/status")).data,
    enabled: Boolean(me),
  });

  if(menuWorkspace?.hiddenMenuItems?.includes("chat"))return null;
  if (!compact && !(data?.connected || data?.hasHistory)) return null;
  if (!kind) return (
    <Button asChild size="sm" variant="outline">
      <Link href="/chat"><MessageCircle />{t("openChats")}</Link>
    </Button>
  );

  return (
    <>
      <Button size={compact ? "icon-sm" : "sm"} variant={compact ? "ghost" : "outline"}
        className={compact ? "size-8 min-h-8" : undefined}
        disabled={disabled || !(data?.connected || data?.hasHistory)} onClick={() => setOpen(true)} aria-label="WhatsApp">
        <MessageCircle />
        {!compact && <span className="max-md:hidden">WhatsApp</span>}
      </Button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent showCloseButton={false} aria-describedby={undefined} className="gap-0 max-md:pt-[env(safe-area-inset-top)] max-md:pb-[env(safe-area-inset-bottom)] data-[side=right]:w-full data-[side=right]:sm:max-w-3xl">
          <SheetTitle className="sr-only">WhatsApp</SheetTitle>
          <WhatsAppChat key={id} kind={kind} id={id} contact={contact} onBack={() => setOpen(false)} className="min-h-0 w-full flex-1" />
        </SheetContent>
      </Sheet>
    </>
  );
}
