import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { axiosInstance } from "@/lib/api";
import {
  enableWorkspacePush, getRegisteredWorkspacePush, supportsWorkspacePush, restoreCallPush, pushChoice,
} from "@/lib/workspace-push";
import { startTone } from "./tones";

type Translate = (ru: string, en: string) => string;

export function useCallPush(user: string | undefined, ready: boolean) {
  const enabled = !!user && ready && supportsWorkspacePush();
  const client = useQueryClient();
  useEffect(() => {
    if (!enabled || !user) return;
    const controller = new AbortController();
    const restore = () => {
      if (pushChoice(user) !== "on") return;
      void restoreCallPush(user, controller.signal).then(() => {
        if (!controller.signal.aborted)
          void client.invalidateQueries({ queryKey: ["workspace-push", "subscription", user] });
      }).catch(() => {
        if (!controller.signal.aborted) console.warn("AstraCalls: notification registration unavailable");
      });
    };
    restore();
    window.addEventListener("online", restore);
    void navigator.serviceWorker.getRegistration("/").then(reg => {
      if (reg?.active?.scriptURL === location.origin + "/workspace-push.js") return reg.update();
    }).catch(() => console.warn("AstraCalls: worker update unavailable"));
    return () => {
      controller.abort();
      window.removeEventListener("online", restore);
    };
  }, [enabled, user, client]);
  return useQuery({
    queryKey: ["workspace-push", "subscription", user],
    queryFn: ({signal}) => user ? getRegisteredWorkspacePush(user, signal) : null,
    enabled,
    retry: false,
  });
}

export function CallSetup({ user, storageKey, sound, unlock, push, t }: {
  user: string;
  storageKey: string;
  sound: boolean;
  unlock: () => void;
  push: ReturnType<typeof useCallPush>;
  t: Translate;
}) {
  const client = useQueryClient();
  const [hidden, hide] = useState(() => {
    try { return localStorage.getItem(storageKey) === "later" || pushChoice(user) === "off"; } catch { return false; }
  });
  function remember(choice: "later" | "enabled") {
    try { localStorage.setItem(storageKey, choice); } catch {}
    hide(true);
  }
  const [busy, setBusy] = useState(false);
  const [failed, fail] = useState(false);
  const supported = supportsWorkspacePush();
  const denied = supported && Notification.permission === "denied";
  const needsPush = supported && !push.isPending && (!push.data || denied);
  const needsRepair = needsPush && Notification.permission === "granted";
  useEffect(() => {
    if (!sound || (supported && (push.isPending || needsPush))) return;
    try { localStorage.setItem(storageKey, "enabled"); } catch {}
  }, [sound, supported, push.isPending, needsPush, storageKey]);
  if (hidden || (supported && push.isPending) || (sound && !needsPush && !busy)) return null;

  async function setup() {
    unlock();
    if (busy) return;
    if (!needsPush || denied) return remember("enabled");
    setBusy(true);
    fail(false);
    try {
      if (Notification.permission !== "granted" &&
        await Notification.requestPermission() !== "granted") return remember("enabled");
      const { data } = await axiosInstance.get<{publicKey: string | null}>("workspace/push/key");
      if (!data.publicKey) throw Error();
      await enableWorkspacePush(data.publicKey, user);
      await client.invalidateQueries({queryKey: ["workspace-push", "subscription"]});
      remember("enabled");
    } catch {
      fail(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="fixed right-2 top-2 z-40 flex max-w-[calc(100vw-1rem)] items-center gap-2 rounded-xl border bg-background p-2 text-sm shadow-md">
      {denied && <span>{t("Разрешите уведомления в настройках сайта", "Allow notifications in site settings")}</span>}
      {(!sound || !denied) && (
        <Button variant="outline" size="sm" disabled={busy} onClick={setup}>
          {busy ? t("Подключение…", "Connecting…") :
            failed ? t("Не подключено. Повторить", "Setup failed. Retry") :
            needsRepair ? t("Восстановить уведомления звонков", "Restore call notifications") :
            needsPush && !denied ? t("Включить звук и уведомления", "Enable sound and notifications") :
            t("Включить звук звонков", "Enable ringtone")}
        </Button>
      )}
      <Button size="sm" variant="ghost" aria-label={t("Позже", "Later")} onClick={() => remember("later")}>×</Button>
    </div>
  );
}

export function stopNotice(id: string) {
  const worker = navigator.serviceWorker?.controller;
  if (worker) worker.postMessage({kind: "wa-stop", id, until: Date.now() + 40000});
}

export function useIncomingTone(id: string | undefined, until: number,
  context: AudioContext | undefined, subscribed: boolean, caller?: string) {
  useEffect(() => {
    if (!id || !context || context.state !== "running") return;
    const name = "wa-ring-" + id;
    const android = subscribed && /Android/i.test(navigator.userAgent);
    let fallback: Notification | undefined;
    let controller: AbortController | undefined;
    let systemRinging = false;
    const onSystemRing = (event: MessageEvent) => {
      if (event.data?.kind !== "wa-ringing" || event.data.id !== id) return;
      systemRinging = true;
      controller?.abort();
    };
    const update = () => {
      controller?.abort();
      if (systemRinging || Date.now() >= until || (document.hidden && subscribed)) return;
      const ctrl = controller = new AbortController();
      const ring = async () => {
        if (ctrl.signal.aborted) return;
        if (subscribed) {
          // A system call that arrived first keeps ownership of the ringtone.
          if (!navigator.locks && !android) return;
          // Give the Android system notification priority. Retain a foreground
          // ringtone if push delivery fails or is delayed.
          if (android) await new Promise(resolve => setTimeout(resolve, 1200));
          if (ctrl.signal.aborted) return;
          const reg = await navigator.serviceWorker.getRegistration("/").catch(() => undefined);
          const notices = await reg?.getNotifications({tag: "wa-" + id}).catch(() => []);
          if (notices?.some(n => !n.data?.quiet)) return;
        }
        if (ctrl.signal.aborted || context.state !== "running" || Date.now() >= until) return;
        if (!subscribed && document.hidden && typeof Notification !== "undefined" &&
            Notification.permission === "granted") {
          try {
            fallback = new Notification("WhatsApp · Deer CRM", {
              tag: "wa-" + id, body: caller, silent: true, requireInteraction: true,
            });
            fallback.onclick = () => window.focus();
          } catch { /* Mobile browsers require a registered push worker. */ }
        }
        const stop = startTone(context, true, until);
        await new Promise<void>(resolve => ctrl.signal.addEventListener("abort", () => resolve(), {once:true}));
        stop();
        fallback?.close();
      };
      const job = navigator.locks ? navigator.locks.request(name, {signal:ctrl.signal}, ring) : ring();
      void job.catch(() => {
        if (!ctrl.signal.aborted) console.warn("AstraCalls: ringtone unavailable");
      }).finally(() => {
        if (subscribed && document.hidden && Date.now() < until)
          navigator.serviceWorker?.controller?.postMessage({kind:"wa-handoff",id,until});
      });
    };
    if (android) navigator.serviceWorker.addEventListener("message", onSystemRing);
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      if (android) navigator.serviceWorker.removeEventListener("message", onSystemRing);
      document.removeEventListener("visibilitychange", update);
      controller?.abort();
    };
  }, [id, until, context, subscribed, caller]);
}
