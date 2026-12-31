"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Volume2, VolumeX } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useMe } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { axiosInstance } from "@/lib/api";
import {
  disableWorkspacePush,
  enableWorkspacePush,
  getRegisteredWorkspacePush,
  supportsWorkspacePush,
} from "@/lib/workspace-push";

export function WorkspacePushButton({ unavailable }: { unavailable?: string }) {
  const t = useTranslations("mobileWorkspace");
  const { data: me } = useMe();
  const key = useQuery({
    queryKey: ["workspace-push", "key", me?.tenantId],
    queryFn: async () =>
      (
        await axiosInstance.get<{ publicKey: string | null }>(
          "workspace/push/key",
        )
      ).data.publicKey,
    enabled: !!me && supportsWorkspacePush(),
    retry: false,
  });
  const subscription = useQuery({
    queryKey: ["workspace-push", "subscription", me?.id],
    queryFn: ({signal}) => me ? getRegisteredWorkspacePush(me.id, signal) : null,
    enabled: !!me && !!key.data,
  });
  const [busy, setBusy] = useState(false);
  if (!key.data)
    return unavailable ? (
      <p className="text-sm text-muted-foreground">
        {key.isFetching ? "…" : unavailable}
      </p>
    ) : null;

  const active = !!subscription.data;
  const label = t(active ? "disablePush" : "enablePush");

  async function toggle() {
    if (!key.data || !me) return;
    setBusy(true);
    try {
      if (active) await disableWorkspacePush(me.id);
      else await enableWorkspacePush(key.data, me.id);
      const { data } = await subscription.refetch({ throwOnError: true });
      toast.success(t(data ? "pushEnabled" : "pushDisabled"));
    } catch {
      toast.error(
        t(
          Notification.permission === "denied"
            ? "pushPermissionDenied"
            : "pushError",
        ),
      );
    } finally {
      setBusy(false);
    }
  }

  if (unavailable)
    return (
      <button
        type="button"
        role="switch"
        aria-label={label}
        aria-checked={active}
        title={label}
        disabled={busy || subscription.isPending}
        onClick={() => void toggle()}
        className={`flex h-5 w-9 rounded-full p-0.5 transition-colors disabled:opacity-50 ${active ? "bg-primary" : "bg-muted-foreground/50"}`}
      >
        <span
          className={`size-4 rounded-full bg-white shadow transition-transform ${active ? "translate-x-4" : ""}`}
        />
      </button>
    );
  return (
    <Button
      variant="ghost"
      size="icon"
      className={`col-start-2 row-start-1 size-9 ${active ? "text-primary" : "text-muted-foreground"}`}
      disabled={busy || subscription.isPending}
      aria-label={label}
      aria-pressed={active}
      title={label}
      onClick={() => void toggle()}
    >
      {active ? (
        <Volume2 className="size-5" aria-hidden />
      ) : (
        <VolumeX className="size-5" aria-hidden />
      )}
    </Button>
  );
}
