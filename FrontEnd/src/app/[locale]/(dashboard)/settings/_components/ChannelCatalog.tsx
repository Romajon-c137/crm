"use client";

import { usePhone, useText } from "@/components/wa-calls/phone";
import { useTelegramBots } from "./TelegramSettings";
import Image from "next/image";
import { useTranslations } from "next-intl";
import { useQuery } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { ArrowLeft, ArrowRight, CircleAlert, CircleCheck, Phone, LoaderCircle } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Link } from "@/i18n/navigation";
import { axiosInstance } from "@/lib/api";
import { usePhoneLines } from "@/hooks/usePhoneLines";
import type { Settings } from "./MetaWhatsappSettings";
import type { Connection } from "./WazzupSettings";
import { wazzupStatus, phoneStatus } from "./ChannelStatus";

export const catalogUrl = "/settings?tab=channel-catalog";
type Channel = "channels" | "meta-whatsapp" | "telephony" | "telegram" | "whatsapp-calls";
type State = ReturnType<typeof wazzupStatus | typeof phoneStatus> |
  "error" | "access" | "added" | "unavailable" | "demo" | "checking";

function ChannelLogo({ channel }: { channel: Channel }) {
  if (channel === "whatsapp-calls")
    return <Image unoptimized src="/channels/whatsapp.svg" width={40} height={40} alt="" className="size-10 shrink-0" />;
  if (channel === "channels" || channel === "telegram")
    return <Image unoptimized src={channel === "channels" ? "/channels/wazzup.png" : "/channels/telegram.svg"}
      width={40} height={40} alt="" className="size-10 shrink-0" />;
  return (
    <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-secondary text-primary">
      {channel === "telephony" ? <Phone size={21} aria-hidden /> :
        <svg width="29" height="24" viewBox="0 0 36 24" fill="none" aria-hidden>
          <path stroke="currentColor" strokeWidth="3.6" d="M18 12C13 4 11 3 9 3 4 3 2 12 2 16c0 6 6 8 10 3L23 5C29-2 34 11 34 16c0 6-6 8-10 3L18 12Z" />
        </svg>}
    </span>
  );
}

export function ChannelHeader({channel, title}: {channel: Channel; title: string}) {
  const h = useTranslations("settingsHub");
  return (
    <header className="mb-5 space-y-3">
      <Button variant="link" size="sm" className="px-0" asChild>
        <Link href={catalogUrl}><ArrowLeft aria-hidden />{h("communication")}</Link>
      </Button>
      <div className="flex items-center gap-3">
        <ChannelLogo channel={channel} />
        <h2 className="settings-title mb-0!">{title}</h2>
      </div>
    </header>
  );
}

function ChannelCard({ channel, state, detail, count }: {
  channel: Channel; state: State; detail?: string; count?: number;
}) {
  const t = useTranslations("channelCenter");
  const nav = useTranslations("settings.nav");
  const tr = useText();
  const title = channel === "whatsapp-calls" ? tr("WhatsApp · Чаты и звонки", "WhatsApp · Chats and calls") : channel === "telephony" ? nav("telephony") : channel === "telegram" ? "Telegram" : "WhatsApp";
  const provider = { "whatsapp-calls": tr("AstraCalls · Рекомендуем", "AstraCalls · Recommended"), channels: "Wazzup", "meta-whatsapp": "Meta Cloud API · WABA", telephony: t("calls"), telegram: "Bot API" }[channel];
  const success = state === "connected" || state === "verified";
  const failed = ["offline","error","unreachable"].includes(state);
  const neutral = ["checking","demo","access","empty","unavailable","added","unknown"].includes(state);
  const action = state === "empty" ? "connect" : success || state === "added" ? "manage" :
    state === "intakeUnknown" || state === "unverified" || state === "unknown" ? "check" : "details";
  const content = (
    <Card className="h-full min-w-0 gap-4! p-4! ring-0 transition-colors group-hover:border-primary/60! group-active:bg-muted/60">
      <div className="flex min-h-11 items-center gap-3">
        <ChannelLogo channel={channel} />
        <div className="min-w-0"><h3>{title}</h3>
          {provider && <p className="text-[13px] text-muted-foreground">{provider}</p>}
        </div>
      </div>
      <div className="space-y-2">
        <Badge variant={failed ? "destructive" : "secondary"} className={"h-auto max-w-full whitespace-normal rounded-md py-1 " +
          (success ? "bg-emerald-100 text-emerald-800 [[data-crm-theme=dark]_&]:bg-emerald-950 [[data-crm-theme=dark]_&]:text-emerald-300" :
          neutral ? "bg-muted text-muted-foreground" : failed ? "" :
          "bg-amber-100 text-amber-900 [[data-crm-theme=dark]_&]:bg-amber-950 [[data-crm-theme=dark]_&]:text-amber-300")}>
          {success ? <CircleCheck aria-hidden /> : state === "checking" ? <LoaderCircle className="animate-spin" aria-hidden /> : !neutral && <CircleAlert aria-hidden />}
          {state === "added" ? t("added",{count: count!}) : t(state)}
        </Badge>
        {detail && <p className="break-words text-sm tabular-nums text-muted-foreground">{detail}</p>}
      </div>
      <span className="mt-auto flex items-center justify-between gap-2 border-t pt-3 font-medium text-primary">
        {t(action)} <ArrowRight size={16} aria-hidden />
      </span>
    </Card>
  );

  return <Link href={"/settings?tab="+channel} className="group rounded-xl outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">{content}</Link>;
}

function requestState(error: unknown) {
  return error ? isAxiosError(error) && error.response?.status === 403 ? "access" : "error" : "checking";
}

function MessagingCards({tenantId}: {tenantId: string}) {
  const wz = useQuery({
    queryKey: ["wazzup-settings", tenantId],
    queryFn: async ({signal}) => (await axiosInstance.get<Connection>("wazzup/settings", {signal})).data.connection,
    retry: false, gcTime: 0,
  });
  const meta = useQuery({
    queryKey: ["meta-whatsapp-settings", tenantId],
    queryFn: async ({signal}) => (await axiosInstance.get<Settings>("meta-whatsapp/settings", {signal})).data,
    retry: false, gcTime: 0,
  });
  const telegram = useTelegramBots(tenantId);
  const bots = telegram.data;
  const numbers = meta.data?.connections;
  return <>
    <ChannelCard channel="channels" state={wz.isSuccess ? wazzupStatus(wz.data) : requestState(wz.error)}
      detail={wz.isSuccess ? wz.data?.phone : undefined} />
    <ChannelCard channel="meta-whatsapp" state={!meta.isSuccess ? requestState(meta.error) :
      !numbers ? "unknown" : numbers.length ? "added" : meta.data.appId && meta.data.configId ? "empty" : "unavailable"}
      count={numbers?.length} detail={meta.isSuccess ? numbers?.[0]?.displayPhone : undefined} />
    <ChannelCard channel="telegram"
      state={!telegram.isSuccess ? requestState(telegram.error) : bots?.length ? "connected" : "empty"}
      detail={telegram.isSuccess && bots?.length
        ? `@${bots[0].username}${bots.length > 1 ? " +" + (bots.length - 1) : ""}`
        : undefined} />
  </>;
}

function CallsCard() {
  const { line } = usePhone();
  const tr = useText();
  if (!line?.enabled) return null;
  return <ChannelCard channel="whatsapp-calls"
    state={line.state === "ready" ? line.failed ? "attention" : "connected" :
      line.state === "none" || line.state === "expired" ? "empty" :
      line.state === "mismatch" ? "attention" : line.state === "offline" || line.state === "closing" ? "offline" : "checking"}
    detail={line.state === "pairing" ? line.method === "phone" ? tr("Привязка по номеру", "Linking by phone") : tr("Сканируйте QR-код", "Scan QR code") : line.phone} />;
}

function PhoneCard() {
  const t = useTranslations("channelCenter");
  const lines = usePhoneLines(true);
  const enabled = lines.data?.filter(line => line.enabled) ?? [];
  return <ChannelCard channel="telephony" state={lines.isSuccess ? phoneStatus(enabled) : requestState(lines.error)}
    detail={lines.isSuccess && enabled.length ? enabled.length === 1 ? enabled[0].name : t("lines",{count:enabled.length}) : undefined} />;
}

export function ChannelCatalog({tenantId, chat, calls}: {tenantId: string; chat: boolean; calls: boolean}) {
  return <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,236px),1fr))] gap-4">
    {(chat || calls) && <CallsCard />}
    {chat && <MessagingCards tenantId={tenantId} />}
    {calls && <PhoneCard />}

  </div>;
}
