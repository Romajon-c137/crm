import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ChevronDown, MoreHorizontal } from "lucide-react";
import { Link, useRouter } from "@/i18n/navigation";
import { DetailField, detailFieldTriggerClass } from "@/components/detail-field";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { StageBadge } from "@/components/ui/StageBadge";
import { ArchivedBadge } from "@/components/ui/ArchivedBadge";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent,
  AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { useDeleteContact, useUpdateContact } from "@/hooks/useContacts";
import { useGetUsers } from "@/hooks/useUsers";
import { useClientCall } from "@/hooks/useClientCall";
import { buildWhatsAppHref } from "@/lib/dealQuickActions";
import { isDealArchived } from "@/lib/dealArchive";
import { useMoney } from "@/hooks/useCompany";
import { getInitials } from "@/lib/helper";
import { cn } from "@/lib/utils";
import { ContactChannelConst, ContactTagConst, type GetContactResType, type UpdateContactBodyType } from "@/lib/validations/contacts.scheme";
import { buildContactFormSchema } from "./ContactForm";

const textFields = ["name", "phone", "email", "company", "position", "city", "address", "bin", "legalAddress", "bankAccount", "bik"] as const;
type TextField = typeof textFields[number];
const EMPTY_CHANNEL = "__empty__";

export function ContactInfoPanel({ contact, className }: { contact: GetContactResType; className?: string }) {
  const formatCurrency = useMoney();
  const t = useTranslations("contacts.infoPanel");
  const form = useTranslations("contacts.form");
  const detail = useTranslations("contacts.detail");
  const common = useTranslations("common");
  const channels = useTranslations("contacts.channels");
  const validation = useTranslations("contacts.form.validation");
  const locale = useLocale();
  const router = useRouter();
  const update = useUpdateContact();
  const deleteContact = useDeleteContact();
  const users = useGetUsers();
  const [active, setActive] = useState<TextField | null>(null);
  const [draft, setDraft] = useState<UpdateContactBodyType>({});
  const [deleteOpen, setDeleteOpen] = useState(false);
  const canEdit = contact.canEdit === true;
  const values = { ...contact, ...draft };
  const requestCall = useClientCall(contact.phone);
  const whatsApp = buildWhatsAppHref(contact.phone);
  const ownerName = users.data?.find((user) => user.id === values.ownerId)?.name ?? "—";
  const payload = { ...draft };
  for (const field of textFields) {
    const value = draft[field];
    if (value === undefined) continue;
    const trimmed = value?.trim() ?? "";
    if (trimmed === (contact[field] ?? "")) delete payload[field];
    else if (field === "name") payload.name = trimmed;
    else payload[field] = trimmed || null;
  }
  if (payload.ownerId === contact.ownerId) delete payload.ownerId;
  if (payload.channel === contact.channel) delete payload.channel;
  if (payload.tags?.length === (contact.tags ?? []).length && payload.tags.every((tag) => contact.tags?.includes(tag))) {
    delete payload.tags;
  }
  const dirty = Object.keys(payload).length > 0;
  const { ownerId: _ownerId, ...changedFields } = payload;
  void _ownerId;
  const parsed = buildContactFormSchema(validation).partial().safeParse({
    ...changedFields,
    ...(payload.phone === null && { phone: "" }),
  });
  const reset = () => {
    setActive(null);
    setDraft({});
  };
  const change = <K extends keyof UpdateContactBodyType>(field: K, value: UpdateContactBodyType[K]) =>
    setDraft((previous) => ({ ...previous, [field]: value }));

  const renderTextField = (field: TextField) => {
    const label = form(`${field}Label`);
    const error = parsed.success ? undefined : parsed.error.issues.find((issue) => issue.path[0] === field);
    return (
      <DetailField key={field} label={label}>
        {canEdit && active === field ? (
          <Input
            aria-label={label}
            aria-invalid={!!error}
            autoFocus
            className="px-2"
            disabled={update.isPending}
            type={field === "phone" ? "tel" : field === "email" ? "email" : "text"}
            value={values[field] ?? ""}
            onChange={(event) => change(field, event.target.value)}
          />
        ) : canEdit ? (
          <button
            type="button"
            aria-label={label}
            className={detailFieldTriggerClass}
            disabled={update.isPending}
            onClick={() => setActive(field)}
          >
            <span className={cn("[overflow-wrap:anywhere]", field === "name" && "text-base font-semibold")}>{values[field] || "—"}</span>
          </button>
        ) : <p className="min-h-9 px-2 py-1.5 [overflow-wrap:anywhere]">{values[field] || "—"}</p>}
        {error && <p className="px-2 text-xs text-destructive">{error.message}</p>}
      </DetailField>
    );
  };

  return (
    <div className={cn("flex w-[45%] min-w-[320px] max-w-[600px] shrink-0 flex-col overflow-y-auto border-r bg-background pb-20 max-md:w-full max-md:min-w-0 max-md:max-w-none max-md:border-r-0", className)}>
      <section className="border-b px-5 py-5 max-md:px-4">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {contact.avatarUrl && (
              <Avatar className="size-10 shrink-0">
                <AvatarImage src={contact.avatarUrl} alt="" referrerPolicy="no-referrer" />
                <AvatarFallback>{getInitials(contact.name)}</AvatarFallback>
              </Avatar>
            )}
            <h1 className="text-sm font-semibold">{t("contactInfoHeading")}</h1>
          </div>
          {contact.canDelete && <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" className="size-8" aria-label={detail("actions")}>
                <MoreHorizontal />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem variant="destructive" onClick={() => setDeleteOpen(true)}>
                {t("deleteContact")}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>}
        </div>
        <div className="divide-y divide-border/60">
          {textFields.slice(0, 7).map(renderTextField)}
          <DetailField label={detail("owner")}>
            {canEdit && users.data?.length ? (
              <Select value={values.ownerId} onValueChange={(id) => change("ownerId", id)} disabled={update.isPending}>
                <SelectTrigger className={detailFieldTriggerClass} aria-label={detail("owner")}>
                  <SelectValue>{ownerName}</SelectValue>
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  {users.data.map((user) => <SelectItem key={user.id} value={user.id}>{user.name}</SelectItem>)}
                </SelectContent>
              </Select>
            ) : <div className="px-2 py-1.5">
              <p>{ownerName}</p>
              {canEdit && users.isError && <Button type="button" variant="link" size="sm" onClick={() => users.refetch()}>{detail("retry")}</Button>}
            </div>}
          </DetailField>
          <DetailField label={form("channelLabel")}>
            {canEdit ? (
              <Select value={values.channel ?? EMPTY_CHANNEL} onValueChange={(value) => change("channel", value === EMPTY_CHANNEL ? null : value)} disabled={update.isPending}>
                <SelectTrigger className={detailFieldTriggerClass} aria-label={form("channelLabel")}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper" align="start">
                  <SelectItem value={EMPTY_CHANNEL}>—</SelectItem>
                  {Object.values(ContactChannelConst).map((channel) => <SelectItem key={channel} value={channel}>{channels(channel)}</SelectItem>)}
                </SelectContent>
              </Select>
            ) : <p className="px-2 py-1.5">{values.channel && channels.has(values.channel) ? channels(values.channel) : "—"}</p>}
          </DetailField>
          <DetailField label={form("tagsLabel")}>
            {canEdit ? (
              <Popover>
                <PopoverTrigger asChild>
                  <button type="button" aria-label={form("tagsLabel")} className={detailFieldTriggerClass} disabled={update.isPending}>
                    <span className="truncate">{values.tags?.join(", ") || "—"}</span>
                    <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
                  </button>
                </PopoverTrigger>
                <PopoverContent align="start" className="w-52 space-y-2 p-3">
                  {Object.values(ContactTagConst).map((tag) => {
                    const tags = values.tags ?? [];
                    return <label key={tag} className="flex items-center gap-2 text-sm">
                      <Checkbox checked={tags.includes(tag)} onCheckedChange={(checked) => change("tags", checked ? [...tags, tag] : tags.filter((item) => item !== tag))} />
                      {tag}
                    </label>;
                  })}
                </PopoverContent>
              </Popover>
            ) : <p className="px-2 py-1.5">{values.tags?.join(", ") || "—"}</p>}
          </DetailField>
        </div>
        <details open={textFields.slice(7).some((field) => !!contact[field]) || undefined} className="mt-2 border-t pt-2">
          <summary className="cursor-pointer py-1.5 text-sm font-medium">{form("requisitesHeading")}</summary>
          <div className="divide-y divide-border/60">{textFields.slice(7).map(renderTextField)}</div>
        </details>
        <div className="mt-2 border-t pt-2">
          <DetailField label={t("infoCreatedAt")}>
            <time className="block px-2" dateTime={new Date(contact.createdAt).toISOString()}>
              {new Date(contact.createdAt).toLocaleDateString(locale, { dateStyle: "medium" })}
            </time>
          </DetailField>
          <DetailField label={detail("updatedAt")}>
            <time className="block px-2" dateTime={new Date(contact.updatedAt).toISOString()}>
              {new Date(contact.updatedAt).toLocaleDateString(locale, { dateStyle: "medium" })}
            </time>
          </DetailField>
        </div>
        {(requestCall || whatsApp || contact.email) && (
          <div className="mt-3 flex flex-wrap gap-2">
            {requestCall && <Button variant="outline" size="sm" asChild><button type="button" onClick={requestCall}>{detail("call")}</button></Button>}
            {whatsApp && <Button variant="outline" size="sm" asChild><a href={whatsApp} target="_blank" rel="noopener noreferrer">WhatsApp</a></Button>}
            {contact.email && <Button variant="outline" size="sm" asChild><a href={`mailto:${contact.email}`}>{form("emailLabel")}</a></Button>}
          </div>
        )}
      </section>
      <section className="px-5 py-4 max-md:px-4">
        <h2 className="mb-2 text-sm font-semibold">{t("relatedDeals")}</h2>
        <p className="mb-3 text-xs text-muted-foreground">
          {t("statDeals")} {contact.deals.length} · {formatCurrency(contact.deals.reduce((sum, deal) => sum + deal.value, 0))}
        </p>
        <div className="space-y-2">
          {contact.deals.map((deal) => (
            <Link key={deal.id} href={`/pipeline/${deal.id}`} className="flex flex-wrap items-center gap-2 rounded-lg border px-2.5 py-2 text-sm hover:bg-muted">
              <span className="min-w-0 flex-1 break-words font-medium">{deal.title}</span>
              {isDealArchived(deal) && <ArchivedBadge />}
              <StageBadge stageId={deal.stageId} legacyStage={deal.stage} />
              <span className="shrink-0 text-xs">{formatCurrency(deal.value)}</span>
            </Link>
          ))}
        </div>
      </section>
      {canEdit && (active !== null || dirty) && (
        <div className="fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-40 mx-auto flex w-fit items-center gap-2 rounded-xl border bg-background px-3 py-2 shadow-lg">
          <Button type="button" variant="outline" size="sm" disabled={update.isPending} onClick={reset}>{common("cancel")}</Button>
          <Button type="button" size="sm" disabled={!dirty || !parsed.success || update.isPending}
            onClick={() => update.mutate({ id: contact.id, data: payload }, { onSuccess: reset })}>
            {update.isPending ? common("saving") : common("save")}
          </Button>
        </div>
      )}
      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("deleteConfirmTitle")}</AlertDialogTitle>
            <AlertDialogDescription>{t.rich("deleteConfirmDescription", { name: contact.name, b: (chunks) => <strong>{chunks}</strong> })}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{common("cancel")}</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => deleteContact.mutate(contact.id, { onSuccess: () => router.push("/contacts") })}>
              {t("deleteContact")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
