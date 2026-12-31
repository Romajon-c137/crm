"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Megaphone, Plus } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { CampaignExclusions } from "./_components/CampaignExclusions";
import { CampaignCard } from "./_components/CampaignCard";
import { Launch } from "./_components/Launch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useApiError } from "@/hooks/useApiError";
import { useMe } from "@/hooks/useAuth";
import { campaignsService, type CampaignAction, type CampaignDetail } from "@/services/campaigns.service";
import { CampaignEditor } from "./_components/CampaignEditor";
import { ChatPreview } from "./_components/ChatPreview";
import { Recipients } from "./_components/Recipients";

type Screen = { kind: "list" } | { kind: "new" } | { kind: "detail" | "edit"; id: string; plan?: boolean };
const list: Screen = { kind: "list" };

export default function CampaignsPage() {
  const t = useTranslations("campaigns");
  const locale = useLocale();
  const getApiError = useApiError();
  const { data: me, isPending: loadingUser } = useMe();
  const client = useQueryClient();
  const [view, setView] = useState<Screen>(list);
  const [previewPhone, setPreviewPhone] = useState<string>();
  const [confirm, setConfirm] = useState<CampaignAction | null>(null);
  const [section, setSection] = useState("drafts");
  const enabled = me?.role === "ADMIN";
  const id = "id" in view ? view.id : undefined;

  const options = useQuery({ queryKey: ["campaigns", "options"], queryFn: campaignsService.options, enabled });
  const campaigns = useQuery({
    queryKey: ["campaigns", "list"],
    queryFn: campaignsService.list,
    enabled,
    refetchInterval: view.kind === "list" ? 15000 : false,
  });
  const detail = useQuery({
    queryKey: ["campaigns", "detail", id],
    queryFn: () => campaignsService.detail(id!),
    enabled: enabled && Boolean(id),
    refetchInterval: view.kind === "detail" ? 8000 : false,
  });

  const actions = useMutation({
    mutationFn: ({ campaignId, action, revision }: { campaignId: string; action: CampaignAction; revision?: string }) =>
      campaignsService.action(campaignId, action, revision),
    onSuccess: async () => {
      setConfirm(null);
      await client.invalidateQueries({ queryKey: ["campaigns"] });
    },
    onError: (error) => {
      toast.error(getApiError(error));
      void client.invalidateQueries({ queryKey: ["campaigns", "detail", id] });
    },
  });
  const campaign = detail.data;
  const groups = {
    drafts: (campaigns.data ?? []).filter(c => c.status === "draft"),
    scheduled: (campaigns.data ?? []).filter(c => c.status === "scheduled"),
    active: (campaigns.data ?? []).filter(c => c.status === "paused" || c.status === "running"),
    archive: (campaigns.data ?? []).filter(c => c.status === "completed" || c.status === "stopped"),
  };
  const recipient = campaign?.recipients.find(row => row.phone === previewPhone) ?? campaign?.recipients[0];
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
  const goTo = (screen: Screen) => {
    if (screen.kind === "list" && campaign) setSection(campaign.status === "draft" ? "drafts" : campaign.status === "scheduled" ? "scheduled" : ["running","paused"].includes(campaign.status) ? "active" : "archive");
    setPreviewPhone(undefined);
    setView(screen);
  };
  const editing = view.kind === "new" || view.kind === "edit";

  function campaignActions(data: CampaignDetail) {
    if (data.status === "scheduled") return <Launch item={data} channel={options.data?.channel?.id}/>;
    if (data.status === "draft") return <>
      <Button variant="outline" onClick={() => goTo({ kind: "edit", id: data.id })}>{t("edit")}</Button>
      <Launch item={data} channel={options.data?.channel?.id} initialPlan={view.kind === "detail" && view.plan} />
    </>;
    if (data.status === "running") return <>
      <Button variant="outline" onClick={() => setConfirm("pause")}>{t("pause")}</Button>
      <Button variant="destructive" onClick={() => setConfirm("stop")}>{t("stop")}</Button>
    </>;
    if (data.status === "paused") return <>
      <Button variant="outline" onClick={() => setConfirm("stop")}>{t("stop")}</Button>
      <Button onClick={() => setConfirm("resume")}>{t("resume")}</Button>
    </>;
    return null;
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      <header className="flex min-h-14 shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-2 sm:px-6">
        <div className="flex min-w-0 items-center gap-2">
          {view.kind !== "list" && <Button size="icon-sm" variant="ghost" aria-label={t("back")} onClick={() =>
            goTo(view.kind === "edit" ? { kind: "detail", id: view.id } : list)}><ArrowLeft /></Button>}
          <h1 className="truncate text-sm font-semibold tracking-tight">{view.kind === "new" ? t("create") : view.kind === "edit" ? t("edit") : campaign?.name || t("title")}</h1>
        </div>
        {view.kind === "list" && enabled && <Button size="sm" onClick={() => goTo({ kind: "new" })}><Plus />{t("create")}</Button>}
        {enabled && view.kind === "detail" && campaign && <div className="flex flex-wrap gap-2">{campaignActions(campaign)}</div>}
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto p-4 pb-24 sm:px-6 md:pb-6">
        <div className="mx-auto max-w-7xl">
          {loadingUser && <p role="status" className="text-sm text-muted-foreground">{t("loading")}</p>}
          {!loadingUser && !enabled && <p role="alert" className="text-sm text-muted-foreground">{t("adminOnly")}</p>}
          {enabled && view.kind === "list" && <Tabs value={section} onValueChange={setSection} className="flex-col gap-3">
            <div className="min-w-0"><TabsList className="h-auto! w-full flex-wrap justify-start gap-1 bg-muted/60 p-1 sm:w-fit">
              {(["drafts","scheduled","active","archive"] as const).map(key => <TabsTrigger key={key} value={key} className="h-9 gap-1.5 px-2 text-xs sm:px-3 sm:text-sm data-[state=active]:bg-background data-[state=active]:text-foreground data-[state=active]:shadow-sm">{t(key)}<span className="rounded-full bg-background/80 px-1.5 text-xs tabular-nums text-muted-foreground">{groups[key].length}</span></TabsTrigger>)}
              <TabsTrigger value="exclusions" className="h-9 px-3 text-xs sm:text-sm data-[state=active]:bg-background data-[state=active]:text-foreground">{t("exclusions")}</TabsTrigger>
            </TabsList></div>
            {(["drafts","scheduled","active","archive"] as const).map(key => <TabsContent key={key} value={key}>
              {campaigns.isPending ? <p role="status">{t("loading")}</p> : campaigns.isError ? <p role="alert">{getApiError(campaigns.error)}</p> :
                groups[key].length === 0 ? <div className="flex items-center justify-center gap-2 rounded-lg border py-6 text-sm text-muted-foreground">
                  <Megaphone className="size-4"/><span>{t("empty")}</span>
                </div> :
                <div className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,19rem),1fr))] gap-3">
                  {groups[key].map(item => <CampaignCard key={item.id} item={item} channel={options.data?.channel?.id} onDone={setSection}
                    onOpen={() => goTo({kind:"detail",id:item.id})} onEdit={() => goTo({kind:"edit",id:item.id})} />)}
                </div>}
            </TabsContent>)}
            <TabsContent value="exclusions">
              <CampaignExclusions />
            </TabsContent>
          </Tabs>}
          {(editing || view.kind === "detail") && (options.isPending || (id && detail.isPending)) &&
            <p role="status" className="text-sm text-muted-foreground">{t("loading")}</p>}
          {editing && options.isError && <p role="alert" className="text-sm text-destructive">{getApiError(options.error)}</p>}
          {id && detail.isError && <p role="alert" className="text-sm text-destructive">{getApiError(detail.error)}</p>}
          {enabled && editing && options.data && (view.kind === "new" || campaign?.status === "draft") &&
            <CampaignEditor key={id ?? "new"} options={options.data} campaigns={campaigns.data ?? []}
              draft={view.kind === "edit" ? campaign : undefined}
              onCancel={() => goTo(id ? { kind: "detail", id } : list)}
              onSave={(saved, plan) => {
                void client.invalidateQueries({ queryKey: ["campaigns"] });
                goTo({ kind: "detail", id: saved.id, plan });
              }} />}
          {enabled && view.kind === "detail" && campaign && <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(265px,340px)]">
            <div className="min-w-0 space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <Badge>{t("statuses." + campaign.status)}</Badge>
                {campaign.status==="scheduled" && campaign.scheduledAt && <Badge variant="outline">{date.format(new Date(campaign.scheduledAt))}</Badge>}
                <Badge variant="secondary">{t("sent")}: {campaign.sent}/{campaign.total}</Badge>
                <Badge variant="secondary">{t("delivered")}: {campaign.delivered}</Badge>
                <Badge variant="secondary">{t("read")}: {campaign.read}</Badge>
                <Badge variant="secondary">{t("replied")}: {campaign.replied}</Badge>
                <Badge variant="secondary">{t("errors")}: {campaign.errors}</Badge>
              </div>
              {campaign.reason && campaign.reason !== "retry" && <p className="rounded-lg bg-muted/60 p-3 text-sm">{campaign.reason}</p>}
              <Recipients rows={campaign.recipients} selected={recipient?.phone} onSelect={setPreviewPhone} />
            </div>
            <aside className="lg:sticky lg:top-4 max-lg:row-start-1"><ChatPreview text={campaign.text} recipient={recipient} /></aside>
          </div>}
        </div>
      </div>
      <AlertDialog open={confirm !== null} onOpenChange={open => { if (!open && !actions.isPending) setConfirm(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t(confirm ?? "pause")}</AlertDialogTitle>
            <AlertDialogDescription>{t("confirm." + (confirm ?? "pause"))}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={actions.isPending}>{t("cancel")}</AlertDialogCancel>
            <AlertDialogAction disabled={actions.isPending || !id || !confirm} onClick={event => {
              event.preventDefault();
              if (id && confirm) actions.mutate({ campaignId: id, action: confirm });
            }}>{t("confirmAction")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
