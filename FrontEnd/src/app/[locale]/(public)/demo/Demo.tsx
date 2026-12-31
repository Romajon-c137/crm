"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Maximize2, Minimize2, RotateCcw, Smile } from "lucide-react";

import { Link } from "@/i18n/navigation";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogClose,
} from "@/components/ui/dialog";

const key = "deer:workspace-demo:v2";

export default function Demo({ destination }: { destination: string }) {
  const [upgrade, setUpgrade] = useState(false);
  const guest = destination === "/register";
  const frameRef = useRef<HTMLIFrameElement>(null);
  const locale = useLocale();
  const t = useTranslations("interactive");
  const port = useRef<MessagePort | null>(null);
  const [full, setFull] = useState(false);
  const [generation, setGeneration] = useState(0);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [timeout, setTimeoutState] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => setTimeoutState(true), 20000);
    return () => {
      window.clearTimeout(timer);
      port.current?.close();
    };
  }, [generation]);
  useEffect(() => {
    if (!full || upgrade) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const exit = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !document.querySelector('[role="dialog"]')
      )
        setFull(false);
    };
    window.addEventListener("keydown", exit);
    return () => {
      document.body.style.overflow = previous;
      window.removeEventListener("keydown", exit);
    };
  }, [full, upgrade]);

  function reset() {
    if (!window.confirm(t("confirm"))) return;
    port.current?.close();
    try {
      localStorage.removeItem(key);
    } catch {
      setFailed(true);
    }
    setLoaded(false);
    setTimeoutState(false);
    setGeneration((n) => n + 1);
  }

  function start(frame: HTMLIFrameElement) {
    port.current?.close();
    const channel = new MessageChannel();
    port.current = channel.port1;
    let state = null;
    try {
      state = localStorage.getItem(key);
    } catch {
      setFailed(true);
    }
    channel.port1.onmessage = ({ data }) => {
      if (data?.type === "upgrade") setUpgrade(true);
      if (data?.type === "ready") setLoaded(true);
      if (data?.type === "exit") setFull(false);
      if (data?.type !== "save" || typeof data.state !== "string") return;
      try {
        localStorage.setItem(key, data.state);
      } catch {
        setFailed(true);
      }
    };
    frame.contentWindow?.postMessage({ type: "demo", locale, state }, "*", [
      channel.port2,
    ]);
  }

  return (
    <section
      data-demo=""
      aria-label={t("label")}
      className={
        (full
          ? "fixed inset-0 z-40 h-dvh"
          : "relative h-[min(850px,92dvh)] min-h-[620px] rounded-2xl border shadow-xl") +
        " flex min-w-0 flex-col overflow-hidden bg-white"
      }
    >
      <div className="flex items-center gap-2 bg-[#142945] px-3 py-2 text-sm text-white">
        <span className="size-2 shrink-0 rounded-full bg-emerald-400" />
        <strong className="mr-auto">{t("label")}</strong>
        <button
          onClick={reset}
          aria-label={t("reset")}
          className="flex items-center gap-2 rounded-lg p-2 hover:bg-white/10"
        >
          <RotateCcw size={16} />
          <span className="hidden sm:inline">{t("reset")}</span>
        </button>
        <button
          onClick={() => setFull(!full)}
          aria-label={t(full ? "collapse" : "expand")}
          className="rounded-lg p-2 hover:bg-white/10"
        >
          {full ? <Minimize2 size={18} /> : <Maximize2 size={18} />}
        </button>
      </div>
      <div className="relative min-h-0 flex-1">
        <iframe
          ref={frameRef}
          title={t("label")}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          key={generation}
          className="absolute inset-0 size-full border-0"
          src="/workspace-demo.html?v=3"
          onLoad={(event) => start(event.currentTarget)}
        />
        {!loaded && (
          <div
            role="status"
            className="absolute inset-0 grid place-items-center bg-white text-slate-700"
          >
            {timeout ? (
              <button onClick={reset}>{t("reset")}</button>
            ) : (
              <span className="size-7 animate-spin rounded-full border-2 border-blue-700 border-t-transparent" />
            )}
          </div>
        )}
      </div>
      <p className="border-t p-2 text-center text-xs text-slate-600">
        {t(failed ? "lost" : "hint")}
      </p>
      <Dialog open={upgrade} onOpenChange={setUpgrade}>
        <DialogContent
          className="gap-3 p-6 text-center"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            frameRef.current?.focus();
          }}
        >
          <Smile
            aria-hidden="true"
            size={46}
            strokeWidth={1.65}
            className="mx-auto fill-amber-200 text-amber-950"
          />
          <DialogTitle className="text-xl">
            {t(guest ? "joinTitle" : "openTitle")}
          </DialogTitle>
          <DialogDescription>
            {t(guest ? "joinBody" : "openBody")}
          </DialogDescription>
          <Link
            href={destination}
            prefetch={false}
            className="mt-2 rounded-lg bg-primary px-4 py-3 font-semibold text-primary-foreground hover:bg-primary/90"
          >
            {t(guest ? "join" : "openCrm")}
          </Link>
          <DialogClose className="rounded-lg py-2 font-medium hover:bg-muted">
            {t("resume")}
          </DialogClose>
        </DialogContent>
      </Dialog>
    </section>
  );
}
