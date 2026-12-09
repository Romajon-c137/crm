"use client";
import { useState, useRef } from "react";
import { useTranslations } from "next-intl";
import { Archive, Check, X, Loader2 } from "lucide-react";
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  useSensor,
  useSensors,
  useDroppable,
  DragStartEvent,
  DragEndEvent,
  DragOverEvent,
  TouchSensor,
  pointerWithin,
} from "@dnd-kit/core";
import { KanbanColumn } from "./KanbanColumn";
import { DealCard } from "./DealCard";
import {
  findColumnByDealId,
  getAllDeals,
  useDealPipelineStore,
} from "@/stores/dealCards-store";
import {
  useGetPipeline,
  useUpdateDealStage,
  useDeleteDeal,
  useArchiveDeals,
  useUnarchiveDeals,
} from "@/hooks/useDeals";
import { isDealArchived } from "@/lib/dealArchive";
import { useAbility } from "@/hooks/useAbility";
import { useDealDeadlineDay } from "@/hooks/useDealDeadlineDay";
import { usePipelineStages, useStageLabel } from "@/hooks/usePipelineStages";
import { usePipelines } from "@/hooks/usePipelines";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { needsArchiveConfirm } from "@/lib/dealArchive";
import type { BoardColumnStage, Deal } from "./types";
import { EditDealSheet } from "./EditDealSheet";
import { ArchiveDealDialog } from "./ArchiveDealDialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

const ARCHIVE_DROP_ID = "pipeline-archive";
const archiveStage: BoardColumnStage = { id: ARCHIVE_DROP_ID, name: "", kind: "OPEN", order: 0, probability: 0, color: "gray" };

function ArchiveDropZone({ label }: { label: string }) {
  const { setNodeRef, isOver } = useDroppable({ id: ARCHIVE_DROP_ID });
  return (
    <div ref={setNodeRef} data-archive-drop
      className={cn("flex min-h-12 flex-1 items-center justify-center gap-2 rounded-lg border border-dashed bg-muted/40 px-2 text-sm text-muted-foreground",
        isOver && "border-primary text-primary")}>
      <Archive size={16} aria-hidden="true" />{label}
    </div>
  );
}

function OutcomeDropZone({ stage, label }: { stage: BoardColumnStage; label: string }) {
  const { setNodeRef, isOver } = useDroppable({ id: stage.id });
  const won = stage.kind === "WON";
  const Icon = won ? Check : stage.kind === "LOST" ? X : null;

  return (
    <div
      ref={setNodeRef}
      data-outcome-stage={stage.id}
      className={cn(
        "flex min-h-12 min-w-0 flex-1 items-center justify-center gap-2 rounded-lg border border-dashed px-2 py-2 text-sm font-medium",
        won
          ? "border-emerald-500/60 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
          : stage.kind === "LOST" ? "border-destructive/60 bg-destructive/10 text-destructive dark:text-red-300" : "border-border bg-muted/40 text-muted-foreground",
        isOver && "border-solid ring-2 ring-current",
      )}
    >
      {Icon && <Icon size={16} className="shrink-0" aria-hidden="true" />}
      <span className="break-words">{label}</span>
    </div>
  );
}

// ── Main board ──────────────────────────────────────────────────────────────
export function KanbanBoard({
  pipelineId,
  ownerId,
  dateFrom,
  dateTo,
  search,
  includeArchived,
  inProgressOnly = false,
  onAddDeal,
}: {
  pipelineId?: string;
  ownerId?: string;
  dateFrom?: string;
  dateTo?: string;
  search?: string;
  includeArchived?: boolean;
  inProgressOnly?: boolean;
  // stageId of the column; without it the create form picks the first open stage
  onAddDeal: (stageId?: string) => void;
}) {
  const t = useTranslations("pipeline");
  const tCommon = useTranslations("common");
  const { columns, moveDeal, reorderDeal } = useDealPipelineStore();
  const { data, isLoading, isError, error } = useGetPipeline({ pipelineId, ownerId, dateFrom, dateTo, search, includeArchived });
  const updateDealStage = useUpdateDealStage();
  const stageLabel = useStageLabel();
  const { data: pipelines, isPending: pipelinesPending } = usePipelines();
  const studentPipeline = pipelines?.find(({ name }) => name.trim().toLowerCase() === "студенты");
  const studentStages = usePipelineStages(studentPipeline?.id);
  const [studentDrop, setStudentDrop] = useState<{ id: string; from: string } | null>(null);

  const [activeDeal, setActiveDeal] = useState<Deal | null>(null);
  const today = useDealDeadlineDay();
  const [activeDealWon, setActiveDealWon] = useState(false);
  // Track original stage id at start of drag — active.data.current doesn't update on its own
  const dragOriginStage = useRef<string | null>(null);
  const lastOverStage = useRef<string | null>(null);

  const [editingDeal, setEditingDeal] = useState<Deal | null>(null);
  const [deletingDeal, setDeletingDeal] = useState<Deal | null>(null);
  const deleteDealMutation = useDeleteDeal();
  const [archivingDeal, setArchivingDeal] = useState<Deal | null>(null);
  const archiveDeals = useArchiveDeals();
  const { can } = useAbility();
  const unarchiveDeals = useUnarchiveDeals();

  // Open stage: confirm first (the deal stays in reports); won/lost: at once.
  const handleArchive = (deal: Deal, stage: BoardColumnStage) => {
    if (needsArchiveConfirm(stage.kind)) setArchivingDeal(deal);
    else archiveDeals.mutate([deal.id]);
  };

  const handleArchiveConfirm = () => {
    if (archivingDeal) archiveDeals.mutate([archivingDeal.id]);
    setArchivingDeal(null);
  };

  const handleDelete = () => {
    if (deletingDeal) {
      deleteDealMutation.mutate({
        id: deletingDeal.id,
        stageId: findColumnByDealId(columns, deletingDeal.id)?.stage.id,
      });
      setDeletingDeal(null);
    }
  };

  const sensors = useSensors(
    useSensor(MouseSensor, {
      activationConstraint: { distance: 8 },
    }),
    useSensor(TouchSensor, {
      activationConstraint: {
        delay: 300,
        tolerance: 5,
      },
    }),
  );

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="flex flex-col items-center gap-3 text-muted-foreground">
          <Loader2 size={24} className="animate-spin" />
          <p style={{ fontSize: 13 }}>{t("loading")}</p>
        </div>
      </div>
    );
  }

  if (isError || !data) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="flex flex-col items-center gap-2 text-center max-w-xs">
          <p
            className="text-destructive"
            style={{ fontSize: 14, fontWeight: 600 }}
          >
            {t("loadError")}
          </p>
          <p className="text-muted-foreground" style={{ fontSize: 12 }}>
            {(error as Error)?.message ?? tCommon("unknownError")}
          </p>
        </div>
      </div>
    );
  }

  const isWorkingStage = ({ stage }: (typeof columns)[number]) => stage.kind === "OPEN" && !stage.hiddenWhenWorking;
  const workingColumns = columns.filter(isWorkingStage);
  const lowerColumns = columns.filter((column) => !isWorkingStage(column));
  const visibleColumns = (inProgressOnly ? workingColumns : [...workingColumns, ...lowerColumns])
    .map((column) => ({ ...column, deals: column.deals.filter((deal) => !isDealArchived(deal)) }));
  const archivedDeals = inProgressOnly ? [] : getAllDeals(columns).filter(isDealArchived);
  const outcomeColumns = inProgressOnly ? lowerColumns : [];
  const firstStageId = visibleColumns.find(({ stage }) => stage.kind === "OPEN")?.stage.id;
  const canDropArchive = !!activeDeal && can("update", "Deal", { ownerId: activeDeal.ownerId, masterId: activeDeal.master?.id });

  // ── find stage id of the column containing dealId ───────────────────────
  function findStage(dealId: string): string | undefined {
    const currentColumns = useDealPipelineStore.getState().columns;
    return findColumnByDealId(currentColumns, dealId)?.stage.id;
  }

  // ── droppable column ids are stage ids, sortable ids are deal ids ───────
  function isStageId(id: string): boolean {
    return useDealPipelineStore
      .getState()
      .columns.some((column) => column.stage.id === id);
  }

  // ── onDragStart: save dragged deal + original stage ─────────────────────────
  function handleDragStart(event: DragStartEvent) {
    const dealId = event.active.id as string;
    const deal = getAllDeals(columns).find((d) => d.id === dealId);
    setActiveDeal(deal ?? null);
    setActiveDealWon(findColumnByDealId(columns, dealId)?.stage.kind === "WON");
    dragOriginStage.current = findStage(dealId) ?? null;
    lastOverStage.current = dragOriginStage.current;
  }

  // ── onDragOver: live preview when dragging to another column ───────────────────
  function handleDragOver(event: DragOverEvent) {
    const { active, over } = event;
    if (!over) return;

    const dealId = active.id as string;
    const overId = over.id as string;

    const fromStage = lastOverStage.current;
    if (!fromStage) return;

    const toStage = isStageId(overId) ? overId : findStage(overId);

    if (!toStage || fromStage === toStage) return;
    if (outcomeColumns.some(({ stage }) => stage.id === toStage)) return;

    // Preview cross-column move in store (API not called yet)
    moveDeal(dealId, fromStage, toStage);
    lastOverStage.current = toStage;
  }

  function restoreDragPreview(dealId: string, originStage: string | null) {
    const current = findStage(dealId);
    if (current && originStage && current !== originStage) {
      moveDeal(dealId, current, originStage);
    }
  }

  function handleDragCancel() {
    if (activeDeal) restoreDragPreview(activeDeal.id, dragOriginStage.current);
    dragOriginStage.current = null;
    lastOverStage.current = null;
    setActiveDeal(null);
  }

  // ── onDragEnd: commit changes ───────────────────────────────────────────
  function handleDragEnd(event: DragEndEvent) {
    setActiveDeal(null);
    const { active, over } = event;
    // Get original stage from ref (unaffected by handleDragOver)
    const originStage = dragOriginStage.current;
    dragOriginStage.current = null;

    lastOverStage.current = null;
    if (!originStage) return;
    if (!over) {
      restoreDragPreview(String(active.id), originStage);
      return;
    }

    const dealId = active.id as string;
    const overId = over.id as string;

    // Current stage in store (after handleDragOver has previewed)
    const currentStage = findStage(dealId);
    if (!currentStage) return;

    if (overId === ARCHIVE_DROP_ID) {
      restoreDragPreview(dealId, originStage);
      if (canDropArchive) archiveDeals.mutate([dealId]);
      return;
    }

    if (originStage !== overId && outcomeColumns.some(({ stage }) =>
      stage.id === overId && stage.kind === "OPEN" && stage.hiddenWhenWorking && stage.name.trim().toLowerCase() === "студент"
    )) {
      restoreDragPreview(dealId, originStage);
      setStudentDrop({ id: dealId, from: originStage });
      return;
    }

    if (isStageId(overId)) {
      // Drop into column header/empty area
      const toStage = overId;
      if (currentStage !== toStage) moveDeal(dealId, currentStage, toStage);
      if (originStage !== toStage) {
        updateDealStage.mutate({
          id: dealId,
          from: originStage,
          to: toStage,
          data: { stageId: toStage },
        });
      }
      return;
    }

    // Drop into position of another card
    const overStage = findStage(overId);
    if (!overStage) {
      restoreDragPreview(dealId, originStage);
      return;
    }

    if (originStage === overStage) {
      // ── Same-column reorder ──────────────────────────────────────────
      const items = findColumnByDealId(columns, dealId)?.deals ?? [];
      const oldIndex = items.findIndex((d) => d.id === dealId);
      const newIndex = items.findIndex((d) => d.id === overId);
      if (oldIndex !== -1 && newIndex !== -1 && oldIndex !== newIndex) {
        reorderDeal(currentStage, oldIndex, newIndex);
        // Backend doesn't store order -> API not called
      }
    } else {
      // ── Cross-column: handleDragOver already moved, only call API ───────────
      updateDealStage.mutate({
        id: dealId,
        from: originStage,
        to: overStage,
        data: { stageId: overStage },
      });
    }
  }

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      onDragStart={handleDragStart}
      onDragOver={handleDragOver}
      onDragEnd={handleDragEnd}
      onDragCancel={handleDragCancel}
    >
      <div
        className="flex h-full min-h-0 flex-col"
        onTouchEndCapture={(event) => {
          // Releasing a dragged card must not also follow its link.
          if (activeDeal && event.cancelable) event.preventDefault();
        }}
      >
        <div className="min-h-0 flex-1 overflow-x-auto overflow-y-hidden">
          <div className="flex h-full min-w-full items-start gap-4">
            {visibleColumns.map((column) => (
              <KanbanColumn
                key={column.stage.id}
                stage={column.stage}
                today={today}
                deals={column.deals}
                isFirstStage={column.stage.id === firstStageId}
                onEdit={setEditingDeal}
                onDelete={setDeletingDeal}
                onArchive={handleArchive}
                onUnarchive={(deal) => unarchiveDeals.mutate([deal.id])}
                onAddDeal={onAddDeal}
              />
            ))}
            {!inProgressOnly && (
              <KanbanColumn stage={archiveStage} today={today} deals={archivedDeals} isFirstStage={false} archive
                onEdit={setEditingDeal} onDelete={setDeletingDeal} onArchive={handleArchive}
                onUnarchive={(deal) => unarchiveDeals.mutate([deal.id])} onAddDeal={onAddDeal} />
            )}
          </div>
        </div>
        {activeDeal && (outcomeColumns.length > 0 || (inProgressOnly && canDropArchive)) && (
          <div className="relative z-[1000] flex shrink-0 gap-2 border-t border-border bg-background p-2">
            {outcomeColumns.map(({ stage }) => <OutcomeDropZone key={stage.id} stage={stage} label={stageLabel(stage)} />)}
            {inProgressOnly && canDropArchive && <ArchiveDropZone label={t("archive.column")} />}
          </div>
        )}
      </div>

      {/* DragOverlay: render clone of the dragged card */}
      <DragOverlay>
        {activeDeal ? (
          <DealCard
            deal={activeDeal}
            isWon={activeDealWon}
            today={today}
            onDelete={() => {}}
            onEdit={() => {}}
            onArchive={() => {}}
            onUnarchive={() => {}}
          />
        ) : null}
      </DragOverlay>

      {editingDeal && (
        <EditDealSheet
          deal={editingDeal}
          open={!!editingDeal}
          onOpenChange={(open) => {
            if (!open) setEditingDeal(null);
          }}
        />
      )}

      <ArchiveDealDialog
        dealTitle={archivingDeal?.title ?? ""}
        open={!!archivingDeal}
        onOpenChange={(open) => {
          if (!open) setArchivingDeal(null);
        }}
        onConfirm={handleArchiveConfirm}
      />

      <AlertDialog open={!!studentDrop} onOpenChange={(open) => { if (!open && !updateDealStage.isPending) setStudentDrop(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("studentRoute.title")}</AlertDialogTitle>
            <AlertDialogDescription>{t("studentRoute.description")}</AlertDialogDescription>
          </AlertDialogHeader>
          <div className="grid max-h-64 gap-2 overflow-y-auto">
            {pipelinesPending || (studentPipeline && studentStages.isLoading) ? (
              <p role="status" className="text-sm text-muted-foreground">{tCommon("loading")}</p>
            ) : studentPipeline && studentStages.stages.some(({ kind }) => kind === "OPEN") ? (
              studentStages.stages.filter(({ kind }) => kind === "OPEN").map((stage) => (
                <Button key={stage.id} type="button" variant="outline" className="justify-start"
                  disabled={updateDealStage.isPending} onClick={() => {
                    if (!studentDrop) return;
                    updateDealStage.mutate({ ...studentDrop, to: stage.id, data: { stageId: stage.id } },
                      { onSuccess: () => setStudentDrop(null) });
                  }}>
                  {stageLabel(stage)}
                </Button>
              ))
            ) : (
              <p className="text-sm text-muted-foreground">{t("studentRoute.unavailable")}</p>
            )}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={updateDealStage.isPending}>{tCommon("cancel")}</AlertDialogCancel>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!deletingDeal} onOpenChange={(open) => {
        if (!open) setDeletingDeal(null);
      }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle style={{ fontSize: 15 }}>{t("deleteDialog.title")}</AlertDialogTitle>
            <AlertDialogDescription style={{ fontSize: 13 }}>
              {t.rich("deleteDialog.description", {
                title: deletingDeal?.title ?? "",
                b: (chunks) => <strong>{chunks}</strong>,
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel style={{ fontSize: 13 }}>{tCommon("cancel")}</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleDelete}
              style={{ fontSize: 13 }}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              {t("deleteDialog.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </DndContext>
  );
}
