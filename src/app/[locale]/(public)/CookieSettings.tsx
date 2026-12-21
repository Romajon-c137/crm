"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Analytics } from "@vercel/analytics/next";
import { SpeedInsights } from "@vercel/speed-insights/next";

const key = "nstore:analytics:v1";
type Choice = "yes" | "no";

function readChoice() {
  try {
    const value = localStorage.getItem(key);
    if (value === "yes" || value === "no") return value;
  } catch {
    // Storage may be disabled by browser policy.
  }
  return null;
}

export function CookieSettings() {
  const t = useTranslations("landing.cookies");
  const [choice, setChoice] = useState<Choice | null>();
  const dialog = useRef<HTMLDialogElement>(null);
  const checkbox = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setChoice(readChoice()));
    return () => cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key !== key && event.key !== null) return;
      const value = readChoice();
      if (value !== "yes" && choice === "yes") location.reload();
      else setChoice(value);
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [choice]);

  function save(value: Choice) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // The choice still applies to the current document.
    }
    dialog.current?.close();
    setChoice(value);
    if (choice === "yes" && value === "no") location.reload();
  }

  function configure() {
    if (checkbox.current) checkbox.current.checked = choice === "yes";
    dialog.current?.showModal();
  }

  const action = "rounded-lg border border-border px-3 py-2 font-medium hover:bg-muted";
  return (
    <>
      {choice === "yes" && <><Analytics /><SpeedInsights /></>}
      <button className="mb-3 text-sm underline" onClick={configure}>{t("settings")}</button>
      {choice === null && (
        <aside aria-label={t("settings")} className="fixed inset-x-3 bottom-3 z-50 mx-auto max-w-xl rounded-2xl border border-border bg-card p-4 text-left text-sm shadow-xl">
          <p>{t("notice")}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className={action} onClick={() => save("yes")}>{t("accept")}</button>
            <button className={action} onClick={() => save("no")}>{t("decline")}</button>
            <button className={action} onClick={configure}>{t("settings")}</button>
          </div>
        </aside>
      )}
      <dialog ref={dialog} aria-labelledby="cookie-title" className="m-auto w-[min(92vw,28rem)] rounded-2xl bg-card p-6 text-left text-foreground backdrop:bg-black/50">
        <h2 id="cookie-title" className="text-xl font-semibold">{t("settings")}</h2>
        <p className="my-4 text-sm">{t("details")}</p>
        <label className="mb-5 flex items-center gap-2">
          <input type="checkbox" ref={checkbox} />{t("analytics")}
        </label>
        <button className={action} onClick={() => save(checkbox.current?.checked ? "yes" : "no")}>{t("save")}</button>
        <button className="ml-3 underline" onClick={() => dialog.current?.close()}>{t("close")}</button>
      </dialog>
    </>
  );
}
