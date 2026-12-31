"use client";

import { MessageSkeleton } from "@/components/message-skeleton";
import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import type { ChatContact } from "@/components/whatsapp-chat/ChatHeader";
import { WhatsAppChat } from "@/components/whatsapp-chat/WhatsAppChat";
import { Button } from "@/components/ui/button";
import { useMe } from "@/hooks/useAuth";
import { axiosInstance } from "@/lib/api";

export function DealChatPanel({ id, contact, active, onBack }: { id: string; active: boolean; contact: ChatContact; onBack: () => void }) {
  const t = useTranslations("chat.clients");
  const { data: me } = useMe();
  const status = useQuery({
    queryKey: ["wazzup-status", me?.tenantId],
    queryFn: async ({ signal }) => (await axiosInstance.get<{ connected: boolean; hasHistory?: boolean }>("inbox/status", { signal })).data,
    enabled: !!me,
  });
  const connected = Boolean(status.data?.connected || status.data?.hasHistory);
  const hasPhone = Boolean(contact.phone?.trim());

  if (hasPhone && status.isPending) return <div className="flex h-full flex-col"><MessageSkeleton/></div>;
  if (connected && hasPhone) {
    return <WhatsAppChat key={id} kind="deal" id={id} contact={contact} embedded active={active} onBack={onBack} className="h-full min-h-0 w-full" />;
  }

  return (
    <div className="flex h-full min-h-32 flex-col items-center justify-center gap-3 px-4 text-center text-sm text-muted-foreground">
      <p role="status">{!hasPhone ? t("noPhone") : status.isError ? t("error")
        : status.isPending ? t("loading") : t("disconnected")}</p>
      {status.isError && hasPhone && (
        <Button size="sm" variant="outline" onClick={() => void status.refetch()}>
          {t("retry")}
        </Button>
      )}
    </div>
  );
}
