"use client";
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { axiosInstance } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { RouteRow } from "./LeadRouting";

export function useTelegramBots(tenantId: string) {
  return useQuery({
    queryKey: ["telegram", tenantId],
    queryFn: async ({ signal }) =>
      (await axiosInstance.get<{ id: string; username: string }[]>("telegram/settings", { signal })).data,
    retry: false,
    gcTime: 0,
  });
}

export function TelegramSettings({tenantId}:{tenantId:string}) {
  const t=useTranslations("channelCenter");
  const settings = useTranslations("settings");
  const [token,setToken]=useState("");
  const bots = useTelegramBots(tenantId);
  const save=useMutation({
    mutationFn:async(id:string)=>{
      if(id) await axiosInstance.delete("telegram/"+id);
      else await axiosInstance.post("telegram/connect",{token:token.trim()});
    },
    onSuccess:async(_,id)=>{if (!id) setToken(""); await bots.refetch();},
  });
  return <div className="space-y-2 md:space-y-4">
    {bots.isPending && <p role="status">{t("checking")}</p>}
    {bots.isError && (
      <div className="flex flex-wrap items-center gap-2">
        <p role="alert" className="text-sm text-destructive">{t("error")}</p>
        <Button variant="outline" disabled={bots.isFetching} onClick={() => void bots.refetch()}>
          {t("retry")}
        </Button>
      </div>
    )}
    {bots.isSuccess && bots.data.map(b=><Card key={b.id} className="min-w-0 gap-3! p-4! ring-0">
      <RouteRow source="telegram" tenantId={tenantId} channelId={b.id} name={"@"+b.username}/>
      {save.isError && save.variables === b.id && (
        <p role="alert" className="text-sm text-destructive">{settings("wazzup.operationError")}</p>
      )}
      <Button className="self-start" variant="outline" size="sm" disabled={save.isPending} onClick={()=>{if(confirm(t("tgConfirm")+" @"+b.username+"?")) save.mutate(b.id);}}>{t("tgOff")}</Button>
    </Card>)}
    <Card className="min-w-0 gap-3! p-4! ring-0">
      <h3>{t("connect")} · Telegram Bot API</h3>
      <p className="text-sm text-muted-foreground">{t("tgHelp")}</p>
      <form className="flex flex-wrap gap-2" onSubmit={e=>{
        e.preventDefault();
        if (token.trim() && !save.isPending && bots.isSuccess) save.mutate("");
      }}>
        <Input className="min-w-40 flex-1" disabled={save.isPending} type="password" placeholder="BotFather · Token" aria-label="Telegram Bot Token" autoComplete="new-password" value={token} onChange={e=>setToken(e.target.value)}/>
        <Button disabled={!token.trim()||save.isPending||!bots.isSuccess}>{save.isPending && !save.variables ? t("checking") : t("connect")}</Button>
      </form>
      {save.isError && !save.variables && <p role="alert" className="text-sm text-destructive">{t("tgError")}</p>}
    </Card>
  </div>;
}
