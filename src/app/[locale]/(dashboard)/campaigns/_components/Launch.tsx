"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { CalendarClock, CalendarX2, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { TooltipProvider, Tooltip, TooltipTrigger, TooltipContent } from "@/components/ui/tooltip";
import { AlertDialog, AlertDialogContent, AlertDialogHeader, AlertDialogTitle, AlertDialogDescription, AlertDialogFooter, AlertDialogCancel } from "@/components/ui/alert-dialog";
import { useApiError } from "@/hooks/useApiError";
import { campaignsService, type Campaign } from "@/services/campaigns.service";

type Mode = "start" | "schedule" | "unschedule";
function localInput(d: Date) {
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}
export function Launch({ item, channel, onDone, initialPlan }: { initialPlan?: boolean; item: Campaign; channel?: string; onDone?: (section:string) => void }) {
  const t = useTranslations("campaigns");
  const locale = useLocale();
  const client = useQueryClient();
  const apiError = useApiError();
  const [mode, setMode] = useState<Mode | null>(initialPlan ? "schedule" : null);
  const [time, setTime] = useState(() => initialPlan ? localInput(new Date(Date.now()+3600000)) : "");
  const [error, setError] = useState(false);
  const scheduled = item.status === "scheduled";
  const scheduleLabel = scheduled ? t("reschedule") : t("scheduleAction");
  const open = (next: Mode) => {
    setError(false);
    setTime(localInput(scheduled && item.scheduledAt ? new Date(item.scheduledAt) : new Date(Date.now()+3600000)));
    setMode(next);
  };
  const check = useQuery({
    queryKey: ["campaigns", "launch", item.id],
    queryFn: () => campaignsService.detail(item.id),
    enabled: !!mode, gcTime: 0, retry: false, refetchOnWindowFocus: false,
  });
  const send = useMutation({
    mutationFn: ({action, revision, iso}: {action:Mode;revision:string;iso?:string}) => campaignsService.action(item.id, action, revision, iso),
    onSuccess: async (_, {action}) => {
      setMode(null);
      toast.success(t(action === "schedule" ? "planned" : action === "unschedule" ? "returned" : "started"));
      await client.invalidateQueries({ queryKey: ["campaigns"] });
      onDone?.(action === "schedule" ? "scheduled" : action === "unschedule" ? "drafts" : "active");
    },
    onError: e => { toast.error(apiError(e)); setMode(null); void client.invalidateQueries({queryKey:["campaigns"]}); },
  });
  const hard = !channel ? t("noChannel") : channel !== item.channelId ? t("changedChannel") :
    !item.text.trim() ? t("emptyText") : !(item.total + (item.skipped ?? 0)) ? t("emptyGroup") : "";
  const why = hard || (!item.total ? item.blockedReason || t("noReady") : "");
  const data = check.data;
  const count = data?.total ?? 0;
  const invalid = !data || data.status !== item.status || check.isFetching || check.isError ||
    (mode !== "unschedule" && (data.channelId !== channel || (mode === "start" && !count)));
  const title = mode === "schedule" ? scheduleLabel : mode === "unschedule" ? t("unschedule") : t("start");
  const start = <Button size="sm" disabled={!!why} className="w-full" onClick={() => open("start")}><Send className="size-3.5"/>{t("startShort")}</Button>;
  function confirm() {
    if (!mode || !data || invalid || send.isPending) return;
    const d = new Date(time);
    if (mode === "schedule" && (!Number.isFinite(d.getTime()) || d.getTime() <= Date.now() || localInput(d)!==time)) {
      setError(true); return;
    }
    send.mutate({action:mode,revision:data.revision,iso:mode==="schedule"?d.toISOString():undefined});
  }
  return <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
    <Button size="sm" variant="outline" disabled={!!hard} title={hard || scheduleLabel} onClick={() => open("schedule")} className="flex-1"><CalendarClock/>{scheduleLabel}</Button>
    {why ? <TooltipProvider><Tooltip><TooltipTrigger asChild><span tabIndex={0} aria-label={why} className="flex flex-1">{start}</span></TooltipTrigger>
      <TooltipContent className="max-w-64">{why}</TooltipContent></Tooltip></TooltipProvider> : <div className="flex-1">{start}</div>}
    {scheduled && <Button size="icon-sm" variant="outline" title={t("unschedule")} aria-label={t("unschedule")} onClick={() => open("unschedule")}><CalendarX2/></Button>}
    <AlertDialog open={!!mode} onOpenChange={v => { if (!v && !send.isPending) setMode(null); }}>
      <AlertDialogContent className="max-h-[90dvh] overflow-y-auto">
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{data?.name ?? item.name}</AlertDialogDescription>
        </AlertDialogHeader>
        {check.isFetching ? t("loading") : check.isError ? apiError(check.error) : !data || data.status !== item.status ? t("draftChanged") : mode === "unschedule" ?
          <p className="text-sm">{t("returnHint")}</p> : <>
          <div className="max-h-28 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-sm">{data.text}</div>
          {mode === "schedule" ? <>
            <label className="space-y-2 text-sm font-medium"><span>{t("scheduleDate")}</span>
              <Input type="datetime-local" min={localInput(new Date())} value={time} onChange={e=>{setTime(e.target.value);setError(false)}}/>
            </label>
            <div className="flex flex-wrap gap-2">{[30,60,180].map(m=><Button size="sm" variant="outline" key={m} onClick={()=>{setTime(localInput(new Date(Date.now()+m*60000)));setError(false)}}>{t("inMinutes",{count:m})}</Button>)}</div>
            {error && <p role="alert" className="text-sm text-destructive">{t("future")}</p>}
            <p className="text-xs text-muted-foreground">{t("localTime")} · {Intl.DateTimeFormat(locale).resolvedOptions().timeZone}</p>
            <p className="text-sm">{t("planHint",{count:data.recipients.length})}</p>
          </> : <p className="text-sm">{count ? t("confirm.start", {count}) : data.blockedReason || t("noReady")}</p>}
          {!!data.skipped && <p className="text-xs text-muted-foreground">{t("skippedTotal",{count:data.skipped})}</p>}
        </>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={send.isPending}>{t("cancel")}</AlertDialogCancel>
          <Button disabled={invalid || send.isPending} onClick={confirm}>{title}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}
