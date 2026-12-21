"use client";

import { pipelineDisplayName } from "@/lib/pipelineName";
import { Fragment, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Minus, Plus } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Switch } from "radix-ui";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useApiError } from "@/hooks/useApiError";
import { usePipelines } from "@/hooks/usePipelines";
import { usePipelineStages } from "@/hooks/usePipelineStages";
import { usersService, type RoleDto, type PipelineScope } from "@/services/users.service";

interface Props {
  roles: RoleDto[];
  canEdit: boolean;
}

interface Target {
  type: "pipeline" | "stage";
  id: string;
  name: string;
  pipelineId?: string;
}

function VisibilityCells({ roles, canEdit, target }: Props & { target: Target }) {
  const t = useTranslations("roles.accessMatrix");
  const getApiError = useApiError();
  const cache = useQueryClient();
  const mutation = useMutation({
    mutationFn: ({ roleId, setting }: { roleId: string; setting: { scope: PipelineScope } | { previewOnly: boolean } }) =>
      usersService.updatePipelineVisibility(roleId, target.type, target.id, setting),
    onSuccess: () => cache.invalidateQueries({ queryKey: ["roles"] }),
    onError: (error) => toast.error(getApiError(error)),
  });
  const options = ["INHERIT", "ALL", "OWN", "NONE"] as const;

  return (
    <>
      {roles.map((role) => {
        const key = `${target.type}:${target.id}`;
        const rules = role.pipelineVisibility;
        const rawScope = rules?.[key];
        const scope = role.name === "ADMIN" || rawScope === "VIEW" ? "ALL" : typeof rawScope === "string" ? rawScope : "INHERIT";
        const pipelineKey = `pipeline:${target.pipelineId}`;
        const inherited = rules?.[`preview:${pipelineKey}`] ?? rules?.[pipelineKey] === "VIEW";
        const previewOnly = (rules?.[`preview:${key}`] ?? (rawScope === "VIEW" || inherited)) === true;
        return (
          <td key={role.id} className="border-l px-3 py-1.5">
            {canEdit && role.name !== "ADMIN" ? (
              <div className="grid justify-items-start gap-1"><Select value={scope} disabled={mutation.isPending} onValueChange={(next: PipelineScope) => mutation.mutate({ roleId: role.id, setting: { scope: next } })}>
                <SelectTrigger size="sm" aria-label={`${role.name} · ${target.name}`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {options.map((option) => <SelectItem key={option} value={option}>{t(option)}</SelectItem>)}
                </SelectContent>
              </Select>
              <label className="flex items-center gap-2 whitespace-nowrap px-1 text-xs text-muted-foreground">
                <Switch.Root
                  checked={previewOnly}
                  disabled={mutation.isPending}
                  aria-label={`${role.name} · ${target.name} · ${t("VIEW")}`}
                  onCheckedChange={(checked) => mutation.mutate({ roleId: role.id, setting: { previewOnly: checked } })}
                  className="inline-flex h-5 w-9 shrink-0 items-center rounded-full border border-input bg-muted p-0.5 outline-none focus-visible:ring-3 focus-visible:ring-ring/50 data-[state=checked]:border-primary data-[state=checked]:bg-primary disabled:opacity-60"
                >
                  <Switch.Thumb className="block size-3.5 rounded-full bg-foreground shadow-sm transition-transform data-[state=checked]:translate-x-4 data-[state=checked]:bg-primary-foreground" />
                </Switch.Root>
                {t("VIEW")}
              </label>
              </div>
            ) : <span className="px-2 text-xs text-muted-foreground">{t(scope)}</span>}
          </td>
        );
      })}
      {canEdit && <td className="border-l" />}
    </>
  );
}

function StageVisibilityRows({ pipelineId, ...props }: Props & { pipelineId: string }) {
  const t = useTranslations("roles");
  const { stages, isLoading, isError } = usePipelineStages(pipelineId);
  if (isLoading || isError) {
    return <tr className="border-t"><td className="py-2 pl-9 text-muted-foreground" colSpan={props.roles.length + (props.canEdit ? 2 : 1)}>{isLoading ? t("loading") : t("accessMatrix.pipelineLoadError")}</td></tr>;
  }

  return stages.map((stage) => (
    <tr key={stage.id} className="border-t">
      <th scope="row" className="py-2 pl-9 pr-4 text-left font-normal text-muted-foreground">{stage.name}</th>
      <VisibilityCells {...props} target={{ type: "stage", id: stage.id, name: stage.name, pipelineId }} />
    </tr>
  ));
}

export function PipelineVisibilityRows(props: Props) {
  const t = useTranslations("roles.accessMatrix");
  const tPipelines = useTranslations("salesPipelines");
  const { data: pipelines = [], isError } = usePipelines();
  const [expanded, setExpanded] = useState<string[]>([]);
  const colSpan = props.roles.length + (props.canEdit ? 2 : 1);
  return (
    <>
      <tr className="border-t bg-muted/30">
        <th colSpan={colSpan} className="px-4 py-2 text-left">{t("pipelines")}</th>
      </tr>
      {isError && <tr><td className="px-4 py-2 text-muted-foreground" colSpan={colSpan}>{t("pipelineLoadError")}</td></tr>}
      {pipelines.map((pipeline) => {
        const open = expanded.includes(pipeline.id);
        const name = pipelineDisplayName(pipeline, tPipelines("default"));
        const Icon = open ? Minus : Plus;
        return (
          <Fragment key={pipeline.id}>
            <tr className="border-t">
              <th scope="row" className="px-2 py-1 text-left font-medium">
                <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => setExpanded((current) =>
                  open ? current.filter((id) => id !== pipeline.id) : [...current, pipeline.id],
                )}>
                  <Icon aria-hidden="true" />
                  {name}
                </Button>
              </th>
              <VisibilityCells {...props} target={{ type: "pipeline", id: pipeline.id, name }} />
            </tr>
            {open && <StageVisibilityRows {...props} pipelineId={pipeline.id} />}
          </Fragment>
        );
      })}
    </>
  );
}
