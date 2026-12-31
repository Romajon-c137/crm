"use client";

import { pipelineDisplayName } from "@/lib/pipelineName";
import { useId, useState, type ReactNode } from "react";
import { useTranslations } from "next-intl";
import { Pencil, Plus, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useRenamePipeline } from "@/hooks/usePipelines";
import { usePipelineStages, useStageLabel } from "@/hooks/usePipelineStages";
import { getStageColors } from "@/lib/pipelineColors";
import { canAddStage } from "@/lib/pipelineStageSettings";
import type { SalesPipeline } from "@/services/pipelines.service";
import type { PipelineStage } from "@/lib/validations/pipelineStages.schema";
import { PipelineStageFormDialog } from "./PipelineStageFormDialog";
import { PipelineStagesSettings } from "./PipelineStagesSettings";

export function PipelineSettingsRow({
  pipeline,
  renderConnector,
}: {
  pipeline: SalesPipeline;
  renderConnector: (stageId: string, pipelineId: string, label: string) => ReactNode;
}) {
  const t = useTranslations("salesPipelines");
  const ts = useTranslations("settings.pipelineStages");
  const { stages, isLoading, isError } = usePipelineStages(pipeline.id);
  const stageLabel = useStageLabel();
  const [editor, setEditor] = useState<{ stage: PipelineStage | null }>();
  const title = pipelineDisplayName(pipeline, t("default"));
  const common = useTranslations("common");
  const nameId = useId();
  const [renameOpen, setRenameOpen] = useState(false);
  const [name, setName] = useState("");
  const rename = useRenamePipeline();

  return (
    <section className="grid min-w-full grid-cols-[11rem_1fr] items-start gap-4 border-b px-4 py-5 last:border-b-0 max-md:grid-cols-[8rem_1fr]">
      <div className="space-y-2">
        <div className="flex min-w-0 items-start gap-1">
          <h3 className="min-w-0 break-words text-sm font-semibold">{title}</h3>
          <Dialog open={renameOpen} onOpenChange={(open) => {
            if (open) setName(title);
            setRenameOpen(open);
          }}>
            <DialogTrigger asChild>
              <Button type="button" variant="ghost" size="icon-xs" className="shrink-0 text-muted-foreground" aria-label={t("rename")} title={t("rename")}>
                <Pencil aria-hidden="true" />
              </Button>
            </DialogTrigger>
            <DialogContent aria-describedby={undefined}>
              <DialogHeader><DialogTitle>{t("rename")}</DialogTitle></DialogHeader>
              <form className="grid gap-4" onSubmit={(event) => {
                event.preventDefault();
                if (!name.trim() || name.trim() === title || rename.isPending) return;
                rename.mutate({ id: pipeline.id, name: name.trim() }, { onSuccess: () => setRenameOpen(false) });
              }}>
                <div className="grid gap-2">
                  <Label htmlFor={nameId}>{t("name")}</Label>
                  <Input id={nameId} required maxLength={80} value={name} onChange={(event) => setName(event.target.value)} />
                </div>
                <Button className="justify-self-end" type="submit" disabled={rename.isPending || !name.trim() || name.trim() === title}>
                  {rename.isPending ? common("saving") : common("saveChanges")}
                </Button>
              </form>
            </DialogContent>
          </Dialog>
        </div>
        <Dialog>
          <DialogTrigger asChild>
            <Button type="button" variant="ghost" size="xs" className="text-muted-foreground">
              <SlidersHorizontal aria-hidden="true" />
              {t("manageStages")}
            </Button>
          </DialogTrigger>
          <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-2xl" aria-describedby={undefined}>
            <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
            <PipelineStagesSettings pipelineId={pipeline.id} />
          </DialogContent>
        </Dialog>
      </div>
      <div className="flex min-h-12 items-start gap-2">
        {isLoading && <span role="status" className="text-xs text-muted-foreground">{ts("loading")}</span>}
        {isError && <span role="alert" className="text-xs text-destructive">{ts("loadError")}</span>}
        {stages.map((stage) => {
          const label = stageLabel(stage);
          return (
            <div key={stage.id} className="relative flex flex-col items-center">
              <Button
                type="button"
                data-stage-drop={stage.id}
                data-pipeline-id={pipeline.id}
                variant="outline"
                size="sm"
                className="relative z-10 bg-card dark:bg-card"
                onClick={() => setEditor({ stage })}
              >
                <span className="size-2 shrink-0 rounded-full" style={{ backgroundColor: getStageColors(stage.color).dot }} />
                <span className="max-w-44 truncate">{label}</span>
              </Button>
              {renderConnector(stage.id, pipeline.id, `${title} · ${label}`)}
            </div>
          );
        })}
        {!isLoading && !isError && (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={ts("addStage")}
            title={ts("addStage")}
            disabled={!canAddStage(stages.filter(({ kind }) => kind === "OPEN").length)}
            onClick={() => setEditor({ stage: null })}
          >
            <Plus aria-hidden="true" />
          </Button>
        )}
      </div>
      {editor && (
        <PipelineStageFormDialog
          pipelineId={pipeline.id}
          open
          onOpenChange={(open) => { if (!open) setEditor(undefined); }}
          stage={editor.stage}
        />
      )}
    </section>
  );
}
