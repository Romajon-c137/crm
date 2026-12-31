"use client";

import { arrangeCustom, useDealLayout } from "./DealLayout";
import { useState, type FormEvent } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Download, Pencil } from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMe } from "@/hooks/useAuth";
import { useApiError } from "@/hooks/useApiError";
import { fromDateOnly } from "@/lib/dateOnly";
import { dealFieldsService, dealFieldValuesKey, type DealFieldEntry, type DealFieldValue } from "@/services/deal-fields.service";

const emptySelection = "__empty";

export function DealFieldInput({field,draft,setDraft,setFile}:{
  field: Omit<DealFieldEntry,"roles"|"pipelines">;
  draft: Exclude<DealFieldValue,null>;
  setDraft:(value:Exclude<DealFieldValue,null>)=>void;
  setFile:(value:File|undefined)=>void;
}) {
  const t = useTranslations("dealFields");
  const listValues = Array.isArray(draft) ? draft : [];
  const options = (field.options ?? []).filter(option =>
    !option.archived || field.value === option.id || (Array.isArray(field.value) && field.value.includes(option.id)),
  );
  const choice = typeof draft === "string" && draft ? draft : emptySelection;
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;

  return <>
          {field.hint && <p className="text-sm text-muted-foreground">{field.hint}</p>}
          {field.type === "FILE" && (
            <div className="space-y-2">
              <Input type="file" aria-label={field.name} accept={field.extensions?.map(extension => `.${extension}`).join(",")}
                onChange={event => setFile(event.target.files?.[0])} />
              {field.fileName && <p className="break-all text-sm text-muted-foreground">{field.fileName}</p>}
            </div>
          )}
          {field.type === "LIST" && (field.multiple ? (
            <div className="space-y-2">
              {options.map(option => (
                <label key={option.id} className="flex items-center gap-2 text-sm">
                  <Checkbox checked={listValues.includes(option.id)}
                    disabled={option.archived && !listValues.includes(option.id)}
                    onCheckedChange={checked => setDraft(checked ? [...listValues, option.id] : listValues.filter(id => id !== option.id))} />
                  {option.label}{option.archived && ` (${t("archived")})`}
                </label>
              ))}
            </div>
          ) : (
            <Select value={choice} onValueChange={value => setDraft(value === emptySelection ? "" : value)}>
              <SelectTrigger className="w-full" aria-label={field.name}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={emptySelection}>{t("unset")}</SelectItem>
                {options.map(option => <SelectItem key={option.id} value={option.id}>{option.label}</SelectItem>)}
              </SelectContent>
            </Select>
          ))}
          {field.type === "BOOLEAN" && (
            <Select value={typeof draft === "boolean" ? String(draft) : emptySelection}
              onValueChange={value => setDraft(value === emptySelection ? "" : value === "true")}>
              <SelectTrigger className="w-full" aria-label={field.name}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value={emptySelection}>{t("unset")}</SelectItem>
                <SelectItem value="true">{t("yes")}</SelectItem>
                <SelectItem value="false">{t("no")}</SelectItem>
              </SelectContent>
            </Select>
          )}
          {field.type === "STRING" && <Input aria-label={field.name} maxLength={1000} value={String(draft)} onChange={e => setDraft(e.target.value)} />}
          {field.type === "NUMBER" && <Input aria-label={field.name} type="number"
            step={10 ** -(field.precision ?? 2)} min={field.min} max={field.max}
            value={String(draft)} onChange={e => setDraft(e.target.value)} />}
          {field.type === "DATE" && <Input aria-label={field.name} type="date" value={String(draft)} onChange={e => setDraft(e.target.value)} />}
          {field.type === "DATETIME" && (
            <div className="space-y-1">
              <Input aria-label={field.name} type="datetime-local" value={String(draft)} onChange={e => setDraft(e.target.value)} />
              <p className="text-xs text-muted-foreground">{t("timezone", { timezone })}</p>
            </div>
          )}
  </>;
}

function FieldValueEditor({ dealId, field, close }: { dealId: string; field: DealFieldEntry; close: () => void }) {
  const t = useTranslations("dealFields");
  const errorText = useApiError();
  const client = useQueryClient();
  const [draft, setDraft] = useState(() => field.type === "DATETIME" && typeof field.value === "string"
    ? format(new Date(field.value), "yyyy-MM-dd'T'HH:mm")
    : field.value ?? "");
  const [file, setFile] = useState<File>();
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: (value: DealFieldValue | File) => dealFieldsService.save(dealId, field.id, value),
    onSuccess: async () => {
      await client.invalidateQueries({ queryKey: [...dealFieldValuesKey, dealId] });
      close();
    },
    onError: cause => setError(errorText(cause, t("saveError"))),
  });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError("");
    if (field.type === "FILE") {
      if (!file) return;
      if (file.size > (field.maxBytes ?? Infinity)) {
        setError(t("fileTooLarge"));
        return;
      }
      save.mutate(file);
      return;
    }
    let value: DealFieldValue = draft === "" || (Array.isArray(draft) && draft.length === 0) ? null : draft;
    if (field.type === "NUMBER" && typeof value === "string") value = Number(value);
    if (field.type === "DATETIME" && typeof value === "string") {
      const parsed = new Date(value);
      if (!Number.isFinite(parsed.getTime()) || format(parsed, "yyyy-MM-dd'T'HH:mm") !== value) {
        setError(t("invalidDateTime"));
        return;
      }
      value = parsed.toISOString();
    }
    save.mutate(value);
  };
  return (
    <Dialog open onOpenChange={open => { if (!open && !save.isPending) close(); }}>
      <DialogContent>
        <DialogHeader><DialogTitle>{field.name}</DialogTitle></DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          <DealFieldInput field={field} draft={draft} setDraft={setDraft} setFile={setFile} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            {field.type === "FILE" && field.fileName && (
              <Button type="button" variant="outline" disabled={save.isPending} onClick={() => save.mutate(null)}>{t("remove")}</Button>
            )}
            <Button type="button" variant="outline" disabled={save.isPending} onClick={close}>{t("cancel")}</Button>
            <Button type="submit" disabled={save.isPending || (field.type === "FILE" && !file)}>{t("save")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DealCustomFields({ dealId, stageId, canEdit }: { dealId: string; stageId: string | null; canEdit: boolean }) {
  const t = useTranslations("dealFields");
  const locale = useLocale();
  const errorText = useApiError();
  const [editingId, setEditingId] = useState<string>();
  const [showHidden, setShowHidden] = useState(false);
  const { data: me } = useMe();
  const query = useQuery({
    queryKey: [...dealFieldValuesKey, dealId, stageId, me?.id, me?.role],
    enabled: Boolean(me),
    queryFn: () => dealFieldsService.list(dealId),
  });
  const download = useMutation({
    mutationFn: ({ id, fileName }: { id: string; fileName: string }) => dealFieldsService.download(dealId, id, fileName),
    onError: cause => toast.error(errorText(cause, t("downloadError"))),
  });
  const {layout}=useDealLayout();
  const fields = arrangeCustom(query.data ?? [],layout.custom);
  const isHidden = (field: DealFieldEntry) => !field.showEmpty && field.value === null && !field.fileName;
  const visible = fields.filter(field => (canEdit && showHidden) || !isHidden(field));
  const hasHidden = canEdit && fields.some(isHidden);
  const editing = fields.find(field => field.id === editingId);
  if (query.isError) return <p role="alert" className="border-b px-5 py-3 text-sm text-destructive">{t("loadError")}</p>;
  if (!visible.length && !hasHidden) return null;

  function display(field: DealFieldEntry) {
    const value = field.value;
    if (value === null) return "—";
    if (typeof value === "boolean") return t(value ? "yes" : "no");
    if (typeof value === "number") return new Intl.NumberFormat(locale, { maximumFractionDigits: 8 }).format(value);
    if (field.type === "LIST") {
      const selected = Array.isArray(value) ? value : [value];
      return selected.map(id => field.options?.find(option => option.id === id)?.label ?? t("unavailableOption")).join(", ");
    }
    if (field.type === "DATE" && typeof value === "string") {
      const date = fromDateOnly(value);
      return date ? new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(date) : value;
    }
    if (field.type === "DATETIME" && typeof value === "string") {
      return new Intl.DateTimeFormat(locale, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" }).format(new Date(value));
    }
    return value;
  }

  return (
    <section className="space-y-2 border-b border-border px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-medium uppercase text-muted-foreground">{t("title")}</h2>
        {hasHidden && <Button size="sm" variant="ghost" onClick={() => setShowHidden(value => !value)}>{t(showHidden ? "hideEmpty" : "showHidden")}</Button>}
      </div>
      <dl>
        {visible.map(field => (
          <div className="flex min-h-9 items-center gap-2 border-b border-border/60 last:border-0" key={field.id}>
            <dt className="min-w-0 flex-1 break-words text-sm text-muted-foreground" title={field.hint || undefined}>{field.name}</dt>
            <dd className="flex min-w-0 flex-1 items-center justify-end gap-1 break-all text-right text-sm">
              {field.fileName ? (
                <Button size="sm" variant="ghost" className="min-w-0" disabled={download.isPending}
                  onClick={() => download.mutate({ id: field.id, fileName: field.fileName! })}>
                  <Download /><span className="truncate">{field.fileName}</span>
                </Button>
              ) : <span className="min-w-0">{display(field)}</span>}
              {canEdit && <Button size="icon" variant="ghost" aria-label={t("editNamed", { name: field.name })} onClick={() => setEditingId(field.id)}><Pencil /></Button>}
            </dd>
          </div>
        ))}
      </dl>
      {editing && canEdit && <FieldValueEditor field={editing} dealId={dealId} close={() => setEditingId(undefined)} />}
    </section>
  );
}
