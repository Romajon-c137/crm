"use client";

import {FolderAudience} from "./FolderAudience";
import { ExtraRecipients } from "./ExtraRecipients";
import { useRef, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CalendarClock, Bold, Code2, Ellipsis, Italic, List, ListOrdered, Quote, Strikethrough } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useApiError } from "@/hooks/useApiError";
import { campaignsService, type Campaign, type CampaignDetail, type CampaignInput, type CampaignOptions } from "@/services/campaigns.service";
import { ChatPreview } from "./ChatPreview";
import { Recipients } from "./Recipients";

const steps = ["message", "audience", "schedule"] as const;
const formatOptions = [
  { key: "bold", icon: Bold, before: "*", after: "*" },
  { key: "italic", icon: Italic, before: "_", after: "_" },
  { key: "strike", icon: Strikethrough, before: "~", after: "~" },
  { key: "mono", icon: Code2, before: "```", after: "```" },
  { key: "list", icon: List, before: "- " },
  { key: "numbered", icon: ListOrdered, before: "1. " },
  { key: "quote", icon: Quote, before: "> " },
] as const;

export function CampaignEditor({ draft, options, campaigns, onSave, onCancel }: {
  draft?: CampaignDetail;
  options: CampaignOptions;
  campaigns: Campaign[];
  onSave: (campaign: Campaign, plan: boolean) => void;
  onCancel: () => void;
}) {
  const t = useTranslations("campaigns");
  const h = useTranslations("workspaceOptions");
  const getApiError = useApiError();
  const editor = useRef<HTMLTextAreaElement>(null);
  const [step, setStep] = useState(0);
  const [audienceText, setAudienceText] = useState(draft?.text ?? "");
  const [selected, setSelected] = useState<string>();
  const [form, setForm] = useState<CampaignInput>(() => ({
    name: draft?.name ?? "",
    text: draft?.text ?? "",
    extra: draft?.extra ?? [],
    stageIds: draft?.stageIds ?? [],
    excludedPhones: draft?.excludedPhones ?? [],
    minSeconds: draft?.minSeconds ?? options.defaults?.min ?? 60,
    maxSeconds: draft?.maxSeconds ?? options.defaults?.max ?? 120,
    startHour: draft?.startHour ?? options.defaults?.start ?? 0,
    endHour: draft?.endHour ?? options.defaults?.end ?? 24,
    days: draft?.days ?? options.defaults?.days ?? [1, 2, 3, 4, 5, 6, 7],
    scheduledAt: null,
    channelId: options.channel?.id ?? "",
  }));

  function change<K extends keyof CampaignInput>(key: K, value: CampaignInput[K]) {
    setForm(previous => ({ ...previous, [key]: value }));
  }

  const hasAudience = form.stageIds.length + form.extra.length > 0;
  const preview = useQuery({
    queryKey: ["campaigns", "preview", form.stageIds, audienceText, form.extra],
    queryFn: ({ signal }) => campaignsService.preview(form.stageIds, audienceText, form.extra, signal),
    enabled: hasAudience,
    staleTime: 0,
    retry: false,
  });
  const rows = preview.data ?? [];
  const recipient = rows.find(row => row.phone === selected) ?? rows.find(row => row.status !== "skipped") ?? rows[0];
  const needsPreview = hasAudience && audienceText !== form.text;
  const audienceReady = !hasAudience || (!needsPreview && preview.isSuccess && !preview.isFetching);
  const queued = rows.filter(row => row.status === "queued" && !form.excludedPhones.includes(row.phone)).length;
  const valid = form.name.trim().length > 0
    && form.days.length > 0
    && Number.isInteger(form.minSeconds) && form.minSeconds >= 10
    && Number.isInteger(form.maxSeconds) && form.maxSeconds >= form.minSeconds && form.maxSeconds <= 86400
    && Number.isInteger(form.startHour) && form.startHour >= 0
    && Number.isInteger(form.endHour) && form.endHour > form.startHour && form.endHour <= 24;

  const saving = useMutation({
    mutationFn: (_plan: boolean) => campaignsService.save({
      ...form,
      phones: rows.map(row => row.phone).filter(Boolean),
    }, draft?.id),
    onSuccess: (campaign, plan) => {
      toast.success(t("saved"));
      onSave(campaign, plan);
    },
    onError: (error) => toast.error(getApiError(error)),
  });

  function insert(before: string, after?: string) {
    const start = editor.current?.selectionStart ?? form.text.length;
    const end = editor.current?.selectionEnd ?? start;
    const lineStart = form.text.lastIndexOf("\n", start - 1) + 1;
    const from = after === undefined && before !== "" ? lineStart : start;
    const selection = form.text.slice(from, end);
    const replacement = after === "" ? before : after !== undefined
      ? before + selection + after
      : selection.split("\n").map((line, i) => (before === "1. " ? (i + 1) + ". " : before) + line).join("\n");
    const text = form.text.slice(0, from) + replacement + form.text.slice(end);
    if (text.length > 4096) return;
    change("text", text);
    requestAnimationFrame(() => {
      editor.current?.focus();
      const cursor = from + replacement.length - (start === end ? after?.length ?? 0 : 0);
      editor.current?.setSelectionRange(cursor, cursor);
    });
  }

  function openStep(index: number) {
    if (index > 0) setAudienceText(form.text);
    setStep(index);
  }

  function toggleStage(id: string) {
    setAudienceText(form.text);
    change("stageIds", form.stageIds.includes(id) ? form.stageIds.filter(stage => stage !== id) : [...form.stageIds, id]);
  }

  const stageGroups = new Map<string, CampaignOptions["stages"]>();
  for (const stage of options.stages) {
    const group = stageGroups.get(stage.pipeline) ?? [];
    group.push(stage);
    stageGroups.set(stage.pipeline, group);
  }

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(265px,340px)]">
      <Card className="min-w-0 gap-0 py-0 shadow-sm">
        <nav aria-label={t("create")} className="flex gap-1 overflow-x-auto border-b p-2">
          {steps.map((key, i) => <Button key={key} size="sm" variant={step === i ? "secondary" : "ghost"}
            aria-current={step === i ? "step" : undefined} onClick={() => openStep(i)}>{t(key)}</Button>)}
        </nav>
        <CardContent className="space-y-4 p-4">
          {step === 0 && <>
            <div className="space-y-2">
              <Label htmlFor="campaign-name">{t("name")}</Label>
              <Input id="campaign-name" value={form.name} maxLength={160} onChange={e => change("name", e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="campaign-channel">{t("channel")}</Label>
              {options.channel ? (
                <Select value={form.channelId || options.channel.id} onValueChange={id => change("channelId", id)}>
                  <SelectTrigger id="campaign-channel" className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent><SelectItem value={options.channel.id}>WhatsApp · {options.channel.phone}</SelectItem></SelectContent>
                </Select>
              ) : <p id="campaign-channel" className="text-sm text-muted-foreground">{t("noChannel")}</p>}
            </div>
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="campaign-text">{t("text")}</Label>
                {campaigns.some(campaign => campaign.text) && <Select onValueChange={id => {
                  const template = campaigns.find(campaign => campaign.id === id);
                  if (template) change("text", template.text);
                }}>
                  <SelectTrigger size="sm" aria-label={t("template")}><SelectValue placeholder={t("template")} /></SelectTrigger>
                  <SelectContent>{campaigns.filter(campaign => campaign.text).map(campaign =>
                    <SelectItem key={campaign.id} value={campaign.id}>{campaign.name}</SelectItem>)}
                  </SelectContent>
                </Select>}
              </div>
              <div className="overflow-hidden rounded-lg border focus-within:ring-2 focus-within:ring-ring/30">
                <div className="flex flex-wrap items-center gap-0.5 border-b bg-muted/40 p-1.5">
                  {formatOptions.map(format => <Button key={format.key} size="icon-sm" variant="ghost"
                    title={t("formats." + format.key)} aria-label={t("formats." + format.key)}
                    onMouseDown={e => e.preventDefault()}
                    onClick={() => insert(format.before, "after" in format ? format.after : undefined)}>
                    <format.icon className="size-4" />
                  </Button>)}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button size="sm" variant="ghost" aria-label={t("variables")}><Ellipsis />{t("variables")}</Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="max-h-72 overflow-y-auto">
                      {(["contact", "deal"] as const).map((group, i) => <DropdownMenuGroup key={group}>
                        {i > 0 && <DropdownMenuSeparator />}
                        <DropdownMenuLabel>{t(group)}</DropdownMenuLabel>
                        {options.fields.filter(field => field.group === group).map(field => <DropdownMenuItem
                          key={field.key} onSelect={() => insert("{{" + field.key + "}}", "")}>{field.label}</DropdownMenuItem>)}
                      </DropdownMenuGroup>)}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                {!!options.defaults?.templates.length && <select className="w-full border-b bg-background p-2 text-sm" aria-label={h("templates")} value="" onChange={e=>{
                  const template=options.defaults?.templates[Number(e.target.value)];
                  if(template&&e.target.value!==""&&(!form.text||window.confirm(h("replace")))) change("text",template.text);
                }}><option value="">{h("templates")}</option>{options.defaults.templates.map((item,i)=><option key={item.name} value={i}>{item.name}</option>)}</select>}
                <Textarea ref={editor} id="campaign-text" aria-describedby="campaign-format-hint"
                  value={form.text} onChange={e => change("text", e.target.value)}
                  placeholder={t("messagePlaceholder")} rows={7} maxLength={4096}
                  className="min-h-36 rounded-none border-0 shadow-none focus-visible:ring-0" />
              </div>
              <div className="flex justify-between gap-3 text-xs text-muted-foreground">
                <p id="campaign-format-hint">{t("textWindow")}</p><span className="shrink-0 tabular-nums">{form.text.length}/4096</span>
              </div>
            </div>
          </>}
          {step === 1 && <>
            <ExtraRecipients items={form.extra} change={extra=>setForm(prev=>({...prev,extra,excludedPhones:prev.excludedPhones.filter(phone=>!extra.some(x=>x.phone===phone&&!prev.extra.some(r=>r.phone===phone)))}))}><FolderAudience items={form.extra} excluded={form.excludedPhones} apply={(extra,excludedPhones)=>setForm(prev=>({...prev,extra,excludedPhones}))}/></ExtraRecipients>
            <div className="space-y-3">
              <h2 className="text-sm font-semibold">{t("stages")}</h2>
              {stageGroups.size === 0 && <p className="text-sm text-muted-foreground">{t("noStages")}</p>}
              {[...stageGroups].map(([pipeline, stages]) => <fieldset key={pipeline} className="rounded-lg border p-3">
                <legend className="px-1 text-xs font-medium text-muted-foreground">{pipeline}</legend>
                <div className="flex flex-wrap gap-2">
                  {stages.map(stage => <label key={stage.id} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-muted">
                    <Checkbox checked={form.stageIds.includes(stage.id)} onCheckedChange={() => toggleStage(stage.id)} />
                    {stage.name}
                  </label>)}
                </div>
              </fieldset>)}
            </div>
            {hasAudience && preview.isFetching && <p role="status" className="text-sm text-muted-foreground">{t("loading")}</p>}
            {preview.isError && <p role="alert" className="text-sm text-destructive">{getApiError(preview.error)}</p>}
            {preview.isSuccess && <>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="secondary">{t("eligible", { count: queued })}</Badge>
                <Badge variant="outline">{t("skippedCount", { count: rows.length - queued })}</Badge>
                <Button size="sm" variant="ghost" disabled={preview.isFetching} onClick={() => void preview.refetch()}>
                  {t("refreshAudience")}
                </Button>
              </div>
              <Recipients rows={rows} selected={recipient?.phone} onSelect={setSelected} excluded={form.excludedPhones}
                toggleExcluded={phone => change("excludedPhones", form.excludedPhones.includes(phone)
                  ? form.excludedPhones.filter(item => item !== phone) : [...form.excludedPhones, phone])} />
            </>}
          </>}
          {step === 2 && <>
            <fieldset className="grid gap-3 sm:grid-cols-2">
              <legend className="mb-2 text-sm font-semibold">{t("interval")}</legend>
              <p className="mb-3 text-xs text-muted-foreground">{h("window")} · {form.days.map(d=>h("days."+d)).join(", ")} · {form.startHour}:00 – {form.endHour}:00</p>
              <label className="space-y-1.5 text-sm"><span>{t("minimum")}</span>
                <Input type="number" min={10} max={86400} value={form.minSeconds || ""} onChange={e => change("minSeconds", Number(e.target.value))} />
              </label>
              <label className="space-y-1.5 text-sm"><span>{t("maximum")}</span>
                <Input type="number" min={form.minSeconds} max={86400} value={form.maxSeconds || ""} onChange={e => change("maxSeconds", Number(e.target.value))} />
              </label>
            </fieldset>
            <p className="text-xs text-muted-foreground">{t("cooldown")}</p>
          </>}
        </CardContent>
        <div className="flex flex-wrap items-center justify-between gap-2 border-t p-4">
          <Button variant="ghost" onClick={step > 0 ? () => openStep(step - 1) : onCancel}>{t(step > 0 ? "previous" : "cancel")}</Button>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" disabled={!valid || saving.isPending}
              onClick={() => {
                if (needsPreview) {
                  setAudienceText(form.text);
                  setStep(1);
                  return;
                }
                if (!audienceReady) {
                  setStep(1);
                  void preview.refetch();
                  return;
                }
                saving.mutate(false);
              }}>{saving.isPending ? t("saving") : needsPreview ? t("reviewAudience") : t("save")}</Button>
            {step === 2 && <Button disabled={!valid || !audienceReady || !rows.length || !form.text.trim() || !options.channel || saving.isPending}
              onClick={() => saving.mutate(true)}><CalendarClock/>{t("scheduleAction")}</Button>}
            {step < 2 && <Button onClick={() => openStep(step + 1)}>{t("next")}</Button>}
          </div>
        </div>
      </Card>
      <aside className="space-y-3 lg:sticky lg:top-4 max-lg:row-start-1">
        <ChatPreview text={form.text} recipient={recipient} />
        {rows.length > 0 && <Select value={recipient?.phone} onValueChange={setSelected}>
          <SelectTrigger aria-label={t("previewRecipient")} className="w-full"><SelectValue /></SelectTrigger>
          <SelectContent>
            {rows.filter(row => row.phone).slice(0, 50).map(row => <SelectItem key={row.phone} value={row.phone}>{row.name} · +{row.phone}</SelectItem>)}
            {recipient?.phone && !rows.filter(row => row.phone).slice(0, 50).some(row => row.phone === recipient.phone) &&
              <SelectItem value={recipient.phone}>{recipient.name} · +{recipient.phone}</SelectItem>}
          </SelectContent>
        </Select>}
      </aside>
    </div>
  );
}
