"use client";
import { useTranslations } from "next-intl";
import { useDroppable } from "@dnd-kit/core";
import {
  SortableContext,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { Plus } from "lucide-react";
import { BoardColumnStage, Deal } from "./types";
import { DealCard } from "./DealCard";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { getStageColors } from "@/lib/pipelineColors";
import { useStageLabel } from "@/hooks/usePipelineStages";
import { useDealSelectionStore } from "@/stores/dealSelection-store";
import { selectAllState } from "@/lib/dealBulk";
import { SelectionCheckbox, selectAllChecked } from "./SelectionCheckbox";

interface Props {
  stage: BoardColumnStage;
  deals: Deal[];
  today: string;
  isFirstStage: boolean;
  archive?: boolean;
  onEdit: (deal: Deal) => void;
  onDelete: (deal: Deal) => void;
  // The column's stage decides whether archiving asks for confirmation
  onArchive: (deal: Deal, stage: BoardColumnStage) => void;
  onUnarchive: (deal: Deal) => void;
  onAddDeal: (stageId: string) => void;
}

function formatTotal(total: number, units: { billion: string; million: string }): string {
  const millions = total / 1_000_000;
  if (millions >= 1000) return `${(millions / 1000).toFixed(1).replace(".0", "")} ${units.billion}`;
  return `${millions % 1 === 0 ? millions : millions.toFixed(1)}${units.million}`;
}

export function KanbanColumn({
  stage,
  deals,
  today,
  isFirstStage,
  archive = false,
  onEdit,
  onDelete,
  onArchive,
  onUnarchive,
  onAddDeal,
}: Props) {
  const t = useTranslations("pipeline");
  const stageLabel = useStageLabel();
  const units = { billion: t("units.billion"), million: t("units.million") };
  const colors = getStageColors(stage.color);
  const isWon = stage.kind === "WON";

  // Column is droppable target — id = PipelineStage id
  const { setNodeRef, isOver } = useDroppable({ id: stage.id, disabled: archive });

  const totalValue = deals.reduce((sum, d) => sum + Number(d.value), 0);

  // SortableContext needs id list in current order
  const dealIds = deals.map((d) => d.id);

  // "Select all" acts on the cards listed in this column (search, filters and
  // "Show archive" already applied by the query)
  const selectionMode = useDealSelectionStore((s) => s.selectionMode);
  const selectedIds = useDealSelectionStore((s) => s.selectedIds);
  const toggleDeals = useDealSelectionStore((s) => s.toggleDeals);
  const columnSelection = selectAllState(selectedIds, dealIds);

  // Columns share the width down to 220px; past that the board scrolls sideways.
  return (
    <div className="flex flex-col flex-1 min-w-[220px] max-md:flex-[0_0_90vw] max-md:min-w-0 group/col h-full overflow-hidden">
      <div className="mb-2 flex min-w-0 items-center gap-2 px-0.5">
        {selectionMode && (
          <SelectionCheckbox
            checked={selectAllChecked(columnSelection)}
            onCheckedChange={() => toggleDeals(dealIds)}
            disabled={!dealIds.length}
            aria-label={t("archive.selectAll")}
            title={t("archive.selectAll")}
          />
        )}
        <span aria-hidden="true" className="h-3.5 w-0.5 shrink-0 rounded-full" style={{ backgroundColor: colors.dot }} />
        <h2 className="min-w-0 truncate text-sm font-semibold" title={archive ? t("archive.column") : stageLabel(stage)}>{archive ? t("archive.column") : stageLabel(stage)}</h2>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">{deals.length}</span>
        {totalValue !== 0 && (
          <span className="ml-auto shrink-0 text-xs tabular-nums text-muted-foreground">
            {formatTotal(totalValue, units)}
          </span>
        )}
      </div>
      {!archive && <Button
        type="button"
        variant="ghost"
        size="sm"
        className="mb-2 h-7 w-full shrink-0 gap-1.5 bg-muted/70 text-xs text-muted-foreground hover:bg-muted hover:text-foreground"
        aria-label={isFirstStage ? t("column.quickDeal") : t("column.addDeal")}
        onClick={() => onAddDeal(stage.id)}
      >
        <Plus size={13} aria-hidden="true" />
        {isFirstStage && t("column.quickDeal")}
      </Button>}

      {/* ── Droppable + Sortable zone ──────────────────────────────────── */}
      <div
        ref={setNodeRef}
        className={cn(
          "min-h-0 flex-1 md:min-h-[300px] rounded-[10px] p-2 flex flex-col gap-1.5 overflow-y-auto transition-all duration-150",
          isOver
            ? "bg-primary/5 border-[1.5px] border-dashed border-primary"
            : "bg-[#F7F9FC] border-[1.5px] border-[#DCE7F5]",
        )}
      >
        <SortableContext items={dealIds} strategy={verticalListSortingStrategy}>
          {deals.map((deal) => (
            <DealCard
              key={deal.id}
              deal={deal}
              today={today}
              isWon={isWon}
              onEdit={() => onEdit(deal)}
              onDelete={() => onDelete(deal)}
              onArchive={() => onArchive(deal, stage)}
              onUnarchive={() => onUnarchive(deal)}
            />
          ))}
        </SortableContext>
      </div>
    </div>
  );
}
