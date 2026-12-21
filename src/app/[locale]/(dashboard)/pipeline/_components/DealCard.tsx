"use client";
import { useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Archive, ArchiveRestore, MoreHorizontal, ArrowUpRight, Phone, Trash2 } from "lucide-react";
import { Link } from "@/i18n/navigation";
import { useDealOpen } from "./useDealOpen";
import { Deal } from "./types";
import { cn } from "@/lib/utils";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { ArchivedBadge } from "@/components/ui/ArchivedBadge";
import { isDealOverdue } from "@/lib/dealDeadline";
import { isDealArchived } from "@/lib/dealArchive";
import { useMe } from "@/hooks/useAuth";
import { DealDeadlineControl } from "./DealDeadlineControl";
import { useAbility } from "@/hooks/useAbility";
import { useDealSelectionStore } from "@/stores/dealSelection-store";
import { SelectionCheckbox } from "./SelectionCheckbox";
import { DealParticipants } from "./DealParticipants";
import { WazzupChatButton } from "@/components/WazzupChatButton";
import { useClientCall } from "@/hooks/useClientCall";
import { useRecentDeal } from "@/hooks/useRecentDealVisit";

interface Props {
  deal: Deal;
  today: string;
  // The column's stage is the WON stage
  isWon?: boolean;
  onDelete: () => void;
  onArchive: () => void;
  onUnarchive: () => void;
}

export function DealCard({ deal, today, isWon = false,  onDelete, onArchive, onUnarchive }: Props) {
  const t = useTranslations("pipeline");
  const format = useFormatter();
  const createdAt = new Date(deal.createdAt);
  // An archived card is not draggable (no listeners); it stays a drop target
  // so other cards can still be dropped next to it.
  const isArchived = isDealArchived(deal);
  const overdue = !isArchived && isDealOverdue(deal, today);
  // Selection mode: a click anywhere toggles the card, nothing is draggable
  // (disabled drops the listeners, so the pointer and touch sensors never start).
  const openDeal = useDealOpen();
  const selectionMode = useDealSelectionStore((s) => s.selectionMode);
  const { can } = useAbility();
  const { data: me } = useMe();
  const canOpen = deal.canOpen !== false;
  const recent = useRecentDeal((state) => state.id === deal.id && canOpen);
  const requestCall = useClientCall(canOpen ? deal.contact.phone : null);
  const callLabel = t("card.call");
  const canMove = can("move", "Deal", { ownerId: deal.ownerId });
  const selected = useDealSelectionStore((s) => s.selectedIds.has(deal.id));
  const toggleDeal = useDealSelectionStore((s) => s.toggleDeal);
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({
    id: deal.id,
    disabled: { draggable: isArchived || selectionMode || !canMove },
  });

  const [hovered, setHovered] = useState(false);

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    opacity: isDragging ? 0.4 : isArchived ? 0.6 : 1,
    zIndex: isDragging ? 999 : undefined,
  };

  return (
    <div
      ref={setNodeRef}
      data-overdue={overdue || undefined}
      data-recent-deal={recent || undefined}
      style={style}
      {...listeners}
      {...attributes}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onClick={selectionMode ? () => toggleDeal(deal.id) : canOpen && !isDragging ? (event) => openDeal(event, deal.id) : undefined}
      className={cn(
        "bg-white rounded-lg px-3 py-2 touch-manipulation select-none transition-shadow duration-150 relative shadow-[0_1px_3px_rgba(39,84,174,0.10)]",
        selectionMode
          ? "cursor-pointer"
          : isArchived || !canMove
            ? "cursor-default"
            : "cursor-grab",
        overdue
          ? "border-[1.5px] border-red-500 dark:border-red-400"
          : isWon ? "border-[1.5px] border-[#3B6D11]" : "border border-border/70",
        !isDragging && hovered
          ? "shadow-[0_4px_14px_rgba(39,84,174,0.16)]"
          : "",
        selected && "ring-2 ring-primary",
      )}
    >
      <div className="flex items-start gap-1">
        <div className="flex min-w-0 flex-1 flex-col self-stretch">
          {(deal.number != null || me?.dealCardDeadlineEnabled) && (
            <div className="mb-0.5 flex min-w-0 items-center justify-between gap-2">
              {deal.number != null && (
                <span className="text-xs tabular-nums text-muted-foreground">
                  #{String(deal.number).padStart(4, "0")}
                </span>
              )}
              {me?.dealCardDeadlineEnabled && (
                <div className="ml-auto">
                  <DealDeadlineControl id={deal.id} deadline={deal.deadline} overdue={overdue}
                    editable={me.id === deal.ownerId || me.id === deal.master?.id}
                    disabled={selectionMode || isDragging} compact />
                </div>
              )}
            </div>
          )}
          <div className="mb-0.5 flex items-start gap-2">
            {selectionMode && (
              <SelectionCheckbox
                checked={selected}
                onCheckedChange={() => toggleDeal(deal.id)}
                aria-label={deal.title}
              />
            )}
            {!canOpen ? (
              <span className="min-w-0 flex-1 wrap-anywhere text-[13px] font-medium leading-[1.4]">{deal.title}</span>
            ) : <Link
              href={`/pipeline/${deal.id}`}
              data-deal-title
              onClick={selectionMode ? (e) => e.preventDefault() : undefined}
              onMouseDown={(e) => e.stopPropagation()}
              title={deal.title}
              className={cn(
                "block min-w-0 w-fit whitespace-normal wrap-anywhere transition-colors",
                hovered ? "text-primary" : "text-foreground",
              )}
              style={{
                fontSize: 13,
                fontWeight: 500,
                lineHeight: 1.4,
                textDecoration: "none",
              }}
            >
              {deal.title}
            </Link>}
          </div>
          <p className="mb-1.5 min-w-0 truncate text-xs text-muted-foreground" title={deal.contact.name}>
            {deal.contact.name}
            {isArchived && <ArchivedBadge className="ml-1.5" />}
          </p>
          <div className="mt-auto flex items-center justify-between gap-2 text-xs text-muted-foreground">
            <time dateTime={createdAt.toISOString()} className="shrink-0 whitespace-nowrap tabular-nums">
              {format.dateTime(createdAt, { day: "2-digit", month: "2-digit" })}
            </time>
            <DealParticipants owner={deal.owner} master={deal.master} disabled={selectionMode || isDragging} />
          </div>
        </div>
        <div className={cn("flex shrink-0 flex-col items-center gap-0.5", selectionMode && "invisible")}
          onClick={(event) => event.stopPropagation()}
          onPointerDown={(event) => event.stopPropagation()}
          onTouchStart={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={t("card.actions")}
                className="size-8 min-h-8 text-muted-foreground hover:text-foreground"
              >
                <MoreHorizontal size={14} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              {canOpen && <DropdownMenuItem asChild style={{fontSize:13}}>
                <Link href={`/pipeline/${deal.id}`} onClick={e=>e.stopPropagation()}>
                  <ArrowUpRight size={12} className="mr-2" />
                  {t("card.openDeal")}
                </Link>
              </DropdownMenuItem>}
              <DropdownMenuItem
                style={{ fontSize: 13 }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (isArchived) onUnarchive();
                  else onArchive();
                }}
              >
                {isArchived ? (
                  <ArchiveRestore size={12} className="mr-2" />
                ) : (
                  <Archive size={12} className="mr-2" />
                )}
                {isArchived ? t("archive.unarchive") : t("archive.archive")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                style={{ fontSize: 13 }}
                className="text-destructive focus:text-destructive"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete();
                }}
              >
                <Trash2 size={12} className="mr-2" />
                {t("card.deleteDeal")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          {requestCall && !selectionMode && !isDragging ? (
            <Button asChild size="icon-sm" variant="ghost" className="size-8 min-h-8">
              <button type="button" onClick={requestCall} draggable={false} title={callLabel} aria-label={callLabel}>
                <Phone size={15} aria-hidden="true" />
              </button>
            </Button>
          ) : (
            <Button size="icon-sm" variant="ghost" className="size-8 min-h-8" disabled aria-label={t("card.call")}>
              <Phone size={15} aria-hidden="true" />
            </Button>
          )}
          {(me?.role === "ADMIN" || me?.id === deal.ownerId) && <WazzupChatButton kind="deal" id={deal.id} contact={deal.contact} compact disabled={!canOpen || selectionMode || isDragging} />}
        </div>
      </div>
    </div>
  );
}
