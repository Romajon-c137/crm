"use client";

import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { axiosInstance } from "@/lib/api";
import { usePhoneLines } from "@/hooks/usePhoneLines";

type Channel = {
  source: "phone" | "wazzup" | "telegram";
  channelId: string;
  name: string;
  tenantId: string;
};
type Routing = {
  pipelineId: string | null;
  stageId: string | null;
  options: {
    stages: { id: string; name: string }[];
    id: string;
    name: string;
    stage: string | null;
  }[];
};

export function RouteRow({ source, channelId, name, tenantId }: Channel) {
  const t = useTranslations("settingsHub");
  const ru = useLocale() === "ru";
  const [choice, setChoice] = useState<{ pipeline: string; stage: string }>();
  const params = { source, channelId };
  const route = useQuery({
    queryKey: ["intake-pipeline", tenantId, source, channelId],
    queryFn: async ({ signal }) =>
      (await axiosInstance.get<Routing>("intake-pipeline", { params, signal }))
        .data,
  });
  const original = route.data?.pipelineId ?? "",
    originalStage = route.data?.stageId ?? "";
  const { pipeline, stage } = choice ?? {
    pipeline: original,
    stage: originalStage,
  };
  const stages =
    route.data?.options.find((o) => o.id === pipeline)?.stages ?? [];
  const save = useMutation({
    mutationFn: () =>
      axiosInstance.put("intake-pipeline", {
        ...params,
        pipelineId: pipeline || null,
        stageId: stage || null,
      }),
    onSuccess: async () => {
      await route.refetch();
      setChoice(undefined);
      toast.success(t("saved"));
    },
    onError: () => toast.error(t("failed")),
  });
  const input =
    "h-10 w-full min-w-0 rounded-lg border bg-background px-2 font-normal disabled:opacity-60";
  return (
    <div className="grid gap-3 p-5 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] sm:items-end">
      <h4 className="text-sm font-semibold sm:col-span-3">
        {source === "phone" ? (ru ? "Телефония · " : "Phone · ") : ""}
        {name}
      </h4>
      <label className="grid min-w-0 gap-2 text-sm">
        {ru ? "Воронка" : "Pipeline"}
        <select
          className={input}
          aria-label={ru?"Воронка":"Pipeline"}
          value={pipeline}
          disabled={!route.data || save.isPending || route.isError}
          onChange={(e) => setChoice({ pipeline: e.target.value, stage: "" })}
        >
          <option value="">{source==="telegram" ? (ru ? "Без создания сделок" : "Do not create deals") : t("defaultPipeline")}</option>
          {route.data?.options.map((o) => (
            <option key={o.id} value={o.id} disabled={!o.stage}>
              {o.name}
            </option>
          ))}
        </select>
      </label>
      <label className="grid min-w-0 gap-2 text-sm">
        {ru ? "Стадия" : "Stage"}
        <select
          className={input}
          aria-label={ru?"Стадия":"Stage"}
          value={stage}
          disabled={!pipeline || save.isPending || route.isError}
          onChange={(e) => setChoice({ pipeline, stage: e.target.value })}
        >
          <option value="">
            {pipeline ? (ru ? "Первая открытая" : "First open stage") : "—"}
          </option>
          {stages.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      {route.isError ? (
        <Button onClick={() => void route.refetch()}>{t("retry")}</Button>
      ) : (
        <Button
          disabled={
            save.isPending ||
            (pipeline === original && stage === originalStage) ||
            (!!stage && !stages.some((s) => s.id === stage))
          }
          onClick={() => save.mutate()}
        >
          {t("save")}
        </Button>
      )}
    </div>
  );
}

export function LeadRouting({
  tenantId,
  disabled,
}: {
  tenantId: string;
  disabled: string[];
}) {
  const t = useTranslations("settingsHub");
  const lines = usePhoneLines(!disabled.includes("calls"));
  const tg = useQuery({
    enabled: !disabled.includes("chat"), queryKey: ["telegram", tenantId],
    queryFn: async () => (await axiosInstance.get<{id:string; username:string}[]>("telegram/settings")).data,
  });
  const wa = useQuery({
    enabled: !disabled.includes("chat"),
    queryKey: ["inbox-routing", tenantId],
    queryFn: async ({ signal }) =>
      (
        await axiosInstance.get<{
          connection: { channelId: string; phone: string } | null;
        }>("inbox/routing", { signal })
      ).data.connection,
  });
  const channels = disabled.includes("calls")
    ? []
    : (lines.data?.filter((l) => l.enabled) ?? []);
  if (disabled.includes("chat") && disabled.includes("calls")) return null;
  const whatsapp = disabled.includes("chat") ? null : wa.data;
  return (
    <section className="space-y-3">

      {lines.isLoading || wa.isLoading ? <p role="status">…</p> : null}
      {(lines.isError || wa.isError || tg.isError) && (
        <Button
          variant="outline"
          onClick={() => {
            void lines.refetch();
            void wa.refetch(); void tg.refetch();
          }}
        >
          {t("error")} · {t("retry")}
        </Button>
      )}
      {!lines.isLoading &&
        !wa.isLoading &&
        !lines.isError &&
        !wa.isError &&
        !channels.length &&
        !tg.data?.length && !tg.isLoading && !tg.isError && !whatsapp && <p>{t("noChannels")}</p>}
      <div className="divide-y rounded-xl border bg-card empty:hidden">
        {channels.map((l) => (
          <RouteRow
            key={l.id}
            source="phone"
            channelId={l.id}
            tenantId={tenantId}
            name={l.name}
          />
        ))}
        {!disabled.includes("chat") && tg.data?.map(b => <RouteRow key={"tg"+b.id} source="telegram" channelId={b.id} tenantId={tenantId} name={"Telegram · @"+b.username}/>)}
        {whatsapp && (
          <RouteRow
            key={whatsapp.channelId}
            source="wazzup"
            channelId={whatsapp.channelId}
            tenantId={tenantId}
            name={"WhatsApp · " + whatsapp.phone}
          />
        )}
      </div>
    </section>
  );
}
