"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import {
  Check,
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
type Connection = {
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
  const result = useSearchParams().get("wazzup");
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
  const channelId = selected || channels.data?.[0]?.channelId;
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
      <section className="overflow-hidden rounded-xl border bg-card">
        {(!current || selecting) && (
          <header className="flex flex-wrap items-center gap-4 p-4 sm:p-5">
            <div className="grid size-12 shrink-0 place-items-center rounded-xl bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300">
              <MessageCircle aria-hidden="true" className="size-6" />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="text-lg font-semibold">Wazzup</h2>
              <p className="text-sm text-muted-foreground">
                {t("connectionSubtitle")}
              </p>
            </div>
          </header>
        )}

        {selecting ? (
          <div className="space-y-4 border-t p-4 sm:p-5">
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
              <p role="alert" className="text-sm text-destructive">
                {t("oauthError")}
              </p>
            )}
            {channels.data?.length === 0 && (
              <p className="text-sm text-muted-foreground">{t("empty")}</p>
            )}
            {!!channels.data?.length && (
              <div className="space-y-2">
                <Label htmlFor="wazzup-channel">{t("select")}</Label>
                <select
                  id="wazzup-channel"
                  className="h-10 w-full rounded-md border bg-background px-3 text-sm sm:max-w-sm"
                  disabled={busy}
                  value={channelId}
                  onChange={(event) => setSelected(event.target.value)}
                >
                  {channels.data.map((item) => (
                    <option key={item.channelId} value={item.channelId}>
                      {item.plainId || item.channelId}
                    </option>
                  ))}
                </select>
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
                {channelId && (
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
          <div className="space-y-5 p-4 sm:p-5">
            <dl className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1">
                <dt className="text-sm text-muted-foreground">{t("select")}</dt>
                <dd className="break-all font-medium">
                  {current.phone || current.channelId}
                </dd>
                <dd className="inline-flex items-center gap-1.5 text-xs font-medium">
                  {current.channelState === "active" && (
                    <Check
                      aria-hidden="true"
                      className="size-3.5 text-emerald-600 dark:text-emerald-400"
                    />
                  )}
                  {t(
                    current.channelState === "active"
                      ? "channelConnected"
                      : `channelState.${current.channelState}`,
                  )}
                </dd>
              </div>
              <div className="space-y-1">
                <dt className="text-sm text-muted-foreground">
                  {t("incoming")}
                </dt>
                <dd className="text-sm font-medium">
                  {t(`webhook.${current.webhook}`)}
                </dd>
                {current.receivedDialogs !== undefined && (
                  <dd className="text-xs text-muted-foreground">
                    {t("receivedDialogs", { count: current.receivedDialogs })}
                  </dd>
                )}
              </div>
            </dl>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" asChild>
                <Link href="/chat">
                  <MessageCircle aria-hidden="true" />
                  {t("openConversations")}
                </Link>
              </Button>
              {(current.webhook === "inactive" ||
                current.webhook === "unavailable") && (
                <Button
                  size="sm"
                  disabled={busy}
                  onClick={() => void enableIncoming()}
                >
                  {t("enableIncoming")}
                </Button>
              )}
              {current.webhook === "conflict" && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button size="sm" disabled={busy}>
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
              <Button
                size="sm"
                variant="outline"
                disabled={busy || connection.isFetching}
                onClick={() => void connection.refetch()}
              >
                <RefreshCw aria-hidden="true" />
                {t("check")}
              </Button>
            </div>
            <div className="flex flex-wrap gap-2 border-t pt-3">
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
                    <AlertDialogTitle>{t("disconnect")}</AlertDialogTitle>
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
          </div>
        ) : (
          <div className="space-y-3 border-t p-4 sm:p-5">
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
              <p role="status" className="text-sm text-muted-foreground">
                {t("loginUnavailable")}
              </p>
            )}
          </div>
        )}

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
            {(feedback || connection.isError) && (
              <p role="alert" className="text-destructive">
                {t(feedback ?? "operationError")}
              </p>
            )}
          </div>
        )}
      </section>

      {current && !selecting && (
        <details className="rounded-xl border bg-card">
          <summary className="cursor-pointer px-5 py-4 text-sm font-semibold">
            {t("staff")}
          </summary>
          <WazzupStaffSettings
            key={current.channelId}
            tenantId={tenantId}
            channelId={current.channelId}
            tokenConfigured={current.rolesTokenConfigured}
          />
        </details>
      )}
    </div>
  );
}
