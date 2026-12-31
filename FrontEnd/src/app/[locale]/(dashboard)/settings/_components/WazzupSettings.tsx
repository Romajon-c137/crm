"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "@/i18n/navigation";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import {
  Check,
  Inbox,
  Users,
  ExternalLink,
  MessageCircle,
  Plug,
  RefreshCw,
} from "lucide-react";
import { isAxiosError } from "axios";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { Label } from "@/components/ui/label";
import { WazzupFrame } from "@/components/WazzupFrame";
import { Link } from "@/i18n/navigation";
import { WazzupStaffSettings } from "./WazzupStaffSettings";
import { axiosInstance } from "@/lib/api";

type Channel = { channelId: string; plainId?: string | null };
type WebhookStatus =
  | "active"
  | "inactive"
  | "conflict"
  | "unreachable"
  | "unavailable";
export type Connection = {
  connection: {
    channelId: string;
    phone: string;
    webhook: WebhookStatus;
    channelState: "active" | "inactive" | "unavailable";
    receivedDialogs?: number;
    rolesTokenConfigured: boolean;
  } | null;
};
type Feedback = "popupBlocked" | "oauthError" | "operationError";

export function WazzupSettings({ tenantId }: { tenantId: string }) {
  const t = useTranslations("settings.wazzup");
  const locale = useLocale();
  const center = useTranslations("channelCenter");
  const params = useSearchParams();
  const result = params.get("wazzup");
  const view = params.get("view");
  const router = useRouter();
  const tab = view === "staff" || view === "settings" ? view : "overview";
  function switchTab(next: string) {
    if (tab === next) return;
    const query = new URLSearchParams(params.toString());
    query.set("view", next);
    router.push("/settings?" + query.toString(), { scroll: false });
  }
  const queryClient = useQueryClient();
  const stopPopup = useRef<(() => void) | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [selecting, setSelecting] = useState(result === "connected");
  const [selected, setSelected] = useState("");
  const [channelFrame, setChannelFrame] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(
    result === "error" ? "oauthError" : null,
  );

  useEffect(() => () => stopPopup.current?.(), []);

  const config = useQuery({
    queryKey: ["wazzup-oauth-config", tenantId],
    queryFn: async () =>
      (await axiosInstance.get<{ enabled: boolean }>("wazzup/oauth/config"))
        .data,
    retry: false,
  });
  const channels = useQuery({
    queryKey: ["wazzup-oauth-channels", tenantId],
    queryFn: async () =>
      (await axiosInstance.get<Channel[]>("wazzup/oauth/channels")).data,
    enabled: selecting,
    retry: false,
  });
  const settingsKey = ["wazzup-settings", tenantId] as const;
  const connection = useQuery({
    queryKey: settingsKey,
    queryFn: async () =>
      (await axiosInstance.get<Connection>("wazzup/settings")).data.connection,
    staleTime: 0,
    gcTime: 0,
  });
  const current = connection.data;
  const channelId = selected
    ? channels.data?.find(item => item.channelId === selected)?.channelId
    : channels.data?.[0]?.channelId;
  const canConnect = config.data?.enabled && !connection.isError;

  async function connect() {
    setFeedback(null);
    const popupWindow = window.open(
      "",
      "_blank",
      "popup=yes,width=560,height=720",
    );
    if (!popupWindow) {
      setFeedback("popupBlocked");
      return;
    }
    popupWindow.opener = null;
    popupWindow.document.title = "Wazzup";
    popupWindow.document.body.textContent = t("working");
    const popup = crypto.randomUUID();
    const channel = new BroadcastChannel(`wazzup:${popup}`);
    const abort = new AbortController();

    const stop = () => {
      if (stopPopup.current !== stop) return;
      stopPopup.current = null;
      window.clearTimeout(timeout);
      channel.close();
      abort.abort();
      popupWindow.close();
    };

    const timeout = window.setTimeout(() => {
      stop();
      setWaiting(false);
      setFeedback("oauthError");
    }, 600_000);

    stopPopup.current = stop;
    setWaiting(true);
    channel.onmessage = ({ data }) => {
      stop();
      setWaiting(false);
      if (data?.connected === true) {
        void queryClient.invalidateQueries({
          queryKey: ["wazzup-oauth-channels", tenantId],
        });
        setSelected("");
        setSelecting(true);
      } else {
        setFeedback("oauthError");
      }
    };

    try {
      const { data } = await axiosInstance.post<{
        url: string;
        loopback: boolean;
      }>("wazzup/oauth/start", undefined, {
        params: { locale, popup },
        signal: abort.signal,
      });
      if (data.loopback) throw new Error("Wazzup browser OAuth is unavailable");
      popupWindow.location.replace(data.url);
    } catch {
      if (abort.signal.aborted) return;
      stop();
      setWaiting(false);
      setFeedback("oauthError");
    }
  }

  function exitSelection() {
    setSelecting(false);
    setChannelFrame(null);
    setSelected("");
    const url = new URL(window.location.href);
    url.searchParams.delete("wazzup");
    window.history.replaceState(window.history.state, "", url);
  }

  async function changeConnection(action: "save" | "disconnect", id?: string) {
    setBusy(true);
    setFeedback(null);
    try {
      if (action === "save") {
        const { data } = await axiosInstance.put<Connection>(
          "wazzup/oauth/channel",
          { channelId: id },
          { timeout: 40000 },
        );
        queryClient.setQueryData(settingsKey, data.connection);
      } else {
        await axiosInstance.delete("wazzup/settings");
        queryClient.setQueryData(settingsKey, null);
      }
      exitSelection();
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ["wazzup-status", tenantId],
        }),
        queryClient.invalidateQueries({ queryKey: ["wazzup-staff", tenantId] }),
        queryClient.invalidateQueries({ queryKey: ["wazzup-clients"] }),
        queryClient.invalidateQueries({
          queryKey: ["wazzup-messages", tenantId],
        }),
        queryClient.invalidateQueries({ queryKey: ["wazzup-inbox", tenantId] }),
      ]);
    } catch {
      setFeedback("operationError");
    } finally {
      setBusy(false);
    }
  }

  async function addChannel(transport: "whatsapp" | "wapi") {
    setBusy(true);
    setFeedback(null);
    try {
      const { data } = await axiosInstance.post<{ url: string }>(
        "wazzup/oauth/channel-frame",
        { transport },
      );
      setChannelFrame(data.url);
    } catch {
      setFeedback("operationError");
    } finally {
      setBusy(false);
    }
  }

  async function enableIncoming(redirect = false) {
    setBusy(true);
    setFeedback(null);
    try {
      await axiosInstance.post(
        redirect
          ? "wazzup/settings/incoming/redirect"
          : "wazzup/settings/incoming",
        undefined,
        { timeout: 15000 },
      );
      await connection.refetch();
    } catch (error) {
      const webhook: WebhookStatus =
        isAxiosError(error) && error.response?.status === 409
          ? "conflict"
          : "unavailable";
      queryClient.setQueryData<Connection["connection"]>(
        settingsKey,
        (previous) => (previous ? { ...previous, webhook } : previous),
      );
      setFeedback("operationError");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-4">
      <section className={current && !selecting ? "space-y-4" : "overflow-hidden rounded-xl border bg-card"}>
        {selecting ? (
          <div className="space-y-4 p-4 sm:p-5">
            <div className="space-y-1">
              <p className="flex items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-400">
                <Check aria-hidden="true" className="size-4" />
                {t("signedIn")}
              </p>
              <h3 className="font-semibold">{t("chooseChannel")}</h3>
              <p className="text-sm text-muted-foreground">
                {t("chooseChannelHint")}
              </p>
            </div>
            {channels.isPending && (
              <p role="status" className="text-sm text-muted-foreground">
                {t("working")}
              </p>
            )}
            {channels.isError && (
              <div className="flex flex-wrap items-center gap-2">
                <p role="alert" className="text-sm text-destructive">{t("oauthError")}</p>
                <Button variant="outline" disabled={busy || channels.isFetching} onClick={() => void channels.refetch()}>
                  {center("retry")}
                </Button>
              </div>
            )}
            {channels.isSuccess && channels.data.length === 0 && (
              <p className="text-sm text-muted-foreground">{t("empty")}</p>
            )}
            {channels.isSuccess && !!channels.data.length && (
              <div className="space-y-2">
                <Label htmlFor="wazzup-channel">{t("select")}</Label>
                <Select disabled={busy} value={channelId ?? ""} onValueChange={setSelected}>
                  <SelectTrigger id="wazzup-channel" className="w-full sm:max-w-sm"><SelectValue placeholder={t("select")} /></SelectTrigger>
                  <SelectContent>
                    {channels.data.map((item) => (
                      <SelectItem key={item.channelId} value={item.channelId}>
                        {item.plainId || item.channelId}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {channelFrame ? (
              <>
                <WazzupFrame
                  url={channelFrame}
                  className="h-[36rem] w-full rounded-lg border"
                />
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => {
                    setChannelFrame(null);
                    setSelected("");
                    void channels.refetch();
                  }}
                >
                  <RefreshCw aria-hidden="true" />
                  {t("refreshOAuthChannels")}
                </Button>
              </>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
                {channels.isSuccess && channelId && (
                  <Button
                    disabled={busy || channels.isFetching}
                    onClick={() => void changeConnection("save", channelId)}
                  >
                    {t("connectChannel")}
                  </Button>
                )}
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => void addChannel("whatsapp")}
                >
                  {t("addWhatsApp")}
                </Button>
                <Button
                  variant="outline"
                  disabled={busy}
                  onClick={() => void addChannel("wapi")}
                >
                  {t("addWaba")}
                </Button>
                <Button variant="ghost" disabled={busy} onClick={exitSelection}>
                  {t("cancel")}
                </Button>
              </div>
            )}
          </div>
        ) : current ? (
          <Tabs value={tab} onValueChange={switchTab} className="min-w-0 flex-col gap-4">
            <TabsList variant="line" className="w-full justify-start border-b">
              {(["overview","staff","settings"] as const).map(key => (
                <TabsTrigger key={key} value={key} className="text-[13px] sm:text-sm">{center(key)}</TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value="overview" className="divide-y rounded-xl border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
              <strong className="break-all text-lg tabular-nums">{current.phone || current.channelId}</strong>
              <Button size="sm" variant="outline" asChild>
                <Link href="/chat">
                  <MessageCircle aria-hidden="true" />
                  {t("openConversations")}
                </Link>
              </Button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold">{t("connectionStatus")}</h3>
                <p className={current.channelState === "active"
                  ? "text-sm text-emerald-700 [[data-crm-theme=dark]_&]:text-emerald-300"
                  : "text-sm text-amber-800 [[data-crm-theme=dark]_&]:text-amber-300"}>
                  {t(current.channelState === "active" ? "channelConnected" : `channelState.${current.channelState}`)}
                </p>
              </div>
              <Button
                size="sm"
                variant={current.channelState !== "active" && current.webhook !== "inactive" && current.webhook !== "conflict" ? "default" : "outline"}
                disabled={busy || connection.isFetching}
                onClick={() => void connection.refetch()}
              >
                <RefreshCw aria-hidden="true" className={connection.isFetching ? "animate-spin" : undefined} />
                {connection.isFetching ? center("checking") : t("check")}
              </Button>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
              <div className="min-w-0 flex-[1_1_16rem] space-y-1">
                <h3 className="flex items-center gap-2 text-sm font-semibold">
                  <Inbox aria-hidden="true" className="size-4 text-muted-foreground" />
                  {t("incoming")}
                </h3>
                <p className="text-sm text-muted-foreground">{current.webhook === "unavailable" ? center("intakeFailed") : t(`webhook.${current.webhook}`)}</p>
                {current.receivedDialogs !== undefined && (
                  <p className="text-xs text-muted-foreground">{t("receivedDialogs", { count: current.receivedDialogs })}</p>
                )}
              </div>
              {current.webhook !== "active" && (
                <Button size="sm" variant="outline" onClick={() => switchTab("settings")}>
                  {current.webhook === "unavailable" || current.webhook === "unreachable" ? center("details") : center("configure")}
                </Button>
              )}
            </div>
            </TabsContent>
            <TabsContent value="settings" className="space-y-4">
              <section className="settings-panel space-y-3">
                <h3>{t("incoming")}</h3>
                <p className="text-sm text-muted-foreground">{current.webhook === "unavailable" ? center("intakeFailed") : t(`webhook.${current.webhook}`)}</p>
                <Button size="sm" variant="outline" disabled={busy || connection.isFetching} onClick={() => void connection.refetch()}>
                  <RefreshCw aria-hidden className={connection.isFetching ? "animate-spin" : ""} />{center("retry")}
                </Button>
              {current.webhook === "inactive" && (
                <Button className="h-auto max-w-full whitespace-normal py-2" size="sm" disabled={busy || connection.isFetching} onClick={() => void enableIncoming()}>
                  {t("enableIncoming")}
                </Button>
              )}
              {current.webhook === "conflict" && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button size="sm" className="h-auto max-w-full whitespace-normal py-2" disabled={busy}>
                      {t("redirectIncoming")}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>
                        {t("redirectIncoming")}
                      </AlertDialogTitle>
                      <AlertDialogDescription>
                        {t("redirectDescription")}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() => void enableIncoming(true)}
                      >
                        {t("redirectConfirm")}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
            </section>
              <section className="settings-panel space-y-3">
                <h3>{t("manageChannel")}</h3>
                <p className="break-all tabular-nums">{current.phone || current.channelId}</p>
                <div className="flex flex-wrap gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={!canConnect || busy || waiting}
                  onClick={() => void connect()}
                >
                  {t("replace")}
                </Button>
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="text-destructive"
                      disabled={busy || waiting}
                    >
                      {t("disconnect")}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>{t("disconnect")} · {current.phone || current.channelId}</AlertDialogTitle>
                      <AlertDialogDescription>
                        {t("disconnectHint")}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
                      <AlertDialogAction
                        onClick={() => void changeConnection("disconnect")}
                      >
                        {t("disconnect")}
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              </div>
              </section>
            </TabsContent>
            <TabsContent value="staff">
        <section className="rounded-xl border bg-card">
          <h2 className="flex items-center gap-2 px-4 py-4 font-semibold sm:px-5">
            <Users aria-hidden="true" className="size-4 text-primary" />
            {t("staff")}
          </h2>
          <WazzupStaffSettings
            key={current.channelId}
            tenantId={tenantId}
            channelId={current.channelId}
            tokenConfigured={current.rolesTokenConfigured}
          />
        </section>
            </TabsContent>
          </Tabs>
        ) : connection.isSuccess ? (
          <div className="space-y-3 p-4 sm:p-5">
            <p className="text-sm text-muted-foreground">{t("loginHint")}</p>
            <Button
              disabled={!canConnect || connection.isPending || busy || waiting}
              onClick={() => void connect()}
            >
              <Plug aria-hidden="true" />
              {t("connectOAuth")}
              <ExternalLink
                aria-hidden="true"
                className="size-3.5 opacity-70"
              />
            </Button>
            {(config.isError || config.data?.enabled === false) && (
              <div className="flex flex-wrap items-center gap-2">
                <p role="status" className="text-sm text-muted-foreground">{t("loginUnavailable")}</p>
                {config.isError && (
                  <Button variant="outline" disabled={config.isFetching} onClick={() => void config.refetch()}>
                    {center("retry")}
                  </Button>
                )}
              </div>
            )}
          </div>
        ) : null}

        {(waiting ||
          busy ||
          connection.isPending ||
          feedback ||
          connection.isError) && (
          <div className="flex flex-wrap items-center gap-2 border-t px-5 py-3 text-sm sm:px-6">
            {waiting && (
              <>
                <p role="status" className="text-muted-foreground">
                  {t("waitingForLogin")}
                </p>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    stopPopup.current?.();
                    setWaiting(false);
                  }}
                >
                  {t("cancel")}
                </Button>
              </>
            )}
            {(busy || connection.isPending) && (
              <p role="status" className="text-muted-foreground">
                {t("working")}
              </p>
            )}
            {connection.isError && <Button variant="outline" disabled={connection.isFetching} onClick={() => void connection.refetch()}>{center("retry")}</Button>}
            {(feedback || connection.isError) && (
              <p role="alert" className="text-destructive">
                {t(feedback ?? "operationError")}
              </p>
            )}
          </div>
        )}
      </section>


    </div>
  );
}
