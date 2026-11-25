import { useState, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import { Check, ChevronsUpDown, Pencil } from "lucide-react";
import { useDebounceValue } from "usehooks-ts";
import { EmployeeAvatarImage } from "@/components/employee-avatar-image";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger } from "@/components/ui/select";
import { StageBadge } from "@/components/ui/StageBadge";
import { PaymentStatusBadge } from "@/components/ui/PaymentStatusBadge";
import { ArchivedBadge } from "@/components/ui/ArchivedBadge";
import { useGetContacts } from "@/hooks/useContacts";
import { useUpdateDealCard } from "@/hooks/useDeals";
import { usePipelineStages, useStageLabel } from "@/hooks/usePipelineStages";
import { useGetUsers } from "@/hooks/useUsers";
import { useMe } from "@/hooks/useAuth";
import { formatCurrency, getInitials } from "@/lib/helper";
import type { UpdateDealCardBody } from "@/lib/validations/deals.schema";
import type { DealDetail } from "./types";

const dateValue = (date?: string | Date | null) => date ? new Date(date).toISOString().slice(0, 10) : "";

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
  isPaid: boolean;
  contact: ContactChoice;
};

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="min-w-0 space-y-1">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      {children}
    </div>
  );
}

const triggerClass = "flex min-h-9 w-full min-w-0 items-center justify-between gap-2 rounded-md border border-transparent px-2 py-1.5 text-left text-sm hover:border-border hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring";

export function DealFields({ deal }: { deal: DealDetail }) {
  const t = useTranslations("pipeline.form");
  const tDetail = useTranslations("pipeline.card");
  const common = useTranslations("common");
  const payment = useTranslations("pipeline.paymentStatus");
  const locale = useLocale();
  const update = useUpdateDealCard(deal.id);
  const { stages, getDealStage } = usePipelineStages(undefined, deal.stageId ?? undefined);
  const stageLabel = useStageLabel();
  const { data: me } = useMe();
  const { data: users = [] } = useGetUsers();
  const canEdit = deal.canEdit === true;
  const canMove = deal.canMove === true;
  const canEditDeadline = canEdit && (!me?.dealCardDeadlineEnabled || me.id === deal.ownerId || me.id === deal.master?.id);
  const canEditPayment = canEdit && (me?.role === "ADMIN" || me?.role === "MANAGER");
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
    isPaid: deal.isPaid,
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
  if (values.isPaid !== current.isPaid && canEditPayment) payload.isPaid = values.isPaid;
  const dirty = Object.keys(payload).length > 0;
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
            <span className={field === "title" ? "[overflow-wrap:anywhere] text-xl font-semibold" : "whitespace-pre-wrap [overflow-wrap:anywhere]"}>{display}</span>
            <Pencil className="size-3.5 shrink-0 text-muted-foreground" />
          </button>
        ) : <p className="min-h-9 whitespace-pre-wrap break-words py-1.5 text-sm">{display}</p>}
        {error && <p className="text-xs text-destructive">{error}</p>}
      </Field>
    );
  };

  return (
    <section className="space-y-4 border-b px-5 py-5 max-md:px-4">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-sm font-semibold">{tDetail("details")}</h1>
        {deal.archivedAt && <ArchivedBadge />}
      </div>
      {textField("title", t("nameLabel"), values.title || "—")}
      <div className="grid grid-cols-2 gap-x-4 gap-y-4">
        {textField("value", t("valueLabel"), validValue ? formatCurrency(Number(values.value)) : "—")}
        {textField("closeDate", t("closeDateLabel"), values.closeDate ? new Date(values.closeDate).toLocaleDateString(locale, { timeZone: "UTC" }) : "—")}

        <Field label={t("stageLabel")}>
          {canMove && stages.length > 0 ? (
            <Select value={values.stageId} onValueChange={(value) => change("stageId", value)} disabled={update.isPending}>
              <SelectTrigger aria-label={t("stageLabel")} className={triggerClass}>
                <StageBadge className="block max-w-full min-w-0 truncate" stageId={values.stageId} legacyStage={values.stageId === currentStageId ? deal.stage : undefined} />
              </SelectTrigger>
              <SelectContent>
                {stages.map((stage) => <SelectItem key={stage.id} value={stage.id}>{stageLabel(stage)}</SelectItem>)}
              </SelectContent>
            </Select>
          ) : <StageBadge stageId={deal.stageId} legacyStage={deal.stage} />}
        </Field>

        <Field label={tDetail("payment")}>
          {canEditPayment ? (
            <Select value={String(values.isPaid)} onValueChange={(value) => change("isPaid", value === "true")} disabled={update.isPending}>
              <SelectTrigger aria-label={tDetail("payment")} className={triggerClass}><PaymentStatusBadge isPaid={values.isPaid} /></SelectTrigger>
              <SelectContent>
                <SelectItem value="true">{payment("paid")}</SelectItem>
                <SelectItem value="false">{payment("unpaid")}</SelectItem>
              </SelectContent>
            </Select>
          ) : <PaymentStatusBadge isPaid={deal.isPaid} />}
        </Field>

        <Field label={t("ownerLabel")}>
          {canEdit && users.length > 0 ? (
            <Select value={values.ownerId} onValueChange={(value) => change("ownerId", value)} disabled={update.isPending}>
              <SelectTrigger aria-label={t("ownerLabel")} className={triggerClass}><span className="flex min-w-0 items-center gap-2">
                <Avatar className="size-5 shrink-0">
                  <EmployeeAvatarImage userId={values.ownerId} />
                  <AvatarFallback className="text-[9px]">{getInitials(selectedOwner)}</AvatarFallback>
                </Avatar>
                <span className="truncate">{selectedOwner}</span>
              </span></SelectTrigger>
              <SelectContent>
                {users.map((user) => <SelectItem key={user.id} value={user.id}>{user.name}</SelectItem>)}
              </SelectContent>
            </Select>
          ) : <p className="truncate py-1.5 text-sm">{selectedOwner}</p>}
        </Field>

        <Field label={t("contactLabel")}>
          {canEdit ? (
            <Popover open={contactOpen} onOpenChange={(open) => { setContactOpen(open); if (!open) setSearch(""); }}>
              <PopoverTrigger asChild>
                <button type="button" aria-label={t("contactLabel")} className={triggerClass} disabled={update.isPending}>
                  <span className="truncate">{values.contact.name}</span>
                  <ChevronsUpDown className="size-3.5 shrink-0 text-muted-foreground" />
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
          ) : <p className="truncate py-1.5 text-sm">{values.contact.name}</p>}
        </Field>
      </div>

      {deal.masterEnabled && (
        <Field label={tDetail("participantMaster")}>
          <p className="py-1.5 text-sm">{deal.master?.name ?? "—"}</p>
        </Field>
      )}
      {textField("deadline", t("deadline"), values.deadline ? new Date(values.deadline).toLocaleDateString(locale, { timeZone: "UTC" }) : "—")}
      {textField("note", t("noteLabel"), values.note || "—")}
      <div className="grid grid-cols-2 gap-4 border-t pt-3 text-xs text-muted-foreground">
        {(["createdAt", "updatedAt"] as const).map((field) => (
          <div key={field} className="space-y-1">
            <p>{tDetail(field)}</p>
            <time dateTime={new Date(deal[field]).toISOString()}>
              {new Date(deal[field]).toLocaleDateString(locale, { dateStyle: "medium" })}
            </time>
          </div>
        ))}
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
    </section>
  );
}
