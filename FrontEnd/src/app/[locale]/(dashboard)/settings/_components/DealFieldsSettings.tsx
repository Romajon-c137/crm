"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useApiError } from "@/hooks/useApiError";
import { usePipelines } from "@/hooks/usePipelines";
import { usersService } from "@/services/users.service";
import { creationKey } from "@/services/deal-creation";
import { dealFieldsService, dealFieldValuesKey, fieldSettingsKey, fieldTypes, type DealField, type DealFieldSettings } from "@/services/deal-fields.service";

const emptyField: DealFieldSettings = {
  name: "", type: "STRING", hint: "", order: 0, roles: [], pipelines: [], showEmpty: true, archived: false,
};
const megabyte = 1024 * 1024;

type Choice = { id: string; name: string };

function ScopePicker({ label, all, selectedLabel, choices, selected, onChange, restricted, setRestricted }: {
  label: string;
  all: string;
  selectedLabel: string;
  choices: Choice[];
  selected: string[];
  onChange: (ids: string[]) => void;
  restricted: boolean;
  setRestricted: (restricted: boolean) => void;
}) {
  return (
    <fieldset className="space-y-2 rounded-md border p-3">
      <legend className="px-1 text-sm font-medium">{label}</legend>
      <Select value={restricted ? "selected" : "all"} onValueChange={(value) => setRestricted(value === "selected")}>
        <SelectTrigger aria-label={label}><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="all">{all}</SelectItem>
          <SelectItem value="selected">{selectedLabel}</SelectItem>
        </SelectContent>
      </Select>
      {restricted && choices.map(choice => (
        <label className="flex items-center gap-2 text-sm" key={choice.id}>
          <Checkbox checked={selected.includes(choice.id)} onCheckedChange={checked => onChange(
            checked ? [...selected, choice.id] : selected.filter(id => id !== choice.id),
          )} />
          {choice.name}
        </label>
      ))}
    </fieldset>
  );
}

function FieldEditor({ seed, field, pipelines, roles, close }: { seed?:DealFieldSettings; field?: DealField; pipelines: Choice[]; roles: Choice[]; close: () => void }) {
  const t = useTranslations("dealFields");
  const errorText = useApiError();
  const client = useQueryClient();
  const [draft, setDraft] = useState<DealFieldSettings>(field ?? seed ?? emptyField);
  const [restrictRoles, setRestrictRoles] = useState(Boolean(draft.roles.length));
  const [restrictPipelines, setRestrictPipelines] = useState(Boolean(draft.pipelines.length));
  const [extensions, setExtensions] = useState(draft.extensions?.join(", ") ?? "");
  const [maxFileMb, setMaxFileMb] = useState(String((draft.maxBytes ?? 10 * megabyte) / megabyte));
  const [error, setError] = useState("");
  const save = useMutation({
    mutationFn: (settings: DealFieldSettings) => dealFieldsService.saveSettings(settings, field?.id),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: fieldSettingsKey });
      void client.invalidateQueries({ queryKey: creationKey });
      void client.invalidateQueries({ queryKey: dealFieldValuesKey });
      close();
    },
    onError: cause => setError(errorText(cause, t("saveError"))),
  });
  const change = (patch: Partial<DealFieldSettings>) => setDraft(current => ({ ...current, ...patch }));
  const options = draft.options ?? [];
  const updateOption = (id: string, patch: Partial<NonNullable<DealFieldSettings["options"]>[number]>) =>
    change({ options: options.map(option => option.id === id ? { ...option, ...patch } : option) });
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const selectedRoles = restrictRoles ? draft.roles.filter(id => roles.some(role => role.id === id)) : [];
    const selectedPipelines = restrictPipelines ? draft.pipelines.filter(id => pipelines.some(pipeline => pipeline.id === id)) : [];
    if (!draft.name.trim() || (restrictRoles && !selectedRoles.length) || (restrictPipelines && !selectedPipelines.length)
      || (draft.type === "LIST" && !options.length)
      || (draft.min !== undefined && draft.max !== undefined && draft.min > draft.max)) {
      setError(t("invalidSettings"));
      return;
    }
    setError("");
    save.mutate({
      ...draft,
      roles: selectedRoles,
      pipelines: selectedPipelines,
      ...(draft.type === "FILE" && {
        extensions: [...new Set(extensions.toLowerCase().split(/[ ,]+/).map(value => value.replace(/^\./, "")).filter(Boolean))],
        maxBytes: Math.round(Number(maxFileMb) * megabyte),
      }),
    });
  };

  return (
    <Dialog open onOpenChange={open => { if (!open && !save.isPending) close(); }}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogHeader><DialogTitle>{field ? t("editField") : t("create")}</DialogTitle></DialogHeader>
        <form className="space-y-4" onSubmit={submit}>
          <label className="block space-y-1 text-sm">
            <span>{t("name")}</span>
            <Input required maxLength={100} value={draft.name} onChange={e => change({ name: e.target.value })} />
          </label>
          <div className="space-y-1 text-sm">
            {t("type")}
            <Select disabled={Boolean(field)} value={draft.type} onValueChange={value => change({ type: value as DealFieldSettings["type"] })}>
              <SelectTrigger className="w-full" aria-label={t("type")}><SelectValue /></SelectTrigger>
              <SelectContent>{fieldTypes.map(type => <SelectItem key={type} value={type}>{t(type)}</SelectItem>)}</SelectContent>
            </Select>
          </div>
          <label className="block space-y-1 text-sm">
            <span>{t("hint")}</span>
            <Input maxLength={300} value={draft.hint} onChange={e => change({ hint: e.target.value })} />
          </label>
          <label className="block space-y-1 text-sm">
            <span>{t("order")}</span>
            <Input type="number" required min={0} max={9999} value={draft.order} onChange={e => change({ order: e.target.valueAsNumber })} />
          </label>
          <ScopePicker label={t("visibility")} all={t("allPipelines")} selectedLabel={t("selectedPipelines")}
            choices={pipelines} selected={draft.pipelines} onChange={pipelines => change({ pipelines })}
            restricted={restrictPipelines} setRestricted={setRestrictPipelines} />
          <ScopePicker label={t("access")} all={t("allRoles")} selectedLabel={t("selectedRoles")}
            choices={roles} selected={draft.roles} onChange={roles => change({ roles })}
            restricted={restrictRoles} setRestricted={setRestrictRoles} />
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={draft.showEmpty} onCheckedChange={value => change({ showEmpty: value === true })} />
            {t("showEmpty")}
          </label>
          {draft.type === "LIST" && (
            <fieldset className="space-y-2 rounded-md border p-3">
              <legend className="px-1 text-sm font-medium">{t("options")}</legend>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox disabled={Boolean(field)} checked={draft.multiple ?? false} onCheckedChange={value => change({ multiple: value === true })} />
                {t("multiple")}
              </label>
              {options.map((option, index) => (
                <div className="flex items-center gap-2" key={option.id}>
                  <Input required maxLength={100} aria-label={t("option", { number: index + 1 })}
                    value={option.label} onChange={e => updateOption(option.id, { label: e.target.value })} />
                  {field?.options?.some(item => item.id === option.id) ? (
                    <Button type="button" variant="ghost" size="sm" onClick={() => updateOption(option.id, { archived: !option.archived })}>
                      {t(option.archived ? "restore" : "archive")}
                    </Button>
                  ) : (
                    <Button type="button" variant="ghost" size="sm" onClick={() => change({ options: options.filter(item => item.id !== option.id) })}>
                      {t("remove")}
                    </Button>
                  )}
                </div>
              ))}
              <Button type="button" variant="outline" size="sm" disabled={options.length >= 100}
                onClick={() => change({ options: [...options, { id: crypto.randomUUID(), label: "", archived: false }] })}>
                <Plus />{t("addOption")}
              </Button>
            </fieldset>
          )}
          {draft.type === "NUMBER" && (
            <div className="grid grid-cols-3 gap-2">
              <label className="space-y-1 text-sm">{t("min")}
                <Input type="number" step="any" value={draft.min ?? ""} onChange={e => change({ min: e.target.value ? e.target.valueAsNumber : undefined })} />
              </label>
              <label className="space-y-1 text-sm">{t("max")}
                <Input type="number" step="any" value={draft.max ?? ""} onChange={e => change({ max: e.target.value ? e.target.valueAsNumber : undefined })} />
              </label>
              <label className="space-y-1 text-sm">{t("precision")}
                <Input type="number" required min={0} max={8} value={draft.precision ?? 2} onChange={e => change({ precision: e.target.valueAsNumber })} />
              </label>
            </div>
          )}
          {draft.type === "FILE" && (
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-sm">{t("extensions")}
                <Input placeholder="pdf, jpg, png" value={extensions} onChange={e => setExtensions(e.target.value)} />
              </label>
              <label className="space-y-1 text-sm">{t("fileSize")}
                <Input type="number" required min={0.1} max={10} step="any" value={maxFileMb} onChange={e => setMaxFileMb(e.target.value)} />
              </label>
            </div>
          )}
          {field && (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={draft.archived} onCheckedChange={value => change({ archived: value === true })} />
              {t("archived")}
            </label>
          )}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close} disabled={save.isPending}>{t("cancel")}</Button>
            <Button type="submit" disabled={save.isPending}>{t("save")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function DealFieldsSettings({ tenantId }: { tenantId: string }) {
  const t = useTranslations("dealFields");
  const fields = useQuery({ queryKey: [...fieldSettingsKey, tenantId], queryFn: dealFieldsService.settings });
  const pipelines = usePipelines();
  const roles = useQuery({ queryKey: ["deal-field-roles", tenantId], queryFn: usersService.getRoles });
  const opt=useTranslations("workspaceOptions");
  const [seed,setSeed]=useState<DealFieldSettings>();
  const [editor, setEditor] = useState<DealField | "create" | null>(null);
  const ready = fields.isSuccess && pipelines.isSuccess && roles.isSuccess;

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">

        {(["source","loss"] as const).map(k=><Button key={k} variant="outline" disabled={!ready} onClick={()=>{setSeed({...emptyField,name:opt(k),type:"LIST",multiple:false,options:opt(k==="source"?"sources":"losses").split(",").map(label=>({label,id:crypto.randomUUID(),archived:false}))});setEditor("create")}}>{opt(k)}</Button>)}
        <Button onClick={() => {setSeed(undefined);setEditor("create")}} disabled={!ready}><Plus />{t("create")}</Button>
      </div>
      {(fields.isError || pipelines.isError || roles.isError) && <p role="alert" className="text-sm text-destructive">{t("loadError")}</p>}
      {fields.isPending && <p className="text-sm text-muted-foreground">{t("loading")}</p>}
      {fields.isSuccess && !fields.data.length && <p className="text-sm text-muted-foreground">{t("empty")}</p>}
      {Boolean(fields.data?.length) && (
        <div className="overflow-x-auto border-t">
          <table className="w-full text-left text-sm">
            <thead className="bg-muted/50 text-muted-foreground">
              <tr><th className="p-3">{t("name")}</th><th className="p-3">{t("type")}</th><th className="p-3">{t("visibility")}</th><th className="p-3"><span className="sr-only">{t("edit")}</span></th></tr>
            </thead>
            <tbody>
              {fields.data?.map(field => (
                <tr className="border-t" key={field.id}>
                  <td className="p-3 font-medium">{field.name}</td>
                  <td className="p-3">{t(field.type)}</td>
                  <td className="p-3">{field.archived ? t("archived") : field.pipelines.length
                    ? field.pipelines.map(id => pipelines.data?.find(pipeline => pipeline.id === id)?.name ?? t("unavailablePipeline")).join(", ")
                    : t("allPipelines")}
                    {!field.archived && field.roles.length > 0 && <p className="text-xs text-muted-foreground">{t("selectedRoles")}</p>}
                  </td>
                  <td className="p-3 text-right"><Button size="sm" variant="ghost" disabled={!ready} onClick={() => setEditor(field)}><Pencil />{t("edit")}</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {editor && <FieldEditor seed={seed} field={editor === "create" ? undefined : editor} pipelines={pipelines.data ?? []} roles={roles.data ?? []} close={() => setEditor(null)} />}
    </section>
  );
}
