"use client";

import { useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { useTranslations } from "next-intl";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CreatePipelineDialog } from "@/components/CreatePipelineDialog";
import { usePipelines } from "@/hooks/usePipelines";
import { useChangePipelineTunnel, usePipelineTunnels } from "@/hooks/usePipelineTunnels";
import { cn } from "@/lib/utils";
import { PipelineSettingsRow } from "./PipelineSettingsRow";

type Point = { x: number; y: number };
type Stage = { id: string; pipelineId: string };
type Anchor = Point & { label: string };
type Drag = { source: Stage; start: Point; moved: boolean };

function tunnelPath(from: Point, to: Point) {
  const middle = (from.y + to.y) / 2;
  return `M ${from.x} ${from.y} C ${from.x} ${middle}, ${to.x} ${middle}, ${to.x} ${to.y}`;
}

export function PipelinesSettings() {
  const t = useTranslations("salesPipelines");
  const { data, isLoading, isError } = usePipelines();
  const tunnels = usePipelineTunnels();
  const changes = useChangePipelineTunnel();
  const diagram = useRef<HTMLDivElement>(null);
  const rows = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const [anchors, setAnchors] = useState<Record<string, Anchor>>({});
  const [selected, setSelected] = useState<Stage | null>(null);
  const [pointer, setPointer] = useState<Point | null>(null);

  useLayoutEffect(() => {
    const canvas = diagram.current;
    const content = rows.current;
    if (!canvas || !content) return;

    const measure = () => {
      const origin = canvas.getBoundingClientRect();
      const next: Record<string, Anchor> = {};
      content.querySelectorAll<HTMLElement>("[data-stage-connector]").forEach((handle) => {
        const box = handle.getBoundingClientRect();
        next[handle.dataset.stageConnector!] = {
          x: box.left + box.width / 2 - origin.left,
          y: box.top + box.height / 2 - origin.top,
          label: handle.dataset.stageLabel ?? "",
        };
      });
      setAnchors(next);
    };

    const resize = new ResizeObserver(measure);
    const mutations = new MutationObserver(measure);
    resize.observe(canvas);
    mutations.observe(content, { childList: true, subtree: true, characterData: true });
    const frame = requestAnimationFrame(measure);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      mutations.disconnect();
    };
  }, [data]);

  function connect(source: Stage, target: Stage) {
    if (source.pipelineId === target.pipelineId || changes.isPending || !tunnels.isSuccess) return;
    changes.replace.mutate({ sourceStageId: source.id, targetStageId: target.id });
    setSelected(null);
  }

  function pointerDown(event: PointerEvent<HTMLButtonElement>, stage: Stage) {
    if (!event.isPrimary || event.button !== 0 || changes.isPending) return;
    suppressClick.current = false;
    drag.current = { source: stage, start: { x: event.clientX, y: event.clientY }, moved: false };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function pointerMove(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    const origin = diagram.current?.getBoundingClientRect();
    if (!active || !origin) return;
    if (!active.moved && Math.hypot(event.clientX - active.start.x, event.clientY - active.start.y) < 6) return;
    active.moved = true;
    setSelected(active.source);
    setPointer({ x: event.clientX - origin.left, y: event.clientY - origin.top });
  }

  function pointerEnd(event: PointerEvent<HTMLButtonElement>) {
    const active = drag.current;
    drag.current = null;
    setPointer(null);
    if (!active?.moved) return;
    suppressClick.current = true;
    const element = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-stage-connector], [data-stage-drop]");
    const id = element?.dataset.stageConnector ?? element?.dataset.stageDrop;
    const pipelineId = element?.dataset.pipelineId;
    if (id && pipelineId) connect(active.source, { id, pipelineId });
    setSelected(null);
  }

  function renderConnector(id: string, pipelineId: string, label: string) {
    const stage = { id, pipelineId };
    const active = selected?.id === id;
    const connected = tunnels.data?.some((tunnel) => tunnel.sourceStageId === id);
    const samePipeline = selected?.pipelineId === pipelineId && !active;
    return (
      <button
        type="button"
        data-stage-connector={id}
        data-pipeline-id={pipelineId}
        data-stage-label={label}
        aria-label={t("connector", { stage: label })}
        aria-pressed={active}
        disabled={changes.isPending || !tunnels.isSuccess}
        className={cn(
          "relative z-10 mt-1 grid size-6 touch-none place-items-center rounded-full text-primary focus-visible:outline-2 focus-visible:outline-ring max-md:size-9",
          samePipeline ? "opacity-35" : "cursor-crosshair",
        )}
        onPointerDown={(event) => pointerDown(event, stage)}
        onPointerMove={pointerMove}
        onPointerUp={pointerEnd}
        onPointerCancel={() => { drag.current = null; setPointer(null); setSelected(null); }}
        onClick={(event) => {
          if (suppressClick.current && event.detail !== 0) return;
          if (active) setSelected(null);
          else if (selected) connect(selected, stage);
          else setSelected(stage);
        }}
      >
        <span className={cn("size-2.5 rounded-full border border-current bg-background", (active || connected) && "bg-current")} />
      </button>
    );
  }

  return (
    <section className="min-w-0 space-y-4" onKeyDown={(event) => { if (event.key === "Escape") setSelected(null); }}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold">{t("tunnelsTitle")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t("tunnelHelp")}</p>
        </div>
        <CreatePipelineDialog />
      </div>
      {isLoading && <p role="status">{t("loading")}</p>}
      {isError && <p role="alert">{t("loadError")}</p>}
      {tunnels.isError && <p role="alert">{t("tunnelLoadError")}</p>}
      {data && (
        <div className="overflow-x-auto rounded-lg border bg-card">
          <div ref={diagram} className="relative min-w-max">
            <div ref={rows}>
              {data.map((pipeline) => <PipelineSettingsRow key={pipeline.id} pipeline={pipeline} renderConnector={renderConnector} />)}
            </div>
            <svg aria-hidden="true" className="pointer-events-none absolute inset-0 size-full overflow-visible fill-none stroke-primary">
              <defs>
                <marker id="pipeline-tunnel-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="5" markerHeight="5" orient="auto">
                  <path d="M 0 0 L 8 4 L 0 8 Z" className="fill-primary stroke-none" />
                </marker>
              </defs>
              {tunnels.data?.map(({ sourceStageId, targetStageId }) =>
                anchors[sourceStageId] && anchors[targetStageId] ? (
                  <path key={sourceStageId} d={tunnelPath(anchors[sourceStageId], anchors[targetStageId])} strokeWidth={2} markerEnd="url(#pipeline-tunnel-arrow)" />
                ) : null,
              )}
              {selected && anchors[selected.id] && pointer && (
                <path d={tunnelPath(anchors[selected.id], pointer)} strokeWidth={2} strokeDasharray="5 4" />
              )}
            </svg>
          </div>
        </div>
      )}
      {!!tunnels.data?.length && (
        <ul className="divide-y rounded-lg border bg-card">
          {tunnels.data.map(({ sourceStageId, targetStageId }) => (
            <li key={sourceStageId} className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
              <span>{anchors[sourceStageId]?.label ?? "…"} → {anchors[targetStageId]?.label ?? "…"}</span>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label={t("removeTunnel")}
                title={t("removeTunnel")}
                disabled={changes.isPending}
                onClick={() => changes.remove.mutate(sourceStageId)}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
