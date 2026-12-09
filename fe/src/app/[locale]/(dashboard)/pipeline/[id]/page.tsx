"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import {
  ArrowLeft,
  MoreHorizontal,
  Trash2,
  Archive,
  ArchiveRestore,
  ChevronDown,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { StageBadge } from "@/components/ui/StageBadge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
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
import { DealLeftPanel } from "../_components/DealLeftPanel";
import { DealRightPanel } from "../_components/DealRightPanel";
import { DealChatPanel } from "../_components/DealChatPanel";
import { useRecentDealVisit } from "@/hooks/useRecentDealVisit";
import { cn } from "@/lib/utils";

import { useParams } from "next/navigation";
import { Link, useRouter } from "@/i18n/navigation";
import {
  useDeleteDeal,
  useGetDealDetail,
  useArchiveDeals,
  useUnarchiveDeals,
} from "@/hooks/useDeals";
import { usePipelineStages } from "@/hooks/usePipelineStages";
import { isDealArchived, needsArchiveConfirm } from "@/lib/dealArchive";
import { ArchiveDealDialog } from "../_components/ArchiveDealDialog";
import {
  MobileDetailTabs,
  mobileTabPanelClass,
  type MobileDetailTab,
} from "@/components/mobile-detail-tabs";

export default function DealDetail() {
  const t = useTranslations("pipeline");
  const tCommon = useTranslations("common");
  const tSidebar = useTranslations("sidebar.nav");
  const params = useParams();
  const id = params.id as string;

  const router = useRouter();

  const dealQuery = useGetDealDetail(id);
  const deal = dealQuery.data;
  useRecentDealVisit(deal?.id);
  const deleteDeal = useDeleteDeal();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [mobileTab, setMobileTab] = useState<MobileDetailTab>("activity");
  const [historyOpen, setHistoryOpen] = useState(false);
  const archiveDeals = useArchiveDeals();
  const unarchiveDeals = useUnarchiveDeals();
  const { getDealStage } = usePipelineStages();

  const handleDelete = () => {
    if (deal) deleteDeal.mutate({ id, stageId: deal.stageId }, { onSuccess: () => router.push("/pipeline") });
  };

  const archivePending = archiveDeals.isPending || unarchiveDeals.isPending;

  // Header button and the phone menu item. Open stage (or stages not loaded
  // yet): confirm first; won/lost: at once.
  const handleArchiveClick = () => {
    if (!deal) return;
    if (isDealArchived(deal)) unarchiveDeals.mutate([id]);
    else if (needsArchiveConfirm(getDealStage(deal)?.kind)) setArchiveOpen(true);
    else archiveDeals.mutate([id]);
  };

  if (!deal) {
    return (
      <div className="flex items-center justify-center h-60">
        <p className="text-muted-foreground" style={{ fontSize: 14 }}>
          {dealQuery.isPending ? tCommon("loading") : t("notFound")}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col flex-1 min-w-0 overflow-hidden">

      {/* ── Top bar ─────────────────────────────────────────────────────── */}
      <header className="h-14 shrink-0 border-b bg-background flex items-center justify-between px-6 gap-3 max-md:h-auto max-md:min-h-14 max-md:px-3 max-md:py-2">

        {/* Left: back + breadcrumb (on phones: back, title, stage) */}
        <div className="flex min-w-0 items-center gap-2.5">
          <Button
            variant="outline"
            size="icon"
            className="size-7 border-border text-muted-foreground hover:text-foreground shrink-0 max-md:size-10"
            asChild
          >
            <Link href="/pipeline" aria-label={t("title")}>
              <ArrowLeft size={13} />
            </Link>
          </Button>

          <div className="flex min-w-0 items-center gap-1.5">
            <Link
              href="/pipeline"
              className="max-w-40 truncate text-muted-foreground transition-colors hover:text-foreground max-md:hidden"
              style={{ textDecoration: "none", fontSize: 13 }}
            >
              {t("title")}
            </Link>
            <span className="text-muted-foreground/40 max-md:hidden" style={{ fontSize: 12 }}>/</span>
            <Link
              href={`/contacts/${deal?.contact.id ?? ""}`}
              className="max-w-40 truncate text-muted-foreground transition-colors hover:text-foreground max-md:hidden"
              style={{ textDecoration: "none", fontSize: 13 }}
            >
              {deal?.contact.name ?? ""}
            </Link>
            <span className="text-muted-foreground/40 max-md:hidden" style={{ fontSize: 12 }}>/</span>
            <span className="truncate text-foreground" style={{ fontSize: 13, fontWeight: 500 }}>
              {deal?.title ?? ""}
            </span>
            <StageBadge stageId={deal.stageId} legacyStage={deal.stage} className="ml-0.5 block max-w-36 shrink-0 truncate" />
          </div>
        </div>

        {/* Right: action buttons */}
        <div className="flex shrink-0 items-center gap-2">
          {deal.canEdit && <Button
            variant="outline"
            size="sm"
            className="h-8 gap-1.5 border-border text-muted-foreground hover:text-foreground text-xs max-md:hidden"
            disabled={archivePending}
            onClick={handleArchiveClick}
          >
            {isDealArchived(deal) ? <ArchiveRestore size={12} /> : <Archive size={12} />}
            {isDealArchived(deal) ? t("archive.unarchive") : t("archive.archive")}
          </Button>}

          {(deal.canEdit || deal.canDelete) && <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="icon"
                aria-label={t("card.actions")}
                className={`size-8 border-border text-muted-foreground hover:text-foreground max-md:size-10 ${deal.canDelete ? "" : "md:hidden"}`}
              >
                <MoreHorizontal size={14} />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-40">
              {/* Phones: the archive button of the header lives here */}
              {deal.canEdit && <DropdownMenuItem
                style={{ fontSize: 13 }}
                className="md:hidden"
                disabled={archivePending}
                onClick={handleArchiveClick}
              >
                {isDealArchived(deal) ? (
                  <ArchiveRestore size={12} className="mr-2" />
                ) : (
                  <Archive size={12} className="mr-2" />
                )}
                {isDealArchived(deal) ? t("archive.unarchive") : t("archive.archive")}
              </DropdownMenuItem>}
              {deal.canDelete && <DropdownMenuItem
                style={{ fontSize: 13 }}
                className="text-destructive focus:text-destructive"
                onClick={() => setDeleteOpen(true)}
              >
                <Trash2 size={12} className="mr-2" />
                {t("detail.deleteDeal")}
              </DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>}
        </div>
      </header>

      <MobileDetailTabs value={mobileTab} onChange={setMobileTab} activityLabel={tSidebar("chat")} />

      {/* ── Split content (on phones one tab at a time) ──────────────────── */}
      <div className="flex flex-1 overflow-hidden">
        <DealLeftPanel
          deal={deal}
          key={id}
          className={mobileTabPanelClass(mobileTab, "info")}
        />
        <section className={cn("flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-background", mobileTabPanelClass(mobileTab, "activity"))}>
          <div className="min-h-64 flex-1 shrink-0">
            <DealChatPanel key={id} id={id} phone={deal.contact.phone} />
          </div>
          <Button type="button" variant="ghost" className="shrink-0 justify-between rounded-none border-t px-4"
            aria-expanded={historyOpen} aria-controls="deal-history-panel" onClick={() => setHistoryOpen((open) => !open)}>
            {t("card.timeline")}
            <ChevronDown className={cn("transition-transform", historyOpen && "rotate-180")} aria-hidden="true" />
          </Button>
          <div id="deal-history-panel" hidden={!historyOpen} className="shrink-0">
            {historyOpen && <DealRightPanel deal={deal} />}
          </div>
        </section>
      </div>

      <ArchiveDealDialog
        dealTitle={deal.title}
        open={archiveOpen}
        onOpenChange={setArchiveOpen}
        onConfirm={() => {
          archiveDeals.mutate([id]);
          setArchiveOpen(false);
        }}
      />

      {/* Delete confirm */}
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle style={{ fontSize: 15 }}>{t("deleteDialog.title")}</AlertDialogTitle>
            <AlertDialogDescription style={{ fontSize: 13 }}>
              {t.rich("deleteDialog.description", {
                title: deal?.title ?? "",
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
    </div>
  );
}
