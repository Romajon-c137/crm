import { arranged, useDealLayout } from "./DealLayout";
import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Archive, Check, ChevronDown } from "lucide-react";
import { useDebounceValue } from "usehooks-ts";
import { DetailField as Field, detailFieldTriggerClass as triggerClass } from "@/components/detail-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectSeparator, SelectTrigger, SelectValue } from "@/components/ui/select";
import { StageBadge } from "@/components/ui/StageBadge";
import { ArchivedBadge } from "@/components/ui/ArchivedBadge";
import { useGetContacts } from "@/hooks/useContacts";
import { useArchiveDeals, useUpdateDealCard } from "@/hooks/useDeals";
import { usePipelineStages, useStageLabel } from "@/hooks/usePipelineStages";
import { useGetUsers } from "@/hooks/useUsers";
import { useMe } from "@/hooks/useAuth";
import { useMoney } from "@/hooks/useCompany";
import { isDealArchived, needsArchiveConfirm } from "@/lib/dealArchive";
import type { UpdateDealCardBody } from "@/lib/validations/deals.schema";
import type { DealDetail } from "./types";
import { ArchiveDealDialog } from "./ArchiveDealDialog";

const dateValue = (date?: string | Date | null) => date ? new Date(date).toISOString().slice(0, 10) : "";
const ARCHIVE_OPTION = "__archive_deal__";

type TextField = "title" | "value" | "closeDate" | "deadline" | "note";
type ContactChoice = Pick<DealDetail["contact"], "id" | "name">;
type Draft = {
  title: string;
  value: string;
  closeDate: string;
  deadline: string;
  note: string;
  stageId: string;
  ownerId: string;
  contact: ContactChoice;
};

export function DealFields({ deal, onEditing }: { deal: DealDetail; onEditing: (locked:boolean)=>void }) {
  const {layout}=useDealLayout();
  const formatCurrency = useMoney();
  const t = useTranslations("pipeline.form");
  const tDetail = useTranslations("pipeline.card");
  const tArchive = useTranslations("pipeline.archive");
  const common = useTranslations("common");
  const locale = useLocale();
  const update = useUpdateDealCard(deal.id);
  const archive = useArchiveDeals();
  const { stages, getDealStage } = usePipelineStages(undefined, deal.stageId ?? undefined);
  const stageLabel = useStageLabel();
  const upperStages = stages.filter((stage) => stage.kind === "OPEN" && !stage.hiddenWhenWorking);
  const lowerStages = stages.filter((stage) => stage.kind !== "OPEN" || stage.hiddenWhenWorking);
  const { data: me } = useMe();
  const usersQuery = useGetUsers();
  const users = usersQuery.data ?? [];
  const canEdit = deal.canEdit === true;
  const canMove = deal.canMove === true;
  const canArchive = canEdit && !isDealArchived(deal);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const canEditDeadline = canEdit && (me?.role === "ADMIN" || !me?.dealCardDeadlineEnabled || me.id === deal.ownerId || me.id === deal.master?.id);
  const [draft, setDraft] = useState<Partial<Draft>>({});
  const [active, setActive] = useState<TextField | null>(null);
  const [contactOpen, setContactOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [debouncedSearch] = useDebounceValue(search, 300);
  const contacts = useGetContacts({ limit: 30, search: debouncedSearch }, contactOpen);

  const currentStageId = getDealStage(deal)?.id ?? deal.stageId ?? "";
  const current: Draft = {
    title: deal.title,
    value: String(deal.value),
    closeDate: dateValue(deal.closeDate),
    deadline: deal.deadline ?? "",
    note: deal.note ?? "",
    stageId: currentStageId,
    ownerId: deal.ownerId,
    contact: deal.contact,
  };
  const values = { ...current, ...draft };
  const change = <K extends keyof Draft>(field: K, value: Draft[K]) =>
    setDraft((previous) => ({ ...previous, [field]: value }));
  const selectedOwner = users.find((user) => user.id === values.ownerId)?.name ?? deal.owner.name;

  const payload: UpdateDealCardBody = {};
  if (draft.title !== undefined && values.title.trim() !== current.title) payload.title = values.title.trim();
  if (values.value !== current.value) payload.value = Number(values.value);
  if (values.closeDate !== current.closeDate) payload.closeDate = values.closeDate ? new Date(values.closeDate) : null;
  if (canEditDeadline && values.deadline !== current.deadline) payload.deadline = values.deadline || null;
  if (values.note !== current.note) payload.note = values.note || null;
  if (canMove && values.stageId !== current.stageId) payload.stageId = values.stageId;
  if (values.ownerId !== current.ownerId) payload.ownerId = values.ownerId;
  if (values.contact.id !== current.contact.id) payload.contactId = values.contact.id;
  const dirty = Object.keys(payload).length > 0;
  useEffect(() => {
    onEditing(dirty || active !== null);
    return () => onEditing(false);
  }, [dirty, active, onEditing]);
  const validTitle = values.title.trim().length > 0;
  const validValue = values.value.trim() !== "" && Number.isFinite(Number(values.value)) && Number(values.value) >= 0;

  const reset = () => {
    setActive(null);
    setDraft({});
  };

  const textField = (field: TextField, label: string, display: string) => {
    const editable = field === "deadline" ? canEditDeadline : canEdit;
    const inputProps = {
      "aria-label": label,
      autoFocus: true,
      className: "px-2",
      value: values[field],
      disabled: update.isPending,
      onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(field, event.target.value),
    };
    const error = field === "title" && !validTitle ? t("validation.nameRequired")
      : field === "value" && !validValue ? t("validation.valueNonNegative") : null;
    return (
      <Field label={label}>
        {editable && active === field ? (
          field === "note" ? <Textarea {...inputProps} rows={3} /> : (
            <Input
              {...inputProps}
              type={field === "closeDate" || field === "deadline" ? "date" : field === "value" ? "number" : "text"}
              maxLength={field === "title" ? 200 : undefined}
              step={field === "value" ? "any" : undefined}
              min={field === "value" ? 0 : undefined}
              aria-invalid={Boolean(error)}
            />
          )
        ) : editable ? (
          <button type="button" aria-label={label} className={triggerClass} onClick={() => setActive(field)}>
            <span className={field === "title" ? "[overflow-wrap:anywhere] text-base font-semibold" : "whitespace-pre-wrap [overflow-wrap:anywhere]"}>{display}</span>
          </button>
        ) : <p className="min-h-9 whitespace-pre-wrap break-words px-2 py-1.5">{display}</p>}
        {error && <p className="text-xs text-destructive">{error}</p>}
      </Field>
    );
  };

  return (
    <section className="border-b px-5 py-5 max-md:px-4">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h1 className="text-sm font-semibold">{tDetail("details")}</h1>
        {deal.archivedAt && <ArchivedBadge />}
      </div>
      <div className="divide-y divide-border/60">
        {arranged({
          title: textField("title", t("nameLabel"), values.title || "—"),
          value: textField("value", t("valueLabel"), validValue ? formatCurrency(Number(values.value)) : "—"),
          closeDate: textField("closeDate", t("closeDateLabel"), values.closeDate ? new Date(values.closeDate).toLocaleDateString(locale, { timeZone: "UTC" }) : "—"),
          stage: <Field label={t("stageLabel")}>
          {(canMove && stages.length > 0) || canArchive ? (
            <Select value={values.stageId} disabled={update.isPending || archive.isPending}
              onValueChange={(value) => {
                if (value !== ARCHIVE_OPTION) {
                  if (canMove) change("stageId", value);
                  return;
                }
                if (!canArchive) return;
                if (needsArchiveConfirm(getDealStage(deal)?.kind)) setArchiveOpen(true);
                else archive.mutate([deal.id]);
              }}>
              <SelectTrigger aria-label={t("stageLabel")} className={triggerClass}>
                <SelectValue>
                  <StageBadge className="block max-w-full min-w-0 truncate" stageId={values.stageId} legacyStage={values.stageId === currentStageId ? deal.stage : undefined} />
                </SelectValue>
              </SelectTrigger>
              <SelectContent position="popper" align="start">
                {canMove && upperStages.map((stage) => <SelectItem key={stage.id} value={stage.id}>{stageLabel(stage)}</SelectItem>)}
                {canMove && upperStages.length > 0 && lowerStages.length > 0 && <SelectSeparator />}
                {canMove && lowerStages.map((stage) => <SelectItem key={stage.id} value={stage.id}>{stageLabel(stage)}</SelectItem>)}
                {canArchive && (
                  <>
                    {canMove && stages.length > 0 && <SelectSeparator />}
                    <SelectItem value={ARCHIVE_OPTION}><Archive size={15} aria-hidden="true" />{tArchive("moveToArchive")}</SelectItem>
                  </>
                )}
              </SelectContent>
            </Select>
          ) : <div className="px-2 py-1.5"><StageBadge stageId={deal.stageId} legacyStage={deal.stage} /></div>}
        </Field>,
          owner: <Field label={t("ownerLabel")}>
          {canEdit && users.length > 0 ? (
            <Select value={values.ownerId} onValueChange={(value) => change("ownerId", value)} disabled={update.isPending}>
              <SelectTrigger aria-label={t("ownerLabel")} className={triggerClass}>
                <SelectValue>{selectedOwner}</SelectValue>
              </SelectTrigger>
              <SelectContent position="popper" align="start">
                {users.map((user) => <SelectItem key={user.id} value={user.id}>{user.name}</SelectItem>)}
              </SelectContent>
            </Select>
          ) : (
            <div className="space-y-1 px-2 py-1.5 text-sm">
              <p className="truncate">{selectedOwner}</p>
              {canEdit && usersQuery.isPending && <p className="text-xs text-muted-foreground">{common("loading")}</p>}
              {canEdit && usersQuery.isError && (
                <button type="button" className="text-xs text-primary hover:underline" onClick={() => usersQuery.refetch()}>
                  {tDetail("retry")}
                </button>
              )}
            </div>
          )}
        </Field>,
          contact: <Field label={t("contactLabel")}>
          {canEdit ? (
            <Popover open={contactOpen} onOpenChange={(open) => { setContactOpen(open); if (!open) setSearch(""); }}>
              <PopoverTrigger asChild>
                <button type="button" aria-label={t("contactLabel")} className={triggerClass} disabled={update.isPending}>
                  <span className="truncate">{values.contact.name}</span>
                  <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
                </button>
              </PopoverTrigger>
              <PopoverContent align="start" className="w-64 max-w-[calc(100vw-2rem)] p-2">
                <Input aria-label={t("selectContact")} placeholder={t("selectContact")} value={search} onChange={(event) => setSearch(event.target.value)} />
                <div className="mt-1 max-h-56 overflow-y-auto">
                  {contacts.data?.pages.flatMap((page) => page.data).map((contact) => (
                    <Button
                      key={contact.id} type="button" variant="ghost" size="sm"
                      className="w-full justify-start"
                      onClick={() => { change("contact", contact); setContactOpen(false); setSearch(""); }}
                    >
                      <span className="truncate">{contact.name}{contact.company && ` · ${contact.company}`}</span>
                      {values.contact.id === contact.id && <Check className="ml-auto size-3.5" />}
                    </Button>
                  ))}
                  {contacts.isPending && <p className="p-2 text-xs text-muted-foreground">{common("loading")}</p>}
                  {contacts.isError && <Button size="sm" variant="ghost" onClick={() => contacts.refetch()}>{tDetail("retry")}</Button>}
                  {contacts.isSuccess && !contacts.data.pages[0]?.data.length && <p className="p-2 text-xs text-muted-foreground">{tDetail("noContacts")}</p>}
                  {contacts.hasNextPage && (
                    <Button type="button" size="sm" variant="ghost" disabled={contacts.isFetchingNextPage} onClick={() => contacts.fetchNextPage()}>
                      {tDetail("loadMore")}
                    </Button>
                  )}
                </div>
              </PopoverContent>
            </Popover>
          ) : <p className="truncate px-2 py-1.5">{values.contact.name}</p>}
        </Field>,
          master: deal.masterEnabled && <Field label={tDetail("participantMaster")}>
            <p className="truncate px-2 py-1.5">{deal.master?.name ?? "—"}</p>
          </Field>,
          deadline: textField("deadline", t("deadline"), values.deadline ? new Date(values.deadline).toLocaleDateString(locale, { timeZone: "UTC" }) : "—"),
          note: textField("note", t("noteLabel"), values.note || "—"),
          createdAt: <Field label={tDetail("createdAt")}>
            <time className="block px-2" dateTime={new Date(deal.createdAt).toISOString()}>
              {new Date(deal.createdAt).toLocaleDateString(locale, { dateStyle: "medium" })}
            </time>
          </Field>,
          updatedAt: <Field label={tDetail("updatedAt")}>
            <time className="block px-2" dateTime={new Date(deal.updatedAt).toISOString()}>
              {new Date(deal.updatedAt).toLocaleDateString(locale, { dateStyle: "medium" })}
            </time>
          </Field>,
        }, layout.fields)}
      </div>
      {(canEdit || canMove) && (active !== null || dirty) && (
        <div className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 mx-auto flex w-fit max-w-[calc(100%-1.5rem)] items-center gap-2 rounded-xl border bg-background px-3 py-2 shadow-lg">
          <Button type="button" variant="outline" size="sm" disabled={update.isPending} onClick={reset}>{common("cancel")}</Button>
          <Button
            type="button" size="sm"
            disabled={!dirty || !validTitle || !validValue || update.isPending}
            onClick={() => update.mutate(payload, { onSuccess: reset })}
          >
            {update.isPending ? tDetail("saving") : common("save")}
          </Button>
        </div>
      )}
      <ArchiveDealDialog dealTitle={deal.title} open={archiveOpen} onOpenChange={setArchiveOpen}
        onConfirm={() => {
          archive.mutate([deal.id]);
          setArchiveOpen(false);
        }} />
    </section>
  );
}
