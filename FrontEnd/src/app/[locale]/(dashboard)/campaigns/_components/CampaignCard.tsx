"use client";

import { CalendarClock, ChevronRight, Clock3, MessageCircle, Pencil, Users } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { Campaign } from "@/services/campaigns.service";
import { Launch } from "./Launch";

const colors = {
  draft: "bg-muted text-muted-foreground",
  scheduled: "bg-blue-500/10 text-blue-700 dark:text-blue-300",
  running: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  paused: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  stopped: "bg-muted text-muted-foreground",
  completed: "bg-primary/10 text-primary",
};

export function CampaignCard({item, channel, onOpen, onEdit, onDone}: {
  item: Campaign; channel?: string; onOpen:()=>void; onEdit:()=>void; onDone:(section:string)=>void;
}) {
  const t=useTranslations("campaigns");
  const locale=useLocale();
  const draft=item.status==="draft", planned=item.status==="scheduled";
  const ready=draft || planned;
  const date=new Intl.DateTimeFormat(locale,{day:"numeric",month:"short",hour:"2-digit",minute:"2-digit"});
  const progress=item.total ? Math.min(100,Math.round(100*(item.sent+item.errors)/item.total)) : 0;
  const numbers = ready ? [["readyLabel",item.total],["skipLabel",item.skipped??0],["stageLabel",item.stageIds.length]] as const :
    [["delivered",item.delivered],["read",item.read],["replied",item.replied]] as const;
  return <Card className="group relative flex min-w-0 flex-col gap-2.5 rounded-xl border border-border/80 p-4 shadow-sm transition-shadow hover:shadow-md">
    <div className="flex items-center gap-2">
      <span className="inline-flex size-8 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"><MessageCircle className="size-[18px]"/></span>
      <span className="text-xs font-medium text-muted-foreground">WhatsApp</span>
      <span className={"ml-auto inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium "+colors[item.status]}><span className="size-1.5 rounded-full bg-current"/>{t("statuses."+item.status)}</span>
    </div>
    <button type="button" className="flex w-full grow flex-col gap-1.5 text-left" onClick={onOpen}>
      <span className="w-full truncate text-lg font-semibold tracking-tight group-hover:text-primary" title={item.name}>{item.name}</span>
      <span className="line-clamp-2 w-full text-sm leading-5 break-words text-muted-foreground">{item.text||t("noText")}</span>
    </button>
    {planned && item.scheduledAt ? <div className="flex items-center gap-2 text-sm font-medium text-primary"><CalendarClock className="size-4"/>{date.format(new Date(item.scheduledAt))}</div> :
    draft ? <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground"><span className="flex items-center gap-1.5"><Clock3 className="size-3.5"/>{t("intervalShort",{min:item.minSeconds,max:item.maxSeconds})}</span>{date.format(new Date(item.createdAt))}</div> :
    <div className="space-y-2"><div className="flex justify-between text-xs"><span>{t("sent")} · {item.sent}/{item.total}</span><span className={item.errors?"text-destructive":"text-muted-foreground"}>{item.errors?t("errors")+" · "+item.errors:progress+"%"}</span></div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary" style={{width:progress+"%"}}/></div></div>}
    <button type="button" onClick={onOpen} className="grid grid-cols-3 divide-x rounded-xl bg-muted/60 py-2 hover:bg-muted">
      {numbers.map(([label,value])=><span className="flex flex-col gap-1" key={label}><strong className="text-lg leading-5 font-semibold tabular-nums">{value}</strong><span className="text-[11px] text-muted-foreground">{t(label)}</span></span>)}
    </button>
    <div className="flex items-center justify-between gap-2 text-xs">
      <button type="button" onClick={onOpen} className="flex min-w-0 items-center gap-1 text-primary hover:underline"><Users className="size-3.5"/>{t(ready?"viewList":"statsLabel")}<ChevronRight className="size-3"/></button>
      {draft && <button type="button" className="flex items-center gap-1.5 font-medium text-muted-foreground hover:text-foreground" onClick={onEdit}><Pencil className="size-3.5"/>{t("editShort")}</button>}
    </div>
    {ready ? <div className="flex"><Launch item={item} channel={channel} onDone={onDone}/></div> :
      <Button variant="outline" className="w-full" size="sm" onClick={onOpen}>{t("viewResults")}<ChevronRight/></Button>}
  </Card>;
}
