"use client";

import {useWorkspace} from "@/hooks/useWorkspace";
import { Link, useRouter } from "@/i18n/navigation";
import { useParams } from "next/navigation";
import { useMe } from "@/hooks/useAuth";
import { useIsMobile } from "@/hooks/use-mobile";
import { useAbility } from "@/hooks/useAbility";
import { pipelineDisplayName } from "@/lib/pipelineName";
import {
  Plus,
  Users,
  LayoutGrid,
  List,
  ChevronDown,
  Check,
  Calendar,
  Search,
  ListChecks,
  X,
} from "lucide-react";
import { memo, useCallback, useEffect, useState } from "react";
import { useIsMutating } from "@tanstack/react-query";
import { format } from "date-fns";
import type { DateRange } from "react-day-picker";
import { useTranslations } from "next-intl";
import { useDebounceValue } from "usehooks-ts";
import { KanbanBoard } from "@/app/[locale]/(dashboard)/pipeline/_components/KanbanBoard";
import { ListView } from "@/app/[locale]/(dashboard)/pipeline/_components/ListView";
import { CreateDealSheet } from "@/app/[locale]/(dashboard)/pipeline/_components/CreateDealSheet";
import { DealBulkActionBar } from "@/app/[locale]/(dashboard)/pipeline/_components/DealBulkActionBar";
import { SlidersHorizontal } from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogTrigger, DialogClose } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Calendar as CalendarPicker } from "@/components/ui/calendar";
import { cn } from "@/lib/utils";
import { usePipelines } from "@/hooks/usePipelines";
import { useGetUsers } from "@/hooks/useUsers";
import { dealBulkArchiveKey } from "@/hooks/useDeals";
import { useDealSelectionStore } from "@/stores/dealSelection-store";
import { DesktopOnly } from "@/components/desktop-only";

const toolbarPill =
  "flex shrink-0 items-center gap-1 h-10 max-md:min-h-10 px-3 whitespace-nowrap rounded-lg border border-border bg-background text-xs transition-colors cursor-pointer";
const toolbarPillMuted = "text-muted-foreground hover:text-foreground";
const pipelinePath = (id: string) => `/pipeline/board/${encodeURIComponent(id)}`;

function PipelineFilters({ children, active, onReset }: {
  children: React.ReactNode; active: boolean; onReset: () => void;
}) {
  const t = useTranslations("pipeline.toolbar");
  const mobile = useIsMobile();
  if (!mobile) return <div className="hidden md:contents">{children}</div>;
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button size="icon" variant={active ? "default" : "outline"} className="size-11 shrink-0 rounded-xl" aria-label={t("filter")}>
          <SlidersHorizontal className="size-5" />
        </Button>
      </DialogTrigger>
      <DialogContent aria-describedby={undefined} className="gap-4 rounded-2xl bg-white p-5">
        <DialogTitle>{t("filter")}</DialogTitle>
        <div className="grid min-w-0 grid-cols-2 gap-3 [&>button]:col-span-2 [&>button]:h-11 [&>button]:justify-between [&>button]:rounded-xl [&>button]:text-sm [&>a]:justify-center">
          {children}
        </div>
        <div className="flex gap-2 border-t pt-4">
          <Button variant="outline" className="h-11 flex-1 rounded-xl" onClick={onReset}>{t("reset")}</Button>
          <DialogClose asChild><Button className="h-11 flex-1 rounded-xl">{t("done")}</Button></DialogClose>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ─── PERIOD FILTER ────────────────────────────────────────────────────────────
function PeriodFilter({
  dateRange,
  onDateRangeChange,
}: {
  dateRange: DateRange | undefined;
  onDateRangeChange: (range: DateRange | undefined) => void;
}) {
  const [open, setOpen] = useState(false);

  const mobile = useIsMobile();
  const label =
    dateRange?.from && dateRange?.to
      ? `${format(dateRange.from, "dd/MM/yyyy")} – ${format(dateRange.to, "dd/MM/yyyy")}`
      : dateRange?.from
        ? format(dateRange.from, "dd/MM/yyyy")
        : "Весь период";

  const currentYear = new Date().getFullYear();
  const presets: { label: string; range: DateRange | undefined }[] = [
    { label: "Весь период", range: undefined },
    ...[0, 1, 2, 3].map((quarter) => ({
      label: `Q${quarter + 1} ${currentYear}`,
      range: {
        from: new Date(currentYear, quarter * 3, 1),
        to: new Date(currentYear, quarter * 3 + 3, 0),
      },
    })),
  ];

  function applyPreset(range: DateRange | undefined) {
    onDateRangeChange(range);
    setOpen(false);
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          className={cn(
            toolbarPill,
            dateRange?.from
              ? "text-foreground"
              : toolbarPillMuted,
          )}
        >
          <Calendar size={11} />
          {label}
          <ChevronDown size={11} />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-auto p-0 max-md:max-h-[70dvh] max-md:max-w-[92vw] max-md:overflow-y-auto">
        <div className="flex flex-wrap gap-1.5 border-b p-2">
          {presets.map((preset) => (
            <button
              key={preset.label}
              onClick={() => applyPreset(preset.range)}
              className="inline-flex items-center px-2 py-1 rounded-md border border-border bg-background text-muted-foreground hover:border-primary/40 hover:text-foreground transition-colors cursor-pointer"
              style={{ fontSize: 11 }}
            >
              {preset.label}
            </button>
          ))}
        </div>
        <CalendarPicker
          mode="range"
          selected={dateRange}
          onSelect={onDateRangeChange}
          numberOfMonths={mobile ? 1 : 2}
          defaultMonth={dateRange?.from ?? new Date()}
        />
      </PopoverContent>
    </Popover>
  );
}

// ─── REP FILTER ───────────────────────────────────────────────────────────────
function RepFilter({
  selectedOwnerId,
  selectedOwnerName,
  onOwnerChange,
}: {
  selectedOwnerId: string | undefined;
  selectedOwnerName: string | undefined;
  onOwnerChange: (
    ownerId: string | undefined,
    ownerName: string | undefined,
  ) => void;
}) {
  const t = useTranslations("pipeline");
  const [open, setOpen] = useState(false);
  const { data: users, isLoading } = useGetUsers();

  const label = selectedOwnerId
    ? selectedOwnerName ?? t("toolbar.allReps")
    : t("toolbar.allReps");

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn(
            "h-8 gap-1 border-border text-xs",
            selectedOwnerId
              ? "text-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <span className="max-w-[140px] truncate">{label}</span>
          <ChevronDown size={12} className="shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-56 p-1.5">
        <div className="max-h-64 space-y-0.5 overflow-y-auto">
          <RepRow
            label={t("toolbar.allReps")}
            active={!selectedOwnerId}
            onClick={() => {
              onOwnerChange(undefined, undefined);
              setOpen(false);
            }}
          />
          {isLoading ? (
            <p
              className="px-2 py-1.5 text-muted-foreground"
              style={{ fontSize: 12 }}
            >
              …
            </p>
          ) : users && users.length > 0 ? (
            users.map((u) => (
              <RepRow
                key={u.id}
                label={u.name}
                active={selectedOwnerId === u.id}
                onClick={() => {
                  onOwnerChange(u.id, u.name);
                  setOpen(false);
                }}
              />
            ))
          ) : (
            <p
              className="px-2 py-1.5 text-muted-foreground"
              style={{ fontSize: 12 }}
            >
              {t("toolbar.noReps")}
            </p>
          )}
        </div>
      </PopoverContent>
    </Popover>
  );
}

function RepRow({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors cursor-pointer",
        active
          ? "bg-primary/10 text-foreground"
          : "text-muted-foreground hover:bg-muted hover:text-foreground",
      )}
      style={{ fontSize: 12 }}
    >
      <Check
        size={13}
        className={cn("shrink-0", active ? "opacity-100" : "opacity-0")}
      />
      <span className="min-w-0 flex-1 truncate">{label}</span>
    </button>
  );
}

export default function Pipeline() {
  const t = useTranslations("pipeline");
  const tPipelines = useTranslations("salesPipelines");
  const tNav = useTranslations("sidebar.nav");
  const { can } = useAbility();
  const { data: pipelines, isError: pipelinesError } = usePipelines();
  const { data: me } = useMe();
  const {data:menuWorkspace}=useWorkspace();
  const { pipelineId: requestedPipelineId } = useParams<{ pipelineId?: string }>();
  const router = useRouter();
  const selectedPipeline = pipelines?.find(({ id }) => id === requestedPipelineId);
  const pipelineId = selectedPipeline?.isDefault ? undefined : selectedPipeline?.id;
  const accessFallback = me && !can("read", "Deal") ? (can("read", "Contact") ? "/contacts" : "/chat") : null;
  const preferenceKey = me ? `nstore:last-pipeline:${me.tenantId}:${me.id}` : undefined;

  useEffect(() => {
    if (!requestedPipelineId && accessFallback) {
      router.replace(accessFallback);
      return;
    }
    if (!preferenceKey || !pipelines?.length) return;
    try {
      if (requestedPipelineId) {
        if (selectedPipeline) localStorage.setItem(preferenceKey, selectedPipeline.id);
        return;
      }
      const saved = localStorage.getItem(preferenceKey);
      const target = pipelines.find(({ id }) => id === saved)
        ?? pipelines.find(({ isDefault }) => isDefault)
        ?? pipelines[0];
      router.replace(pipelinePath(target.id));
    } catch {
      if (!requestedPipelineId) router.replace(pipelinePath((pipelines.find(({ isDefault }) => isDefault) ?? pipelines[0]).id));
    }
  }, [pipelines, preferenceKey, requestedPipelineId, selectedPipeline, accessFallback, router]);
  const pipelineLabel = (pipeline: NonNullable<typeof selectedPipeline>) =>
    pipelineDisplayName(pipeline, tPipelines("default"));
  const [createOpen, setCreateOpen] = useState(false);
  const [createDefaultStageId, setCreateDefaultStageId] = useState<
    string | undefined
  >(undefined);
  const [inProgressOnly, setInProgressOnly] = useState(true);
  const [viewMode, setViewMode] = useState<"kanban" | "list">("kanban");
  const [selectedOwnerId, setSelectedOwnerId] = useState<string | undefined>(
    undefined,
  );
  const [selectedOwnerName, setSelectedOwnerName] = useState<string | undefined>(
    undefined,
  );
  const [dateRange, setDateRange] = useState<DateRange | undefined>(undefined);
  // Shared by the board and the list: both read the same GET /deals/board query
  const [search, setSearch] = useState("");
  const [debouncedSearch] = useDebounceValue(search, 300);

  const dateFrom = dateRange?.from
    ? format(dateRange.from, "yyyy-MM-dd")
    : undefined;
  const dateTo = dateRange?.to ? format(dateRange.to, "yyyy-MM-dd") : undefined;

  // ── Selection mode (board and list) ─────────────────────────────────────
  const selectionMode = useDealSelectionStore((s) => s.selectionMode);
  const enterSelection = useDealSelectionStore((s) => s.enterSelection);
  const exitSelection = useDealSelectionStore((s) => s.exitSelection);
  const clearSelection = useDealSelectionStore((s) => s.clearSelection);
  const bulkPending = useIsMutating({ mutationKey: dealBulkArchiveKey }) > 0;

  // Other deals are listed after any of these changes: drop the selection,
  // keep the mode. Search counts once debounced, when the query changes.
  useEffect(() => {
    clearSelection();
  }, [pipelineId, inProgressOnly, selectedOwnerId, dateFrom, dateTo, debouncedSearch, viewMode, clearSelection]);

  // The store outlives the page: leave the mode when navigating away
  useEffect(() => exitSelection, [exitSelection]);

  // Esc leaves the mode. Radix calls preventDefault when Esc closes a dialog,
  // popover or menu, so that Esc only closes the layer.
  useEffect(() => {
    if (!selectionMode || bulkPending) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) exitSelection();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectionMode, bulkPending, exitSelection]);

  const handleAddDealInStage = useCallback((stageId?: string) => {
    setCreateDefaultStageId(stageId);
    setCreateOpen(true);
  }, []);

  if (!selectedPipeline) {
    const unavailable = pipelines && (requestedPipelineId || pipelines.length === 0);
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-4 text-sm text-muted-foreground">
        <p role="status">{pipelinesError ? tPipelines("loadError") : unavailable ? tPipelines("unavailable") : t("loading")}</p>
        {requestedPipelineId && pipelines?.length ? (
          <Button asChild variant="outline"><Link href="/pipeline">{tPipelines("select")}</Link></Button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col flex-1 min-w-0 overflow-hidden">
      {/* Top bar */}
      <header className="flex min-h-14 shrink-0 flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b bg-background px-6 py-2 max-md:relative max-md:gap-x-2 max-md:px-3">
        {/* Pipeline and filters */}
        <div className="flex min-w-0 flex-1 basis-[22rem] flex-wrap items-center gap-2 max-md:basis-0">
          <h1 className="flex min-w-0 max-w-full items-center gap-2 text-xl leading-tight font-semibold tracking-tight text-foreground max-md:h-11 max-md:w-full max-md:pr-14">
            <span>CRM</span>
            {pipelines?.length ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label={selectedPipeline ? `${tPipelines("select")}: ${pipelineLabel(selectedPipeline)}` : tPipelines("select")}
                    className="inline-flex min-h-10 min-w-0 items-center gap-1.5 rounded-md px-2 text-left text-xl leading-tight font-semibold text-foreground hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    <span className="min-w-0 wrap-anywhere">
                      {selectedPipeline ? pipelineLabel(selectedPipeline) : tPipelines("select")}
                    </span>
                    <ChevronDown size={16} className="shrink-0" aria-hidden="true" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="max-h-64 max-w-64 overflow-y-auto">
                  <DropdownMenuRadioGroup
                    value={selectedPipeline?.id}
                    onValueChange={(id) => { if (id !== requestedPipelineId) router.push(pipelinePath(id)); }}
                  >
                    {pipelines.map((pipeline) => (
                      <DropdownMenuRadioItem key={pipeline.id} value={pipeline.id} className="break-all">
                        {pipelineLabel(pipeline)}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </h1>
          {pipelinesError && <span role="alert">{tPipelines("loadError")}</span>}
          <div className="relative min-w-0 max-md:flex-1">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
            <Input
              placeholder={t("toolbar.searchPlaceholder")}
              className="h-10 pl-9 w-44 max-md:h-11 max-md:w-full max-md:rounded-xl text-xs max-md:text-base bg-background border-border"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <PipelineFilters onReset={() => {
            setDateRange(undefined);
            setSelectedOwnerId(undefined);
            setSelectedOwnerName(undefined);
            setInProgressOnly(true);
          }} active={Boolean(dateRange?.from || selectedOwnerId || !inProgressOnly)}>
          {can("read", "Contact") && (
            <Link href="/contacts" className={cn(toolbarPill, toolbarPillMuted, "max-md:order-last")}>
              <Users size={14} aria-hidden="true" />
              {tNav("contacts")}
            </Link>
          )}
          <span className="col-span-2 -mb-2 text-xs font-medium text-[#58708F] md:hidden">{t("toolbar.periodLabel")}</span>
          <PeriodFilter
            dateRange={dateRange}
            onDateRangeChange={setDateRange}
          />

          <span className="col-span-2 -mb-2 text-xs font-medium text-[#58708F] md:hidden">{t("toolbar.repLabel")}</span>
          <RepFilter
            selectedOwnerId={selectedOwnerId}
            selectedOwnerName={selectedOwnerName}
            onOwnerChange={(ownerId, ownerName) => {
              setSelectedOwnerId(ownerId);
              setSelectedOwnerName(ownerName);
            }}
          />


            <Button
              variant="outline"
              size="sm"
              aria-pressed={inProgressOnly}
              onClick={() => setInProgressOnly((value) => !value)}
              className={cn(
                "h-10 border-border text-xs",
                inProgressOnly ? "border-[#2754AE] bg-[#E8F0FF] text-[#2754AE] hover:bg-[#DFEAFF]" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t("toolbar.inProgress")}
              <span aria-hidden className={cn("flex h-5 w-9 items-center rounded-full p-0.5", inProgressOnly ? "bg-[#2754AE]" : "bg-slate-300")}>
                <span className={cn("size-4 rounded-full bg-white shadow-sm transition-transform", inProgressOnly && "translate-x-4")} />
              </span>
            </Button>

          <span className="col-span-2 -mb-2 text-xs font-medium text-[#58708F] md:hidden">{t("toolbar.viewLabel")}</span>
          <div className="col-span-2 flex overflow-hidden rounded-xl border border-border max-md:[&>button]:flex-1 max-md:[&>button]:gap-2">
            <button
              title="Kanban" aria-pressed={viewMode === "kanban"}
              onClick={() => setViewMode("kanban")}
              className={`h-10 min-w-10 px-2.5 flex items-center justify-center max-md:min-h-10 max-md:min-w-10 border-0 cursor-pointer ${
                viewMode === "kanban"
                  ? "bg-secondary text-primary"
                  : "bg-background text-muted-foreground hover:bg-muted transition-colors"
              }`}
            >
              <LayoutGrid size={15} /><span className="md:hidden">Kanban</span>
            </button>
            <button
              title={t("toolbar.listView")} aria-pressed={viewMode === "list"}
              onClick={() => setViewMode("list")}
              className={`h-10 min-w-10 px-2.5 flex items-center justify-center max-md:min-h-10 max-md:min-w-10 border-0 border-l border-border cursor-pointer ${
                viewMode === "list"
                  ? "bg-secondary text-primary"
                  : "bg-background text-muted-foreground hover:bg-muted transition-colors"
              }`}
            >
              <List size={15} /><span className="md:hidden">{t("toolbar.listView")}</span>
            </button>
          </div>

          {!menuWorkspace?.hiddenMenuItems?.includes("reports") && ["overview", "team", "pipeline", "activity"].some((view) => can("read", "Report", { view })) && <Link href="/reports" className={cn(toolbarPill, toolbarPillMuted, "md:hidden")}>{tNav("reports")}</Link>}
          </PipelineFilters>
        </div>

        <div className="ml-auto flex min-w-0 max-w-full max-md:absolute max-md:right-3 max-md:top-2 shrink-0 flex-wrap items-center justify-end gap-2">

          <DesktopOnly feature="deal-selection">
            <Button
              variant="outline"
              size="sm"
              aria-pressed={selectionMode}
              disabled={bulkPending}
              onClick={selectionMode ? exitSelection : enterSelection}
              className={cn(
                "h-10 gap-1 border-border text-xs",
                selectionMode
                  ? "bg-secondary text-primary"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {selectionMode ? (
                <X size={12} className="shrink-0" />
              ) : (
                <ListChecks size={12} className="shrink-0" />
              )}
              {selectionMode ? t("archive.cancelSelect") : t("archive.select")}
            </Button>
          </DesktopOnly>

          <Button
            size="sm"
            className="h-10 gap-1.5 text-xs max-md:size-11 max-md:px-0"
            aria-label={t("toolbar.addDeal")}
            onClick={() => {
              setCreateDefaultStageId(undefined);
              setCreateOpen(true);
            }}
          >
            <Plus size={13} />
            <span className="max-md:sr-only">{t("toolbar.addDeal")}</span>
          </Button>
        </div>
      </header>

      {/* Kanban area */}
      <main className="min-h-0 flex-1 overflow-hidden bg-[#F7F9FC] p-5 dark:bg-background max-md:p-2">
        {viewMode === "kanban" ? (
          <div className="h-full">
            <BoardContent
              key={pipelineId ?? "default"}
              pipelineId={pipelineId}
              ownerId={selectedOwnerId}
              dateFrom={dateFrom}
              dateTo={dateTo}
              search={debouncedSearch}
              includeArchived={!inProgressOnly}
              inProgressOnly={inProgressOnly}
              onAddDeal={handleAddDealInStage}
            />
          </div>
        ) : (
          <div className="h-full">
            <ListContent
              key={pipelineId ?? "default"}
              pipelineId={pipelineId}
              ownerId={selectedOwnerId}
              dateFrom={dateFrom}
              dateTo={dateTo}
              search={debouncedSearch}
              includeArchived={!inProgressOnly}
              inProgressOnly={inProgressOnly}
            />
          </div>
        )}
      </main>

      <DealBulkActionBar />

      <CreateDealSheet
        key={pipelineId ?? "default"}
        pipelineId={pipelineId}
        open={createOpen}
        onOpenChange={setCreateOpen}
        defaultStageId={createDefaultStageId}
      />
    </div>
  );
}

const BoardContent = memo(KanbanBoard);
const ListContent = memo(ListView);
