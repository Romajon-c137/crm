"use client";

import { DeerTemplates } from "./MetaTemplates";
import { signupError } from "./MetaSignupError";
import { useLocale } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleAlert, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useApiError } from "@/hooks/useApiError";
import { axiosInstance } from "@/lib/api";
import { MetaBillingTabs, MetaPaymentLink } from "./MetaBilling";
import {
  prepareFacebookSdk,
  runEmbeddedSignup,
} from "./MetaWhatsappSettings.signup";

export type Settings = {
  appId: string | null;
  configId: string | null;
  connections: {
    id: string;
    phoneNumberId: string;
    wabaId: string;
    displayPhone: string;
    verifiedName: string | null;
  }[];
};

type PreparedSession = {
  state: string;
  configId: string;
  sdk: Awaited<ReturnType<typeof prepareFacebookSdk>>;
};

export function MetaWhatsappSettings({ tenantId }: { tenantId: string }) {
  const t = useTranslations("settings.metaWhatsapp");
  const ui = useTranslations("channelMeta");
  const billing = useTranslations("settings.metaBilling");
  const getApiError = useApiError();
  const client = useQueryClient();
  const settingsKey = ["meta-whatsapp-settings", tenantId] as const;
  const settings = useQuery({
    queryKey: settingsKey,
    queryFn: async ({ signal }) =>
      (await axiosInstance.get<Settings>("meta-whatsapp/settings", { signal }))
        .data,
    gcTime: 0,
    retry: false,
  });
  const locale = useLocale();
  const msg = useCallback(
    (ru: string, en: string) => (locale === "en" ? en : ru),
    [locale],
  );
  const storageKey = "wa-status:" + tenantId;
  const [registered, setRegistered] = useState(false);
  const [step, setStep] = useState("start");
  type Attempt = { phoneNumberId: string; wabaId: string; until: number; previousId?: string; error?: string };
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const remember = useCallback((value: Attempt | null) => {
    setAttempt(value);
    try {
      if (value) sessionStorage.setItem(storageKey, JSON.stringify(value));
      else sessionStorage.removeItem(storageKey);
      sessionStorage.removeItem(storageKey + ":error");
    } catch {}
  }, [storageKey]);

  const operation = useRef<AbortController | null>(null);
  const [prepared, setPrepared] = useState<PreparedSession | null>(null);
  const [coexistence, setCoexistence] = useState(true);
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const needsPin = !coexistence && !registered;
  const [feedback, setFeedback] = useState<{
    text: string;
    error: boolean;
  } | null>(null);

  const info = () =>
    ({
      start: t("working"),
      waiting: msg(
        "Завершите вход в окне Meta. Если оно не появилось, разрешите всплывающие окна для CRM и повторите вход.",
        "Complete sign-in in the Meta window. If it did not open, allow pop-ups and try again.",
      ),
      code: msg(
        "Вход выполнен. Ждём данные номера от Meta…",
        "Signed in. Waiting for the phone number…",
      ),
      ids: msg(
        "Номер выбран. Ждём завершения входа…",
        "Number selected. Waiting for authorization…",
      ),
      save: msg(
        "Проверяем номер и подключаем сообщения…",
        "Verifying the number and subscribing to messages…",
      ),
    })[step as "start" | "waiting" | "code" | "ids" | "save"];

  useEffect(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem(storageKey) || "null");
      if (saved?.phoneNumberId && saved.wabaId && Number.isFinite(saved.until))
        setAttempt(saved);
      // Legacy timestamps cannot identify a number. Show the server list only.
    } catch {}
  }, [storageKey]);

  const { refetch } = settings;
  useEffect(() => {
    if (!attempt || busy || settings.isFetching || settings.isPending) return;
    if (settings.isSuccess && settings.data.connections.some(
      c => c.id !== attempt.previousId && c.phoneNumberId === attempt.phoneNumberId && c.wabaId === attempt.wabaId,
    )) {
      remember(null);
      setFeedback({ text: t("connected"), error: false });
      return;
    }
    if (Date.now() >= attempt.until) {
      if (settings.isSuccess) {
        remember(null);
        setFeedback({
          text: attempt.error || (attempt.previousId
            ? msg("Не удалось подтвердить обновление доступа Meta.", "Could not confirm Meta access renewal.")
            : msg("Номер не подключён.", "Number not connected.")),
          error: true,
        });
      }
      return;
    }
    // Poll only the read endpoint. Never replay the one-time signup code.
    const timer = setTimeout(() => void refetch(), 3000);
    return () => clearTimeout(timer);
  }, [attempt, busy, settings.isFetching, settings.isPending, settings.isSuccess,
      settings.data, settings.dataUpdatedAt, settings.errorUpdatedAt, refetch, msg, t, remember]);
  useEffect(() => () => operation.current?.abort(), []);
  useEffect(() => {
    if (!prepared) return;
    const expiry = setTimeout(
      () => {
        setPrepared(null);
        setPin("");
        setFeedback({ text: t("timedOut"), error: true });
      },
      2 * 60 * 1000,
    );
    return () => clearTimeout(expiry);
  }, [prepared, t]);

  async function perform(action: (signal: AbortSignal) => Promise<void>) {
    if (operation.current) return;
    const current = new AbortController();
    operation.current = current;
    setFeedback(null);
    setStep("start");
    setBusy(true);
    try {
      await action(current.signal);
    } catch (error) {
      if (current.signal.aborted) return;
      const reason = error instanceof Error ? error.message : "";
      switch (reason) {
        case "cancelled":
          setFeedback({ text: t("cancelled"), error: false });
          break;
        case "timedOut":
        case "sdkFailed":
        case "signupFailed":
          setFeedback({ text: t(reason), error: true });
          break;
        default:
          setFeedback({
            text:
              signupError(error, msg) ||
              getApiError(error, t("operationFailed")),
            error: true,
          });
      }
    } finally {
      operation.current = null;
      if (!current.signal.aborted) setBusy(false);
    }
  }

  function prepare() {
    setCoexistence(true);
    setPin("");
    setRegistered(false);
    const { appId, configId } = settings.data ?? {};
    if (!appId || !configId) return;
    void perform(async (signal) => {
      const sdk = await prepareFacebookSdk(appId);
      if (signal.aborted) return;
      const { data } = await axiosInstance.post<{ state: string }>(
        "meta-whatsapp/session",
        {},
        { signal },
      );
      if (!signal.aborted) setPrepared({ sdk, configId, state: data.state });
    });
  }

  function connect() {
    if (!prepared || !settings.data) return;

    const { connections } = settings.data;
    const { sdk, configId, state } = prepared;
    if (needsPin && pin.length !== 6) return;
    const registrationPin = needsPin ? pin : undefined;
    setPrepared(null);
    setPin("");
    void perform(async (signal) => {
      // The SDK opens its popup synchronously in this click handler.
      const signup = await runEmbeddedSignup(
        window,
        sdk,
        configId,
        signal,
        undefined,
        coexistence,
        setStep,
      );
      const target = {
        phoneNumberId: signup.phoneNumberId,
        wabaId: signup.wabaId,
        previousId: connections.find(c =>
          c.phoneNumberId === signup.phoneNumberId && c.wabaId === signup.wabaId,
        )?.id,
        until: Date.now() + 135000,
      };
      setStep("save");
      remember(target);
      try {
        await axiosInstance.post(
          "meta-whatsapp/connect",
          { ...signup, state, pin: registrationPin },
          { signal, timeout: 125000 },
        );
      } catch (error) {
        if (signal.aborted) return;
        const status = (error as { response?: { status?: number } })?.response?.status;
        const response = (error as { response?: { data?: unknown } })?.response;
        const rejected = status === 502 && /WA_(AUTH|PHONE|REGISTER|SUBSCRIBE|SAVE)_/.test(
          JSON.stringify(response?.data ?? {}),
        );
        if (rejected || (status && status >= 400 && status < 500 && status !== 408)) {
          remember({ ...target, until: 0, error: signupError(error, msg) || getApiError(error, t("operationFailed")) });
        }
        await refetch();
        return;
      }
      remember(null);
      await Promise.all([
        client.invalidateQueries({ queryKey: settingsKey }),
        client.invalidateQueries({
          queryKey: ["meta-whatsapp-billing", tenantId],
        }),
      ]);
      if (!signal.aborted) setFeedback({ text: t("connected"), error: false });
    });
  }

  function disconnect(id: string) {
    void perform(async (signal) => {
      await axiosInstance.delete(
        `meta-whatsapp/connections/${encodeURIComponent(id)}`,
        { signal },
      );
      await Promise.all([
        client.invalidateQueries({ queryKey: settingsKey }),
        client.invalidateQueries({
          queryKey: ["meta-whatsapp-billing", tenantId],
        }),
      ]);
      if (!signal.aborted)
        setFeedback({ text: t("disconnected"), error: false });
    });
  }

  const canConnect = Boolean(settings.data?.appId && settings.data.configId);

  return (
    <MetaBillingTabs
      tenantId={tenantId}
      templates={
        settings.data ? (
          <DeerTemplates connections={settings.data.connections} />
        ) : settings.isPending ? (
          <Skeleton className="h-32" />
        ) : (
          <Button disabled={settings.isFetching} onClick={() => void settings.refetch()}>{billing("retry")}</Button>
        )
      }
    >
      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle role="heading" aria-level={3}>
            {ui("numbers")}
          </CardTitle>
          {settings.isSuccess && canConnect && !prepared && (
            <Button size="sm" disabled={busy || !!attempt} onClick={prepare}>
              <Plus aria-hidden="true" />
              {t("connect")}
            </Button>
          )}
        </CardHeader>
        <CardContent className="space-y-4">
          {settings.isPending && (
            <div role="status" aria-label={t("loading")} className="space-y-3">
              <Skeleton className="h-5 w-48 max-w-full" />
              <Skeleton className="h-5 w-32 max-w-full" />
            </div>
          )}
          {settings.isError && (
            <div className="flex flex-wrap items-center gap-3">
              <p role="alert" className="text-sm text-destructive">
                {t("loadFailed")}
              </p>
              <Button
                size="sm"
                variant="outline"
                disabled={settings.isFetching}
                onClick={() => void settings.refetch()}
              >
                {t("retry")}
              </Button>
            </div>
          )}
          {settings.isSuccess && (
            <>
              {!canConnect && (
                <div className="flex items-start gap-2 rounded-lg bg-muted p-3 text-sm">
                  <CircleAlert
                    aria-hidden="true"
                    className="mt-0.5 size-4 shrink-0 text-muted-foreground"
                  />
                  <p>{t("unavailable")}</p>
                </div>
              )}
              {settings.data.connections.length === 0 && (
                <p className="text-sm text-muted-foreground">{t("empty")}</p>
              )}
              {settings.data.connections.length > 0 && (
                <ul className="divide-y">
                  {settings.data.connections.map(
                    ({ id, displayPhone, verifiedName }) => (
                      <li
                        key={id}
                        className="flex flex-wrap items-center justify-between gap-3 py-3"
                      >
                        <div className="min-w-0 break-words">
                          <p className="text-sm font-medium tabular-nums">
                            {displayPhone} · {msg("Подключено", "Connected")}
                          </p>
                          {verifiedName && (
                            <p className="text-sm text-muted-foreground">
                              {verifiedName}
                            </p>
                          )}
                        </div>
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button size="sm" variant="ghost" disabled={busy || !!attempt}>
                              {t("disconnect")}
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>
                                {t("disconnectTitle", { phone: displayPhone })}
                              </AlertDialogTitle>
                              <AlertDialogDescription>
                                {t("disconnectDescription")}
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>
                                {t("cancel")}
                              </AlertDialogCancel>
                              <AlertDialogAction onClick={() => disconnect(id)}>
                                {t("disconnect")}
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      </li>
                    ),
                  )}
                </ul>
              )}
              {canConnect && prepared && (
                <section className="space-y-4 rounded-lg bg-muted/50 p-4">
                  <h3 className="text-sm font-semibold">
                    {coexistence ? t("mobileMode") : ui("authorize")}
                  </h3>
                  <p className="text-sm text-muted-foreground">
                    {coexistence ? (
                      t("mobileHint")
                    ) : (
                      <>{billing("stepMeta")} {billing("stepNumber")}</>
                    )}
                  </p>
                  {!coexistence && (
                    <div className="space-y-2">
                      <label className="flex gap-2">
                        <input
                          type="checkbox"
                          checked={registered}
                          onChange={(e) => {
                            setRegistered(e.target.checked);
                            setPin("");
                          }}
                        />
                        {msg(
                          "Номер уже зарегистрирован в Cloud API",
                          "Already registered with Cloud API",
                        )}
                      </label>
                      {needsPin && (
                        <>
                          <Label htmlFor="meta-connect-pin">
                            {ui("pinLabel")}
                          </Label>
                          <Input
                            id="meta-connect-pin"
                            className="w-44"
                            type="password"
                            inputMode="numeric"
                            autoComplete="new-password"
                            maxLength={6}
                            value={pin}
                            aria-describedby="meta-connect-pin-help"
                            onChange={(event) =>
                              setPin(event.target.value.replace(/[^0-9]/g, ""))
                            }
                          />
                          <p
                            id="meta-connect-pin-help"
                            className="text-sm text-muted-foreground"
                          >
                            {t("pin")}
                          </p>
                        </>
                      )}
                    </div>
                  )}
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      disabled={busy || (needsPin && pin.length !== 6)}
                      onClick={connect}
                    >
                      {t("continue")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        setPrepared(null);
                        setPin("");
                      }}
                    >
                      {t("cancel")}
                    </Button>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="link"
                    disabled={busy}
                    onClick={() => {
                      setRegistered(false);
                      setCoexistence(!coexistence);
                      setPin("");
                      setFeedback(null);
                    }}
                  >
                    {t(coexistence ? "cloudMode" : "backToMobile")}
                  </Button>
                </section>
              )}
            </>
          )}
          {busy && (
            <p role="status" className="text-sm text-muted-foreground">
              {info()}
            </p>
          )}
          {!busy && attempt && !settings.isError && (
            <p role="status">{msg("Проверяем подключение номера…", "Checking the connection…")}</p>
          )}
          {feedback && (
            <p
              role={feedback.error ? "alert" : "status"}
              className={
                feedback.error ? "text-sm text-destructive" : "text-sm"
              }
            >
              {feedback.text}
            </p>
          )}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle role="heading" aria-level={3}>
            {billing("paymentTitle")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2">
          <p className="text-sm text-muted-foreground">
            {billing("stepPayment")} {billing("paymentHint")}
          </p>
          <MetaPaymentLink />
        </CardContent>
      </Card>
    </MetaBillingTabs>
  );
}
