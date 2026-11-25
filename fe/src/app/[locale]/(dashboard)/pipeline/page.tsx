"use client";

import { Link } from "@/i18n/navigation";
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
import { useEffect, useState } from "react";
import { useIsMutating } from "@tanstack/react-query";
import { format } from "date-fns";
import type { DateRange } from "react-day-picker";
import { useTranslations } from "next-intl";
import { useDebounceValue } from "usehooks-ts";
import { KanbanBoard } from "@/app/[locale]/(dashboard)/pipeline/_components/KanbanBoard";
import { ListView } from "@/app/[locale]/(dashboard)/pipeline/_components/ListView";
import { CreateDealSheet } from "@/app/[locale]/(dashboard)/pipeline/_components/CreateDealSheet";
import { DealBulkActionBar } from "@/app/[locale]/(dashboard)/pipeline/_components/DealBulkActionBar";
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
import { MOBILE_BREAKPOINT } from "@/hooks/use-mobile";

const toolbarPill =
  "flex shrink-0 items-center gap-1 h-6 max-md:min-h-10 px-2.5 whitespace-nowrap rounded-full border border-border bg-background text-xs transition-colors cursor-pointer";
const toolbarPillMuted = "text-muted-foreground hover:text-foreground";

// ─── PERIOD FILTER ────────────────────────────────────────────────────────────
function PeriodFilter({
  dateRange,
  onDateRangeChange,
}: {
  dateRange: DateRange | undefined;
  onDateRangeChange: (range: DateRange | undefined) => void;
}) {
  const [open, setOpen] = useState(false);

  const label =
    dateRange?.from && dateRange?.to
      ? `${format(dateRange.from, "dd/MM/yyyy")} – ${format(dateRange.to, "dd/MM/yyyy")}`
      : dateRange?.from
        ? format(dateRange.from, "dd/MM/yyyy")
        : "Весь период";

  const presets: { label: string; range: DateRange | undefined }[] = [
    { label: "Весь период", range: undefined },
    {
      label: "Q1 2026",
      range: { from: new Date(2026, 0, 1), to: new Date(2026, 2, 31) },
    },
    {
      label: "Q2 2026",
      range: { from: new Date(2026, 3, 1), to: new Date(2026, 5, 30) },
    },
    {
      label: "Q3 2026",
      range: { from: new Date(2026, 6, 1), to: new Date(2026, 8, 30) },
    },
    {
      label: "Q4 2026",
      range: { from: new Date(2026, 9, 1), to: new Date(2026, 11, 31) },
    },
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
      <PopoverContent align="start" className="w-auto p-0">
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
          numberOfMonths={2}
          defaultMonth={dateRange?.from ?? new Date(2026, 0, 1)}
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

// ─── PAYMENT STATUS FILTER ────────────────────────────────────────────────────
function PaymentStatusFilter({
  value,
  onChange,
}: {
  value: boolean | undefined;
  onChange: (value: boolean | undefined) => void;
}) {
  const t = useTranslations("pipeline");
  const [open, setOpen] = useState(false);

  const label =
    value === undefined
      ? t("toolbar.paymentStatusAll")
      : value
        ? t("toolbar.paymentStatusPaid")
        : t("toolbar.paymentStatusUnpaid");

  const options: { label: string; value: boolean | undefined }[] = [
    { label: t("toolbar.paymentStatusAll"), value: undefined },
    { label: t("toolbar.paymentStatusPaid"), value: true },
    { label: t("toolbar.paymentStatusUnpaid"), value: false },
  ];

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          className={cn(
            "h-8 gap-1 border-border text-xs",
            value !== undefined
              ? "text-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <span className="max-w-[140px] truncate">{label}</span>
          <ChevronDown size={12} className="shrink-0" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-48 p-1.5">
        <div className="space-y-0.5">
          {options.map((opt) => (
            <RepRow
              key={String(opt.value)}
              label={opt.label}
              active={value === opt.value}
              onClick={() => {
                onChange(opt.value);
                setOpen(false);
              }}
            />
          ))}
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
  const [requestedPipelineId, setPipelineId] = useState<string>();
  const selectedPipeline = pipelines?.find(({ id, isDefault }) =>
    requestedPipelineId ? id === requestedPipelineId : isDefault,
  ) ?? pipelines?.[0];
  const pipelineId = selectedPipeline?.isDefault ? undefined : selectedPipeline?.id;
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
  const [isPaidFilter, setIsPaidFilter] = useState<boolean | undefined>(undefined);
  // Shared by the board and the list: both read the same GET /deals/board query
  const [search, setSearch] = useState("");
  const [debouncedSearch] = useDebounceValue(search, 300);

  const dateFrom = dateRange?.from
    ? format(dateRange.from, "yyyy-MM-dd")
    : undefined;
  const dateTo = dateRange?.to ? format(dateRange.to, "yyyy-MM-dd") : undefined;

  // На телефоне воронка открывается списком. Решаем один раз после монтирования
  // (useIsMobile на первом рендере всегда false, а на SSR ширины нет); дальше выбор
  // пользователя не трогаем.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time post-mount read of the viewport width (SSR-safe hydration)
    if (window.innerWidth < MOBILE_BREAKPOINT) setViewMode("list");
  }, []);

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
  }, [pipelineId, inProgressOnly, selectedOwnerId, dateFrom, dateTo, debouncedSearch, isPaidFilter, viewMode, clearSelection]);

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

  function handleAddDealInStage(stageId?: string) {
    setCreateDefaultStageId(stageId);
    setCreateOpen(true);
  }

  return (
    <div className="flex h-full flex-col flex-1 min-w-0 overflow-hidden">
      {/* Top bar */}
      <header className="flex min-h-14 shrink-0 flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b bg-background px-6 py-2 max-md:px-3">
        {/* Pipeline and filters */}
        <div className="flex min-w-0 flex-1 basis-[22rem] flex-wrap items-center gap-2 max-md:basis-full">
          <h1
            className="text-foreground tracking-tight"
            style={{ fontSize: 15, fontWeight: 600, lineHeight: 1 }}
          >
            CRM
          </h1>
          {pipelines?.length ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={tPipelines("select")}
                  className={cn(toolbarPill, "h-auto min-h-6 max-w-full whitespace-normal py-1 text-left", pipelineId ? "text-foreground" : toolbarPillMuted)}
                >
                  <span className="min-w-0 wrap-anywhere">
                    {selectedPipeline ? pipelineLabel(selectedPipeline) : tPipelines("select")}
                  </span>
                  <ChevronDown size={11} className="shrink-0" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="max-h-64 max-w-64 overflow-y-auto">
                <DropdownMenuRadioGroup
                  value={selectedPipeline?.id}
                  onValueChange={(id) => {
                    setPipelineId(pipelines.find((pipeline) => pipeline.id === id)?.isDefault ? undefined : id);
                  }}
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
          {pipelinesError && <span role="alert">{tPipelines("loadError")}</span>}
          {can("read", "Contact") && (
            <Link href="/contacts" className={cn(toolbarPill, toolbarPillMuted)}>
              <Users size={14} aria-hidden="true" />
              {tNav("contacts")}
            </Link>
          )}
          <PeriodFilter
            dateRange={dateRange}
            onDateRangeChange={setDateRange}
          />
          <div className="relative max-md:w-full">
            <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none" />
            <Input
              placeholder={t("toolbar.searchPlaceholder")}
              className="h-8 pl-8 w-44 max-md:w-full text-xs bg-background border-border"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <RepFilter
            selectedOwnerId={selectedOwnerId}
            selectedOwnerName={selectedOwnerName}
            onOwnerChange={(ownerId, ownerName) => {
              setSelectedOwnerId(ownerId);
              setSelectedOwnerName(ownerName);
            }}
          />

          <PaymentStatusFilter value={isPaidFilter} onChange={setIsPaidFilter} />

            <Button
              variant="outline"
              size="sm"
              aria-pressed={inProgressOnly}
              onClick={() => setInProgressOnly((value) => !value)}
              className={cn(
                "h-8 border-border text-xs",
                inProgressOnly ? "bg-secondary text-primary" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t("toolbar.inProgress")}
            </Button>

        </div>

        <div className="ml-auto flex min-w-0 max-w-full shrink-0 flex-wrap items-center justify-end gap-2">
          <div className="flex border border-border rounded-lg overflow-hidden">
            <button
              title="Kanban"
              onClick={() => setViewMode("kanban")}
              className={`px-2.5 py-1.5 flex items-center max-md:justify-center max-md:min-h-10 max-md:min-w-10 border-0 cursor-pointer ${
                viewMode === "kanban"
                  ? "bg-secondary text-primary"
                  : "bg-background text-muted-foreground hover:bg-muted transition-colors"
              }`}
            >
              <LayoutGrid size={13} />
            </button>
            <button
              title={t("toolbar.listView")}
              onClick={() => setViewMode("list")}
              className={`px-2.5 py-1.5 flex items-center max-md:justify-center max-md:min-h-10 max-md:min-w-10 border-0 border-l border-border cursor-pointer ${
                viewMode === "list"
                  ? "bg-secondary text-primary"
                  : "bg-background text-muted-foreground hover:bg-muted transition-colors"
              }`}
            >
              <List size={13} />
            </button>
          </div>

          <DesktopOnly feature="deal-selection">
            <Button
              variant="outline"
              size="sm"
              aria-pressed={selectionMode}
              disabled={bulkPending}
              onClick={selectionMode ? exitSelection : enterSelection}
              className={cn(
                "h-8 gap-1 border-border text-xs",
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
            className="h-8 gap-1.5 text-xs"
            onClick={() => {
              setCreateDefaultStageId(undefined);
              setCreateOpen(true);
            }}
          >
            <Plus size={13} />
            {t("toolbar.addDeal")}
          </Button>
        </div>
      </header>

      {/* Kanban area */}
      <main className="min-h-0 flex-1 overflow-hidden bg-[#F8F8F7] p-5 dark:bg-background">
        {viewMode === "kanban" ? (
          <div className="h-full">
            <KanbanBoard
              key={pipelineId ?? "default"}
              pipelineId={pipelineId}
              ownerId={selectedOwnerId}
              dateFrom={dateFrom}
              dateTo={dateTo}
              search={debouncedSearch}
              isPaid={isPaidFilter}
              includeArchived={!inProgressOnly}
              inProgressOnly={inProgressOnly}
              onAddDeal={handleAddDealInStage}
            />
          </div>
        ) : (
          <div className="h-full">
            <ListView
              key={pipelineId ?? "default"}
              pipelineId={pipelineId}
              ownerId={selectedOwnerId}
              dateFrom={dateFrom}
              dateTo={dateTo}
              search={debouncedSearch}
              isPaid={isPaidFilter}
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
