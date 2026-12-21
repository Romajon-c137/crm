"use client";
import { useQuery } from "@tanstack/react-query";
import { platformAdminApi } from "../_lib/api";
import { toast } from "sonner";
import { useState } from "react";
type Channel = {
  tenantId: string;
  channelId: string;
  name: string;
  phone: string;
};
export function SystemSender() {
  const [busy, setBusy] = useState(false);
  const url = "platform-admin/sender";
  const q = useQuery({
    queryKey: ["platform", "system-sender"],
    queryFn: async () =>
      (
        await platformAdminApi.get<{
          channels: Channel[];
          sender: (Channel & { failedAt: string | null }) | null;
        }>(url)
      ).data,
    refetchInterval: 60000,
  });
  const sender = q.data?.sender;
  const current = q.data?.channels.find(
    (c) => c.tenantId === sender?.tenantId && c.channelId === sender.channelId,
  );
  return (
    <section className="p-4 rounded-xl bg-card border space-y-2">
      <h2 className="font-semibold">Системный WhatsApp</h2>
      <p className="text-sm text-muted-foreground">
        Для приглашений и кодов доступа всех компаний. Владелец WhatsApp видит
        отправленные сообщения.
      </p>
      {(q.isError || !current || sender?.failedAt) && (
        <p role="alert" className="text-sm text-red-700">
          {q.isError
            ? "Ошибка загрузки"
            : sender?.failedAt
              ? "Последняя отправка не удалась"
              : "Нет доступного отправителя"}
        </p>
      )}
      <select
        disabled={busy || q.isLoading}
        aria-label="Системный WhatsApp"
        className="p-2 rounded-lg border bg-background max-w-full"
        value={current?.channelId ?? ""}
        onChange={async (e) => {
          const c = q.data?.channels.find(
            (x) => x.channelId === e.target.value,
          );
          if (!confirm("Изменить отправителя для всех компаний?")) return;
          setBusy(true);
          try {
            await platformAdminApi.post(url, {
              tenantId: c?.tenantId ?? "",
              channelId: c?.channelId ?? "",
            });
            await q.refetch();
            toast.success("Настройки сохранены");
          } catch {
            toast.error("Не удалось сохранить");
          } finally {
            setBusy(false);
          }
        }}
      >
        <option value="">Отключён</option>
        {q.data?.channels.map((c) => (
          <option key={c.tenantId} value={c.channelId}>
            {c.name} · {c.phone}
          </option>
        ))}
      </select>
    </section>
  );
}
