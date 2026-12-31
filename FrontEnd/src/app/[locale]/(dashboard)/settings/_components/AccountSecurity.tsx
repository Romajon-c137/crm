"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { axiosInstance } from "@/lib/api";

type Security = {
  email: string | null;
  phone: string | null;
  hasPassword: boolean;
  hasGoogle: boolean;
  sessions: { id: string; current: boolean; expiresAt: string }[];
};

export function AccountSecurity() {
  const t = useTranslations("settingsHub");
  const locale = useLocale();
  const info = useQuery({
    queryKey: ["auth", "security"],
    queryFn: async ({ signal }) =>
      (await axiosInstance.get<Security>("auth/security", { signal })).data,
    retry: false,
    gcTime: 0,
  });
  const end = useMutation({
    mutationFn: (id: string) =>
      axiosInstance.delete("auth/sessions/" + encodeURIComponent(id)),
    onSuccess: async () => {
      await info.refetch();
    },
  });
  if (info.isError)
    return (
      <Button onClick={() => void info.refetch()}>
        {t("error")} · {t("retry")}
      </Button>
    );
  if (!info.data) return <p role="status">…</p>;
  const { email, phone, hasGoogle, hasPassword, sessions } = info.data;
  const date = new Intl.DateTimeFormat(locale, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const methods = [
    ["Email", email],
    [t("phone"), phone],
    ["Google", t(hasGoogle ? "enabled" : "off")],
    [t("password"), t(hasPassword ? "enabled" : "off")],
  ];
  return (
    <section className="space-y-4">
      <h2 className="font-semibold">{t("methods")}</h2>
      <dl className="divide-y rounded-xl border bg-card px-4 text-sm">
        {methods.map(
          ([label, value]) =>
            value && (
              <div key={label} className="flex justify-between gap-4 py-3">
                <dt>{label}</dt>
                <dd className="break-all text-muted-foreground">{value}</dd>
              </div>
            ),
        )}
      </dl>
      <h2 className="pt-3 font-semibold">{t("sessions")}</h2>
      <ul className="divide-y rounded-xl border bg-card px-4">
        {sessions.map(({ id, current, expiresAt }) => (
          <li
            key={id}
            className="flex flex-wrap items-center justify-between gap-3 py-4 text-sm"
          >
            <div>
              <p className={current ? "font-medium text-primary" : ""}>
                {current ? t("current") : t("other") + " · " + id.slice(0, 6)}
              </p>
              <p className="text-xs text-muted-foreground">
                {t("expires", { date: date.format(new Date(expiresAt)) })}
              </p>
            </div>
            {!current && (
              <Button
                variant="outline"
                size="sm"
                disabled={end.isPending}
                onClick={() => {
                  if (window.confirm(t("confirm"))) end.mutate(id);
                }}
              >
                {t("end")}
              </Button>
            )}
          </li>
        ))}
      </ul>
      {end.isError && (
        <p role="alert" className="text-sm text-destructive">
          {t("failed")}
        </p>
      )}
    </section>
  );
}
