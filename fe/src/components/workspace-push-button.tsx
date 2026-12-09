"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bell, BellRing } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useMe } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { axiosInstance } from "@/lib/api";
import { disableWorkspacePush, enableWorkspacePush, getWorkspacePushSubscription, supportsWorkspacePush } from "@/lib/workspace-push";

export function WorkspacePushButton() {
  const t = useTranslations("mobileWorkspace");
  const { data: me } = useMe();
  const key = useQuery({
    queryKey: ["workspace-push", "key", me?.tenantId],
    queryFn: async () => (await axiosInstance.get<{ publicKey: string | null }>("workspace/push/key")).data.publicKey,
    enabled: !!me && supportsWorkspacePush(),
    retry: false,
  });
  const subscription = useQuery({
    queryKey: ["workspace-push", "subscription", me?.id],
    queryFn: getWorkspacePushSubscription,
    enabled: !!key.data,
  });
  const [busy, setBusy] = useState(false);
  if (!key.data) return null;

  const active = !!subscription.data;
  const label = t(active ? "disablePush" : "enablePush");

  async function toggle() {
    if (!key.data) return;
    setBusy(true);
    try {
      if (active) await disableWorkspacePush();
      else await enableWorkspacePush(key.data);
      const { data } = await subscription.refetch();
      toast.success(t(data ? "pushEnabled" : "pushDisabled"));
    } catch {
      toast.error(t(Notification.permission === "denied" ? "pushPermissionDenied" : "pushError"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Button
      variant={active ? "ghost" : "outline"}
      size={active ? "icon" : "sm"}
      className={active ? "col-start-2 row-start-1 size-9" : "col-span-full row-start-2 mb-2 h-8 gap-1.5 text-xs"}
      disabled={busy || subscription.isPending}
      aria-label={label}
      aria-pressed={active}
      title={label}
      onClick={() => void toggle()}
    >
      {active ? <BellRing size={18} aria-hidden="true" /> : <><Bell size={16} aria-hidden="true" />{label}</>}
    </Button>
  );
}
