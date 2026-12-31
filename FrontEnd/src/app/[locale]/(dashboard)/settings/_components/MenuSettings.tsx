"use client";

import { Eye, EyeOff } from "lucide-react";
import { useTranslations } from "next-intl";
import { useWorkspace, useUpdateWorkspace } from "@/hooks/useWorkspace";
import { Skeleton } from "@/components/ui/skeleton";

const keys = [
  "chat",
  "crm",
  "calls",
  "campaigns",
  "tasks",
  "team",
  "reports",
  "settings",
] as const;

export function MenuSettings() {
  const t = useTranslations("settings.nav");
  const opt = useTranslations("workspaceOptions");
  const nav = useTranslations("sidebar.nav");
  const campaign = useTranslations("campaigns");
  const { data, isError } = useWorkspace();
  const update = useUpdateWorkspace();
  if (isError) return <p role="alert">{t("menuError")}</p>;
  if (!data) return <Skeleton className="h-64 w-full" />;
  const hidden = data.hiddenMenuItems ?? [];
  return (
    <section className="space-y-3">
      <p className="text-sm text-muted-foreground">{t("menuHint")}</p>
      <div className="divide-y rounded-xl border bg-card">
        <div className="flex justify-end gap-2 px-3 py-2 text-xs text-muted-foreground">
          <span className="w-16 text-center">{opt("visible")}</span>
          <span className="w-16 text-center">{opt("enabled")}</span>
        </div>
        {keys.map((key) => {
          const label =
            key === "crm"
              ? "CRM"
              : key === "campaigns"
                ? campaign("title")
                : nav(key);
          const on = !hidden.includes(key);
          const folded = hidden.includes("more:" + key);
          const rest = hidden.filter(
            (id) => id !== key && id !== "more:" + key,
          );
          const set = (next: string[]) =>
            update.mutate({ hiddenMenuItems: next });
          return (
            <div
              key={key}
              className={`${key === "campaigns" ? "hidden md:flex" : "flex"} min-h-12 items-center justify-between gap-2 pl-4 pr-3 text-sm font-medium`}
            >
              {label}
              {key === "settings" ? (
                <span className="text-xs font-normal text-muted-foreground">
                  {t("alwaysVisible")}
                </span>
              ) : (
                <div className="flex gap-2">
                  <button
                    type="button"
                    className="grid h-11 w-16 place-items-center text-muted-foreground hover:text-primary disabled:opacity-30"
                    aria-label={opt(folded ? "show" : "hide") + " · " + label}
                    title={opt(folded ? "show" : "hide")}
                    disabled={!on || update.isPending}
                    onClick={() =>
                      set(folded ? rest : [...rest, "more:" + key])
                    }
                  >
                    {folded || !on ? <EyeOff size={17} /> : <Eye size={17} />}
                  </button>
                  <button
                    type="button"
                    role="switch"
                    aria-label={label}
                    aria-checked={on}
                    disabled={update.isPending}
                    className="flex h-11 w-16 items-center justify-center rounded-md outline-offset-2 disabled:opacity-60"
                    onClick={() => set(on ? [...rest, key] : rest)}
                  >
                    <span
                      className={`flex h-5 w-9 rounded-full p-0.5 transition-colors ${on ? "bg-primary" : "bg-muted-foreground/50"}`}
                    >
                      <span
                        className={`size-4 rounded-full bg-white shadow transition-transform ${on ? "translate-x-4" : ""}`}
                      />
                    </span>
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
