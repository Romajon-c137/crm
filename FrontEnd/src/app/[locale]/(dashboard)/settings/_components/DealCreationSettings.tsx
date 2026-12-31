"use client";
import { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  dealFieldsService,
  fieldSettingsKey,
} from "@/services/deal-fields.service";
import {
  creationService,
  creationKey,
  standardFields,
} from "@/services/deal-creation";

export function DealCreationSettings({ tenantId }: { tenantId: string }) {
  const t = useTranslations("dealCreation");
  const client = useQueryClient();
  const key = [...creationKey, tenantId, "selection"];
  const fields = useQuery({
    queryKey: [...fieldSettingsKey, tenantId],
    queryFn: dealFieldsService.settings,
  });
  const selection = useQuery({
    queryKey: key,
    queryFn: creationService.selection,
  });
  const [draft, setDraft] = useState<string[]>();
  const save = useMutation({
    mutationFn: creationService.save,
    onSuccess: (keys) => {
      client.setQueryData(key, keys);
      setDraft(undefined);
      void client.invalidateQueries({ queryKey: [...creationKey, tenantId] });
      toast.success(t("saved"));
    },
    onError: () => toast.error(t("error")),
  });
  if (fields.isError || selection.isError)
    return (
      <Button
        variant="outline"
        onClick={() => {
          void fields.refetch();
          void selection.refetch();
        }}
      >
        {t("retry")}
      </Button>
    );
  if (!fields.data || !selection.data) return <p role="status">…</p>;
  const selected = draft ?? selection.data;
  const options = [
    ...standardFields.map((id) => ({ id, name: t(id) })),
    ...fields.data.filter((f) => !f.archived).sort((a, b) => a.order - b.order),
  ];
  return (
    <section className="max-w-2xl space-y-2 md:space-y-4">
      <h2 className="text-lg font-semibold">{t("settings")}</h2>
      <p className="text-sm text-muted-foreground">{t("hint")}</p>
      <div className="divide-y rounded-xl border bg-card">
        {options.map(({ id, name }) => (
          <label
            key={id}
            className="flex cursor-pointer items-center gap-3 p-3 text-sm"
          >
            <Checkbox
              checked={selected.includes(id)}
              disabled={save.isPending}
              onCheckedChange={(checked) =>
                setDraft(
                  checked
                    ? [...selected, id]
                    : selected.filter((k) => k !== id),
                )
              }
            />
            <span className="break-words">{name}</span>
          </label>
        ))}
      </div>
      <div className="flex justify-end">
        <Button
          disabled={!draft || save.isPending}
          onClick={() =>
            save.mutate(
              options.map((o) => o.id).filter((id) => selected.includes(id)),
            )
          }
        >
          {t("save")}
        </Button>
      </div>
    </section>
  );
}
