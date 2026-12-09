"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { RefreshCw, Search } from "lucide-react";
import { isAxiosError } from "axios";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription,
  AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { WazzupFrame } from "@/components/WazzupFrame";
import { WazzupChatButton } from "@/components/WazzupChatButton";
import { WazzupStaffSettings } from "./WazzupStaffSettings";
import { Label } from "@/components/ui/label";
import { axiosInstance } from "@/lib/api";

type Channel = { channelId: string; plainId?: string | null };
type WebhookStatus = "active" | "inactive" | "conflict" | "unreachable" | "unavailable";
type Connection = {
  connection: {
    channelId: string;
    phone: string;
    webhook: WebhookStatus;
    channelState: "active" | "inactive" | "unavailable";
    receivedDialogs?: number;
    rolesTokenConfigured: boolean;
    oauth?: boolean;
  } | null;
};

export function WazzupSettings({ tenantId }: { tenantId: string }) {
  const t = useTranslations("settings.wazzup");
  const locale = useLocale();
  const result = useSearchParams().get("wazzup");
  const queryClient = useQueryClient();
  const [finishedOAuth, setFinishedOAuth] = useState(false);
  const oauth = useQuery({
    queryKey: ["wazzup-oauth-config", tenantId],
    queryFn: async () => (await axiosInstance.get<{ enabled: boolean }>("wazzup/oauth/config")).data,
    retry: false,
  });
  const selectingOAuth = result === "connected" && !finishedOAuth;
  const oauthChannels = useQuery({
    queryKey: ["wazzup-oauth-channels", tenantId],
    queryFn: async () => (await axiosInstance.get<Channel[]>("wazzup/oauth/channels")).data,
    enabled: selectingOAuth,
    retry: false,
  });
  const [oauthSelected, setOAuthSelected] = useState("");
  const [channelFrame, setChannelFrame] = useState<string | null>(null);
  const [apiKey, setApiKey] = useState("");
  const [channels, setChannels] = useState<Channel[] | null>(null);
  const [selected, setSelected] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const settingsKey = ["wazzup-settings", tenantId] as const;
  const connection = useQuery({
    queryKey: settingsKey,
    queryFn: async () => (await axiosInstance.get<Connection>("wazzup/settings")).data.connection,
    staleTime: 0,
    gcTime: 0,
  });

  const current = connection.data;
  const [replaceChannel, setReplaceChannel] = useState(false);

  async function perform(action: "list" | "save" | "remove") {
    setBusy(true);
    setError(false);
    try {
      if (action === "list") {
        setChannels(null);
        setSelected("");
        const { data } = await axiosInstance.post<Channel[]>("wazzup/settings/channels", { apiKey });
        setChannels(data);
        setSelected(data[0]?.channelId ?? "");
      } else {
        if (action === "save") {
          const { data } = await axiosInstance.put<Connection>("wazzup/settings", { apiKey, channelId: selected }, { timeout: 25000 });
          queryClient.setQueryData(settingsKey, data.connection);
        } else {
          await axiosInstance.delete("wazzup/settings");
          queryClient.setQueryData(settingsKey, null);
        }
        setApiKey("");
        setChannels(null);
        setSelected("");
        setReplaceChannel(false);
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: ["wazzup-status", tenantId] }),
          queryClient.invalidateQueries({ queryKey: ["wazzup-staff", tenantId] }),
          connection.refetch(),
        ]);
      }
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  async function connectOAuth() {
    setBusy(true);
    setError(false);
    try {
      const { data } = await axiosInstance.post<{ url: string }>("wazzup/oauth/start", undefined, { params: { locale } });
      window.location.assign(data.url);
    } catch {
      setError(true);
      setBusy(false);
    }
  }

  async function addChannel(transport: "whatsapp" | "wapi") {
    setBusy(true);
    setError(false);
    try {
      const { data } = await axiosInstance.post<{ url: string }>("wazzup/oauth/channel-frame", { transport });
      setChannelFrame(data.url);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  function finishOAuth() {
    setFinishedOAuth(true);
    setChannelFrame(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("wazzup");
    window.history.replaceState(window.history.state, "", url);
  }

  async function saveOAuth(channelId: string) {
    setBusy(true);
    setError(false);
    try {
      const { data } = await axiosInstance.put<Connection>("wazzup/oauth/channel", { channelId }, { timeout: 40000 });
      queryClient.setQueryData(settingsKey, data.connection);
      finishOAuth();
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["wazzup-status", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["wazzup-staff", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["wazzup-clients"] }),
      ]);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  async function enableIncoming(redirect = false) {
    setBusy(true);
    setError(false);
    try {
      await axiosInstance.post(redirect ? "wazzup/settings/incoming/redirect" : "wazzup/settings/incoming", undefined, { timeout: 15000 });
      await connection.refetch();
    } catch (error) {
      const webhook: WebhookStatus = isAxiosError(error) && error.response?.status === 409 ? "conflict" : "unavailable";
      queryClient.setQueryData<Connection["connection"]>(settingsKey, (previous) =>
        previous ? { ...previous, webhook } : previous,
      );
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-3xl space-y-4">
      <section className="space-y-4 rounded-xl border bg-card p-5">
        <header className="space-y-1">
          <h2 className="text-lg font-semibold">Wazzup · WhatsApp</h2>
          <p className="text-sm text-muted-foreground">{t("description")}</p>
        </header>
        {current && (
          <div className="space-y-4">
            <dl className="grid gap-3 rounded-lg border p-3 sm:grid-cols-2">
              <div className="space-y-1">
                <dt className="text-sm font-medium">{t("select")}</dt>
                <dd className="break-all text-sm">{current.phone || current.channelId}</dd>
                <dd role="status" className="text-sm text-muted-foreground">{t(`channelState.${current.channelState}`)}</dd>
              </div>
              <div className="space-y-1">
                <dt className="text-sm font-medium">{t("incoming")}</dt>
                <dd role="status" className={current.webhook === "active" ? "text-sm text-emerald-700 dark:text-emerald-400" : "text-sm text-muted-foreground"}>
                  {t(`webhook.${current.webhook}`)}
                </dd>
                {current.receivedDialogs !== undefined && (
                  <dd className="text-sm text-muted-foreground">{t("receivedDialogs", { count: current.receivedDialogs })}</dd>
                )}
              </div>
            </dl>
            <div className="flex flex-wrap items-center gap-2">
              <WazzupChatButton />
              <Button size="sm" variant="outline" disabled={busy || connection.isFetching} onClick={() => void connection.refetch()}>
                <RefreshCw aria-hidden="true" />{t("check")}
              </Button>
              {current.webhook === "inactive" || current.webhook === "unavailable" ? (
                <Button size="sm" disabled={busy} onClick={() => void enableIncoming()}>{t("enableIncoming")}</Button>
              ) : null}
              {current.webhook === "conflict" && (
                <AlertDialog>
                  <AlertDialogTrigger asChild><Button size="sm" disabled={busy}>{t("redirectIncoming")}</Button></AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>{t("redirectIncoming")}</AlertDialogTitle>
                      <AlertDialogDescription>{t("redirectDescription")}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
                      <AlertDialogAction onClick={() => void enableIncoming(true)}>{t("redirectConfirm")}</AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => setReplaceChannel((visible) => !visible)}>
                {t(replaceChannel ? "cancel" : "replace")}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy} onClick={() => void perform("remove")}>{t("disconnect")}</Button>
            </div>
          </div>
        )}
        {oauth.data?.enabled && (!current || replaceChannel || selectingOAuth || result === "error") && (
          <Button disabled={busy} onClick={() => void connectOAuth()}>{t("connectOAuth")}</Button>
        )}
        {result === "error" && <p role="alert" className="text-destructive">{t("oauthError")}</p>}
        {selectingOAuth && (
          <div className="space-y-2">
            {oauthChannels.isPending && <p role="status">{t("working")}</p>}
            {oauthChannels.isError && <p role="alert" className="text-destructive">{t("oauthError")}</p>}
            {oauthChannels.data?.length === 0 && <p>{t("empty")}</p>}
            {!!oauthChannels.data?.length && (
              <div className="flex flex-wrap items-center gap-3">
                <select className="h-10 rounded-md border bg-background px-3" aria-label={t("select")} disabled={busy}
                  value={oauthSelected || oauthChannels.data[0].channelId} onChange={(event) => setOAuthSelected(event.target.value)}>
                  {oauthChannels.data.map((channel) => (
                    <option key={channel.channelId} value={channel.channelId}>{channel.plainId || channel.channelId}</option>
                  ))}
                </select>
                <Button disabled={busy} onClick={() => void saveOAuth(oauthSelected || oauthChannels.data![0].channelId)}>
                  {t("save")}
                </Button>
              </div>
            )}
            {channelFrame ? (
              <>
                <WazzupFrame url={channelFrame} className="h-[36rem] w-full rounded-md border" />
                <Button variant="outline" disabled={busy} onClick={() => {
                  setChannelFrame(null);
                  void oauthChannels.refetch();
                }}>{t("refreshOAuthChannels")}</Button>
              </>
            ) : (
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" disabled={busy} onClick={() => void addChannel("whatsapp")}>{t("addWhatsApp")}</Button>
                <Button variant="outline" disabled={busy} onClick={() => void addChannel("wapi")}>{t("addWaba")}</Button>
              </div>
            )}
            <Button variant="ghost" disabled={busy} onClick={finishOAuth}>{t("cancel")}</Button>
          </div>
        )}
        {!selectingOAuth && !connection.isPending && (!current || replaceChannel) && (
          <div className="space-y-3">
            <p className="text-sm text-muted-foreground">{t("keyHint")}</p>
            <div className="space-y-2">
              <Label htmlFor="wazzup-api-key">{t("apiKey")}</Label>
              <Input id="wazzup-api-key" type="password" autoComplete="off" value={apiKey} disabled={busy}
                onChange={(event) => {
                  setApiKey(event.target.value);
                  setChannels(null);
                  setSelected("");
                }} />
            </div>
            <Button className="w-full sm:w-auto" disabled={busy || !apiKey.trim()} onClick={() => void perform("list")}>
              <Search aria-hidden="true" />
              {t("find")}
            </Button>
            {channels?.length === 0 && <p>{t("empty")}</p>}
            {channels && channels.length > 0 && (
              <div className="flex flex-wrap items-center gap-3">
                <select className="h-10 rounded-md border bg-background px-3" aria-label={t("select")} disabled={busy}
                  value={selected} onChange={(event) => setSelected(event.target.value)}>
                  {channels.map((channel) => (
                    <option key={channel.channelId} value={channel.channelId}>{channel.plainId || channel.channelId}</option>
                  ))}
                </select>
                <Button disabled={busy || !selected} onClick={() => void perform("save")}>{t("save")}</Button>
              </div>
            )}
          </div>
        )}
        {(busy || connection.isPending) && <p role="status">{t("working")}</p>}
        {(error || connection.isError) && <p role="alert" className="text-destructive">{t("error")}</p>}
      </section>
      {current && (
        <WazzupStaffSettings key={current.channelId} tenantId={tenantId} channelId={current.channelId}
          tokenConfigured={current.rolesTokenConfigured} oauth={current.oauth} refresh={connection.refetch} />
      )}
    </div>
  );
}
