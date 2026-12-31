"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { useText, usePhone } from "@/components/wa-calls/phone";
import { Link } from "@/i18n/navigation";
import { Button } from "@/components/ui/button";
import { axiosInstance } from "@/lib/api";

type Channel = { provider: string; channelId: string; phone: string; ready: boolean };
type Channels = { hybrid?: string; match?: string; active?: string; channels: Channel[] };

export function PrimaryChat({ provider, tenantId }: { provider: string; tenantId: string }) {
  const t = useText();
  const { line } = usePhone();
  const client = useQueryClient();
  const [pending,setPending] = useState(false);
  const [error,setError] = useState(false);
  const query = useQuery({
    queryKey:["inbox-channels",tenantId,line?.state],
    queryFn:async ({signal}) => (await axiosInstance.get<Channels>("inbox/channels",{signal})).data,
    refetchInterval:10000, staleTime:0,
  });
  const c=query.data?.channels.find(x=>x.provider===provider);
  if(query.isError) return <Button variant="outline" onClick={()=>void query.refetch()}>{t("Проверить канал чатов","Check chat channel")}</Button>;
  if(!c) return null;
  const active=c.channelId===query.data?.active;
  const { match, hybrid } = query.data ?? {};
  async function toggleHybrid(channel: Channel) {
    setPending(true);
    setError(false);
    try {
      await axiosInstance.put("inbox/hybrid", { channelId: channel.channelId, connectionId: hybrid ? null : match });
      await client.invalidateQueries();
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }
  async function select(channel:Channel){
    if(!active && !window.confirm(t("Использовать "+channel.phone+" для чатов и новых рассылок? Другие рассылки приостановятся. История сохранится в чатах.","Use "+channel.phone+" for chats and new campaigns? Other campaigns will pause. Chat history will be preserved.")))return;
    setPending(true);setError(false);
    try{
      await axiosInstance.put("inbox/primary",{provider,channelId:channel.channelId});
      await client.invalidateQueries();
    }catch{setError(true)}finally{setPending(false)}
  }
  return <section className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-4 md:mb-4">
    <div>
      <strong>{active?t("Основной канал чатов","Primary chat channel"):t("Чаты WhatsApp","WhatsApp chats")}</strong>
      <p className="text-sm text-muted-foreground">{c.phone} · {c.ready ? active?t("Включено","Enabled"):t("Дополнительный канал","Optional channel"):t("Нет соединения","Offline")}</p>
    </div>
    {provider === "astra" && active && (
      <Button variant="outline" asChild><Link href="/settings?tab=chat-import">{t("Импорт чатов", "Import chats")}</Link></Button>
    )}
    {!active && <Button disabled={!c.ready||pending} onClick={()=>void select(c)}>{t("Использовать для чатов","Use for chats")}</Button>}
    {provider === "astra" && (match || hybrid) && (
      <div className="flex w-full flex-wrap items-center justify-between gap-2 border-t pt-2 md:gap-4 md:pt-4">
        <div className="min-w-0 flex-1 basis-56 text-sm">
          <strong>{t("Гибридный WhatsApp", "Hybrid WhatsApp")} · {hybrid ? t("Включён", "On") : t("Доступен", "Available")}</strong>
          <p className="text-muted-foreground">{hybrid && hybrid !== match
            ? t("Отправка приостановлена. Проверьте оба подключения.", "Sending paused. Check both connections.")
            : active ? t("Личные чаты идут через Meta в течение 24 часов после ответа клиента. Первое сообщение и сообщения вне окна идут через AstraCalls. Рассылки и звонки не меняются.", "Personal chats use Meta for 24 hours after each customer message. AstraCalls handles first messages and messages outside the window. Campaigns and calls stay unchanged.")
            : t("Номера совпадают. Выберите AstraCalls для чатов, чтобы включить гибридный режим.", "Numbers match. Select AstraCalls for chats to enable hybrid mode.")}</p>
        </div>
        {active && <Button variant="outline" disabled={pending} onClick={() => void toggleHybrid(c)}>
          {hybrid ? t("Выключить", "Disable") : t("Включить", "Enable")}
        </Button>}
      </div>
    )}
    {error && <p role="alert" className="text-sm text-destructive">{t("Проверьте подключение и повторите попытку.","Check the connection and retry.")}</p>}
  </section>;
}
