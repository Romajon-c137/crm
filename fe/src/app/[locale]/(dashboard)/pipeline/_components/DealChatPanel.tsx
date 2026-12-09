"use client";

import { useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { WazzupFrame } from "@/components/WazzupFrame";
import { Button } from "@/components/ui/button";
import { useMe } from "@/hooks/useAuth";
import { axiosInstance } from "@/lib/api";

export function DealChatPanel({ id, phone }: { id: string; phone: string | null }) {
  const t = useTranslations("chat.clients");
  const { data: me } = useMe();
  const status = useQuery({
    queryKey: ["wazzup-status", me?.tenantId],
    queryFn: async ({ signal }) => (await axiosInstance.get<{ connected: boolean }>("wazzup/status", { signal })).data,
    enabled: !!me,
  });
  const connected = status.data?.connected === true;
  const hasPhone = Boolean(phone?.trim());
  const chat = useQuery({
    queryKey: ["deal-wazzup-frame", me?.tenantId, me?.id, id, phone],
    queryFn: async ({ signal }) =>
      (await axiosInstance.post<{ url: string }>("wazzup/chat", { kind: "deal", id }, { signal })).data,
    enabled: !!me && connected && hasPhone,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  if (connected && chat.data?.url) {
    return <WazzupFrame className="h-full min-h-0 w-full border-0 bg-background" url={chat.data.url} />;
  }

  return (
    <div className="flex h-full min-h-32 flex-col items-center justify-center gap-3 px-4 text-center text-sm text-muted-foreground">
      <p role="status">{!hasPhone ? t("noPhone") : status.isError || chat.isError ? t("error")
        : status.isPending || (connected && chat.isPending) ? t("loading") : t("disconnected")}</p>
      {(status.isError || chat.isError) && hasPhone && (
        <Button size="sm" variant="outline" onClick={() => void (status.isError ? status.refetch() : chat.refetch())}>
          {t("retry")}
        </Button>
      )}
    </div>
  );
}
