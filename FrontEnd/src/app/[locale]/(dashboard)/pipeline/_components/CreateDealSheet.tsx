"use client";

import { useState, type FormEvent } from "react";
import { useTranslations } from "next-intl";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronDown, X } from "lucide-react";
import { useDebounceValue } from "usehooks-ts";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useCreateContact, useGetContacts } from "@/hooks/useContacts";
import { useCreateDeal } from "@/hooks/useDeals";
import { usePipelineStages } from "@/hooks/usePipelineStages";
import { useGetUsers } from "@/hooks/useUsers";
import { useAbility } from "@/hooks/useAbility";
import { useMe } from "@/hooks/useAuth";
import {
  creationKey,
  creationService,
  type StandardField,
} from "@/services/deal-creation";
import {
  dealFieldsService,
  dealFieldValuesKey,
  type DealFieldValue,
} from "@/services/deal-fields.service";
import { DealFieldInput } from "./DealCustomFields";

type Client = { id: string; name: string; phone?: string | null };
type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  defaultStageId?: string;
  pipelineId?: string;
  defaultContact?: Client;
  defaultPhone?: string;
};
type Draft = Exclude<DealFieldValue, null>;
const defaults: StandardField[] = ["title", "ownerId"];

export function CreateDealSheet(props: Props) {
  return props.open ? (
    <CreateForm
      {...props}
      key={props.defaultContact?.id ?? props.defaultStageId}
    />
  ) : null;
}

function CreateForm({
  onOpenChange,
  defaultStageId,
  pipelineId,
  defaultContact,
  defaultPhone,
}: Props) {
  const t = useTranslations("dealCreation");
  const text = useTranslations("pipeline.form");
  const common = useTranslations("common");
  const me = useMe().data;
  const cache = useQueryClient();
  const { can } = useAbility();
  const users = useGetUsers();
  const createDeal = useCreateDeal();
  const createContact = useCreateContact();
  const { stages, isLoading: loadingStages } = usePipelineStages(pipelineId);
  const stageId =
    defaultStageId ??
    stages.find((s) => s.kind === "OPEN" && !s.hiddenWhenWorking)?.id;
  const config = useQuery({
    queryKey: [...creationKey, me?.tenantId, me?.id, stageId],
    enabled: !!me && !!stageId,
    queryFn: () => creationService.form(stageId!),
    refetchOnWindowFocus: false,
    retry: 1,
  });
  const [selected, select] = useState(defaultContact);
  const [name, setName] = useState(defaultContact?.name ?? "");
  const [phone, setPhone] = useState(
    defaultContact?.phone ?? defaultPhone ?? "",
  );
  const [focus, setFocus] = useState<"name" | "phone">();
  const [search] = useDebounceValue(
    (focus === "phone" ? phone : name).trim(),
    200,
  );
  const contacts = useGetContacts(
    { limit: 20, search },
    !!focus && !selected && (!!search || !can("create", "Contact")),
  );
  const [title, setTitle] = useState<string>();
  const [owner, setOwner] = useState("");
  const [expanded, toggle] = useState(false);
  const [values, setValues] = useState<Record<string, Draft>>({});
  const [files, setFiles] = useState<Record<string, File | undefined>>({});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const standard = config.data?.standard ?? [];
  const extras = config.data?.fields ?? [];
  const hidden = defaults.filter((k) => !standard.includes(k));
  function choose(contact?: Client) {
    select(contact);
    setFocus(undefined);
    setName(contact?.name ?? "");
    setPhone(contact?.phone ?? "");
    setError("");
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!me || !stageId || pending || !config.data) return;
    setError("");
    if (!selected && !can("create", "Contact"))
      return setError(text("selectContact"));
    if (!selected && name.trim().length < 2) return setError(t("invalidName"));
    const fieldValues: Record<string, Draft> = {};
    const uploads: [string, File][] = [];
    for (const field of extras) {
      const input = values[field.id];
      const file = files[field.id];
      if (field.type === "FILE") {
        if (file) {
          const ext = file.name.split(".").pop()?.toLowerCase();
          if (
            !file.size ||
            file.size > (field.maxBytes ?? Infinity) ||
            (field.extensions?.length && !field.extensions.includes(ext ?? ""))
          )
            return setError(t("invalidFile", { name: field.name }));
          uploads.push([field.id, file]);
        }
      } else if (
        input !== undefined &&
        input !== "" &&
        !(Array.isArray(input) && !input.length)
      ) {
        if (field.type === "STRING" && !String(input).trim()) continue;
        fieldValues[field.id] =
          field.type === "NUMBER"
            ? Number(input)
            : field.type === "DATETIME"
              ? new Date(String(input)).toISOString()
              : input;
      }
    }
    setPending(true);
    try {
      const client =
        selected ??
        (await createContact.mutateAsync({
          name: name.trim(),
          phone: phone.trim() || undefined,
        }));
      if (!selected) choose(client);
      const deal = await createDeal.mutateAsync({
        contactId: client.id,
        stageId,
        title: title?.trim() || client.name,
        ownerId: owner || me.id,
        value: standard.includes("value") ? Number(values.value || 0) : 0,
        closeDate:
          standard.includes("closeDate") && values.closeDate
            ? new Date(String(values.closeDate))
            : new Date(),
        deadline:
          standard.includes("deadline") && values.deadline
            ? String(values.deadline)
            : undefined,
        note:
          standard.includes("note") && values.note
            ? String(values.note)
            : undefined,
        fieldValues,
      });
      for (const [id, file] of uploads) {
        try {
          await dealFieldsService.save(deal.id, id, file);
        } catch {
          toast.error(t("uploadFailed", { name: file.name }));
        }
      }
      if (uploads.length)
        void cache.invalidateQueries({
          queryKey: [...dealFieldValuesKey, deal.id],
        });
      onOpenChange(false);
    } catch {
      // The mutation hooks display the API error. Keep the chosen contact for retry.
    } finally {
      setPending(false);
    }
  }
  function renderStandard(id: StandardField) {
    return (
      <div key={id} className="grid gap-1.5">
        <Label htmlFor={"new-deal-" + id}>{t(id)}</Label>
        {id === "title" ? (
          <Input
            id="new-deal-title"
            value={title ?? name}
            maxLength={200}
            placeholder={name}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => {
              if (!title?.trim()) setTitle(undefined);
            }}
          />
        ) : id === "ownerId" ? (
          <Select
            value={owner || me?.id || ""}
            onValueChange={setOwner}
            disabled={pending}
          >
            <SelectTrigger className="w-full" id="new-deal-ownerId">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {me && <SelectItem value={me.id}>{me.name}</SelectItem>}
              {users.data
                ?.filter((u) => u.id !== me?.id)
                .map((u) => (
                  <SelectItem key={u.id} value={u.id}>
                    {u.name}
                  </SelectItem>
                ))}
            </SelectContent>
          </Select>
        ) : id === "note" ? (
          <Textarea
            id="new-deal-note"
            value={String(values.note ?? "")}
            onChange={(e) => setValues({ ...values, note: e.target.value })}
          />
        ) : (
          <Input
            id={"new-deal-" + id}
            type={id === "value" ? "number" : "date"}
            min={id === "value" ? 0 : undefined}
            step={id === "value" ? "0.01" : undefined}
            value={String(values[id] ?? "")}
            onChange={(e) => setValues({ ...values, [id]: e.target.value })}
          />
        )}
      </div>
    );
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!pending) onOpenChange(open);
      }}
    >
      <DialogContent className="sm:max-w-[420px]" aria-describedby={undefined}>
        <DialogHeader className="pr-8">
          <DialogTitle>{text("createTitle")}</DialogTitle>
        </DialogHeader>
        <form onSubmit={submit}>
          <fieldset disabled={pending} className="grid min-w-0 gap-2 md:gap-4">
            {(["name", "phone"] as const).map((key) => (
              <div
                key={key}
                className="grid min-w-0 gap-1.5"
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget))
                    setFocus(undefined);
                }}
              >
                <Label htmlFor={"client-" + key}>{t(key)}</Label>
                <div className="relative">
                  <Input
                    id={"client-" + key}
                    type={key === "phone" ? "tel" : "text"}
                    autoComplete="off"
                    readOnly={!!selected}
                    required={key === "name"}
                    maxLength={key === "name" ? 100 : 32}
                    value={key === "name" ? name : phone}
                    onFocus={() => setFocus(key)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape" && focus) {
                        e.stopPropagation();
                        setFocus(undefined);
                      }
                    }}
                    onChange={(e) => {
                      setFocus(key);
                      (key === "name" ? setName : setPhone)(e.target.value);
                    }}
                  />
                  {selected && key === "name" && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      aria-label={text("selectContact")}
                      className="absolute right-1 top-1/2 -translate-y-1/2"
                      onClick={() => choose()}
                    >
                      <X />
                    </Button>
                  )}
                </div>
                {focus === key &&
                  !selected &&
                  !contacts.isFetching &&
                  (search || !can("create", "Contact")) &&
                  !!contacts.data?.pages[0]?.data.length && (
                    <div className="max-h-36 overflow-y-auto rounded-md border p-1">
                      {contacts.data.pages
                        .flatMap((p) => p.data)
                        .map((c) => (
                          <button
                            type="button"
                            key={c.id}
                            className="flex w-full items-center justify-between gap-2 rounded-md px-2 py-2 text-left text-sm hover:bg-muted focus-visible:bg-muted"
                            onMouseDown={(e) => e.preventDefault()}
                            onClick={() => choose(c)}
                          >
                            <span className="truncate">{c.name}</span>
                            <span className="shrink-0 text-xs text-muted-foreground">
                              {c.phone}
                            </span>
                          </button>
                        ))}
                    </div>
                  )}
              </div>
            ))}
            {standard.map(renderStandard)}
            {extras.map((field) => (
              <div key={field.id} className="grid min-w-0 gap-1.5">
                <span className="text-sm font-medium">{field.name}</span>
                <DealFieldInput
                  field={{ ...field, value: null, fileName: null }}
                  draft={values[field.id] ?? ""}
                  setDraft={(v) => setValues({ ...values, [field.id]: v })}
                  setFile={(file) => setFiles({ ...files, [field.id]: file })}
                />
              </div>
            ))}
            {hidden.length > 0 && (
              <Button
                type="button"
                variant="ghost"
                className="justify-between text-muted-foreground"
                aria-expanded={expanded}
                onClick={() => toggle(!expanded)}
              >
                {t("more")}
                <ChevronDown className={expanded ? "rotate-180" : ""} />
              </Button>
            )}
            {expanded && hidden.map(renderStandard)}
            {error && (
              <p role="alert" className="text-sm text-destructive">
                {error}
              </p>
            )}
            {!loadingStages && !stageId && (
              <p role="alert" className="text-sm text-destructive">
                {t("noStage")}
              </p>
            )}
            {config.isError && (
              <Button
                type="button"
                variant="outline"
                onClick={() => void config.refetch()}
              >
                {t("retry")}
              </Button>
            )}
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="ghost"
                onClick={() => onOpenChange(false)}
              >
                {common("cancel")}
              </Button>
              <Button
                type="submit"
                disabled={!stageId || !config.data || !me || pending}
              >
                {pending ? text("creating") : text("createCta")}
              </Button>
            </div>
          </fieldset>
        </form>
      </DialogContent>
    </Dialog>
  );
}
