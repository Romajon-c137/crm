"use client";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useTranslations, useLocale } from "next-intl";
import { Copy, Phone, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Link } from "@/i18n/navigation";
import { usePhoneLines } from "@/hooks/usePhoneLines";
import { API_BASE_URL, axiosInstance } from "@/lib/api";

type Setup = { id: string; secret: string; path: string };
export function TelephonySettings() {
  const t = useTranslations("telephony");
  const locale = useLocale();
  const [name, setName] = useState("");
  const [setup, setSetup] = useState<Setup>();
  const [pending, setPending] = useState("");
  const lines = usePhoneLines(true, 5000);
  async function run(id: string, action: () => Promise<void>) {
    if (pending) return;
    setPending(id);
    try {
      await action();
      await lines.refetch();
    } catch {
      toast.error(t("error"));
    } finally {
      setPending("");
    }
  }
  async function check(id: string) {
    const { data } = await axiosInstance.post<{ started: number }>(
      `telephony/connections/${id}/check`,
    );
    for (let i = 0; i < 10; i++) {
      await new Promise((resolve) => setTimeout(resolve, 1200));
      const updated = await lines.refetch();
      if (
        updated.data?.some(
          (l) => l.id === id && l.online && Number(l.verified) >= data.started,
        )
      ) {
        toast.success(t("online"));
        return;
      }
    }
    toast.error(t("failed"));
  }
  return (
    <section className="space-y-4">

      {lines.isLoading && <p>{t("loading")}</p>}
      {lines.isError && (
        <Button variant="outline" onClick={() => lines.refetch()}>
          {t("error")} · {t("retry")}
        </Button>
      )}
      {lines.data
        ?.filter((l) => l.enabled)
        .map((l) => (
          <article
            key={l.id}
            className="rounded-xl border bg-card p-4 sm:p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center gap-3">
              <Phone className="text-primary" size={20} />
              <strong className="break-all">{l.name}</strong>
              <span
                className={`ml-auto rounded-full px-3 py-1 text-xs font-medium ${l.online ? "bg-emerald-100 text-emerald-800" : "bg-muted text-muted-foreground"}`}
              >
                {t(l.online ? "online" : l.verified ? "offline" : "waiting")}
              </span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {[l.seen, l.verified].map((at, i) => (
                <div key={i} className="text-sm">
                  <div className="flex gap-2 items-center">
                    <span
                      className={`size-2 rounded-full ${(i ? l.online : l.receiving) ? "bg-emerald-500" : "bg-amber-500"}`}
                    />
                    {t(i ? "outgoing" : "incoming")}
                  </div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {at ? new Date(at).toLocaleString(locale) : "—"}
                  </div>
                </div>
              ))}
            </div>
            <Channels id={l.id} />
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                disabled={!!pending}
                onClick={() => run(l.id, () => check(l.id))}
              >
                <RefreshCw className={pending === l.id ? "animate-spin" : ""} />
                {t(pending === l.id ? "testing" : "check")}
              </Button>
              {l.verified && (
                <Button asChild>
                  <Link href="/calls">{t("title")}</Link>
                </Button>
              )}
              <Button
                className="sm:ml-auto text-destructive"
                variant="ghost"
                disabled={!!pending}
                onClick={() => {
                  if (confirm(t("confirm")))
                    void run("remove", async () => {
                      await axiosInstance.delete(
                        "telephony/connections/" + l.id,
                      );
                      if (setup?.id === l.id) setSetup(undefined);
                    });
                }}
              >
                {t("disconnect")}
              </Button>
            </div>
          </article>
        ))}
      {setup ? (
        <div className="rounded-xl border bg-card p-4 space-y-3">
          <p className="text-sm">{t("setup")}</p>
          {Object.entries({
            Webhook: new URL(API_BASE_URL + setup.path, location.origin).href,
            ID: setup.id,
            [t("key")]: setup.secret,
          }).map(([label, value]) => (
            <div key={label}>
              <span className="text-xs">{label}</span>
              <div className="flex gap-2">
                <Input
                  aria-label={label}
                  type={value === setup.secret ? "password" : "text"}
                  readOnly
                  value={value}
                />
                <Button
                  variant="outline"
                  aria-label={t("copy") + " " + label}
                  onClick={() =>
                    navigator.clipboard.writeText(value).then(
                      () => toast.success(t("copied")),
                      () => toast.error(t("error")),
                    )
                  }
                >
                  <Copy />
                </Button>
              </div>
            </div>
          ))}
          <Button onClick={() => setSetup(undefined)}>{t("close")}</Button>
        </div>
      ) : (
        <form
          className="settings-panel flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim())
              void run("create", async () => {
                const { data } = await axiosInstance.post<Setup>(
                  "telephony/connections",
                  { name: name.trim() },
                );
                setSetup(data);
                setName("");
              });
          }}
        >
          <Input
            className="min-w-36 flex-1"
            maxLength={80}
            required
            placeholder={t("name")}
            aria-label={t("name")}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button disabled={!!pending || !name.trim()}>
            <Plus />
            {t("add")}
          </Button>
        </form>
      )}
    </section>
  );
}

function Channels({ id }: { id: string }) {
  const t = useTranslations("telephony");
  const ru = useLocale() === "ru";
  const [saving, setSaving] = useState(false);
  const url = "telephony/connections/" + id + "/extensions";
  const q = useQuery({
    queryKey: ["telephony", "extensions", id],
    queryFn: async ({ signal }) =>
      (
        await axiosInstance.get<{
          members: { id: string; name: string }[];
          channels: { extension: string; userId: string | null }[];
        }>(url, { signal })
      ).data,
    refetchInterval: 15000,
  });
  async function assign(extension: string, userId: string) {
    setSaving(true);
    try {
      await axiosInstance.post(url, { extension, userId: userId || null });
      await q.refetch({ throwOnError: true });
      toast.success(ru ? "Привязка сохранена" : "Assignment saved");
    } catch {
      toast.error(t("error"));
    } finally {
      setSaving(false);
    }
  }
  return (
    <details className="border-t pt-4" open>
      <summary className="cursor-pointer text-sm font-semibold">
        {ru ? "Внутренние номера" : "Extensions"} ·{" "}
        {q.data?.channels.length ?? 0}
      </summary>
      {q.isError ? (
        <Button variant="ghost" onClick={() => q.refetch()}>
          {t("error")} · {t("retry")}
        </Button>
      ) : !q.data?.channels.length ? (
        <p className="text-xs text-muted-foreground mt-2">
          {ru ? "Ожидаем номера от АТС" : "Waiting for extensions"}
        </p>
      ) : (
        <>
          <p className="text-xs text-muted-foreground my-2">
            {ru
              ? "В журнале отображается текущая привязка номера."
              : "The journal shows the current assignment."}
          </p>
          <div className="grid gap-2 sm:grid-cols-2">
            {q.data.channels.map((c) => (
              <label
                key={c.extension}
                className="flex items-center gap-3 border-t py-2 text-sm"
              >
                <span className="font-mono font-semibold">#{c.extension}</span>
                <select
                  className="min-w-0 flex-1 rounded-md border bg-background p-2"
                  disabled={saving}
                  value={c.userId ?? ""}
                  onChange={(e) => void assign(c.extension, e.target.value)}
                >
                  <option value="">{ru ? "Не назначен" : "Unassigned"}</option>
                  {q.data.members.map((m) => (
                    <option value={m.id} key={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
        </>
      )}
    </details>
  );
}
