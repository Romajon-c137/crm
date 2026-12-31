"use client";

import { ChatImport } from "@/components/chat-import/ChatImport";
import { useText } from "@/components/wa-calls/phone";
import { useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, ChevronRight, EllipsisVertical, Info, Pencil, Search } from "lucide-react";
import { ChatAvatar } from "./ChatAvatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StageBadge } from "@/components/ui/StageBadge";
import { ArchivedBadge } from "@/components/ui/ArchivedBadge";
import { DealLeftPanel } from "@/app/[locale]/(dashboard)/pipeline/_components/DealLeftPanel";
import { Link } from "@/i18n/navigation";
import { useMe } from "@/hooks/useAuth";
import { useGetContact, useUpdateContact } from "@/hooks/useContacts";
import { useGetDealDetail } from "@/hooks/useDeals";
import { useChatClients } from "@/lib/wazzup-cache";
import { useMoney } from "@/hooks/useCompany";
import { isDealArchived } from "@/lib/dealArchive";
import { CallButton } from "./CallButton";
import { ImagePreview } from "./ImagePreview";

export type ChatContact = { id: string; name: string; phone?: string | null; avatarUrl?: string | null };



function DealDetails({id}:{id:string}){
 const t=useTranslations("chat.clients");
 const query=useGetDealDetail(id);
 if(query.isPending)return <p role="status">{t("loading")}</p>;
 if(query.isError||!query.data)return <Button onClick={()=>void query.refetch()}>{t("retry")}</Button>;
 return <DealLeftPanel deal={query.data} detailsOnly className="w-full min-w-0 max-w-none overflow-visible border-0 pb-4"/>;
}

function ContactProfile({ contact, onNavigate }: { contact: ChatContact; onNavigate: () => void }) {
  const formatCurrency = useMoney();
  const t = useTranslations();
  const query = useGetContact(contact.id);
  const update = useUpdateContact();
  const [draft, setDraft] = useState<string | null>(null);
  const data = query.data;
  const name = data?.name || contact.name;
  const trimmed = draft?.trim() ?? "";
  const invalid = trimmed.length < 2 || trimmed.length > 100;

  function save() {
    if (!data?.canEdit || invalid || update.isPending) return;
    if (trimmed === data.name) return setDraft(null);
    update.mutate({ id: contact.id, data: { name: trimmed } }, {
      onSuccess: () => setDraft(null),
    });
  }

  return (
    <div className="grid min-w-0 gap-2 md:gap-4">
      <Card><CardContent className="flex flex-col items-center gap-2 md:gap-4">
        {contact.avatarUrl ? (
          <ImagePreview src={contact.avatarUrl} name={name} avatar />
        ) : (
          <ChatAvatar />
        )}
        {draft !== null && data?.canEdit ? (
          <form className="mt-2 w-full max-w-sm space-y-2" onSubmit={e => { e.preventDefault(); save(); }}>
            <Input autoFocus aria-label={t("contacts.infoPanel.editInfo")} value={draft} maxLength={100}
              onChange={e => setDraft(e.target.value)} disabled={update.isPending} aria-invalid={invalid} />
            {invalid && <p className="text-xs text-destructive">{t("contacts.form.validation.nameMin")}</p>}
            <div className="flex justify-center gap-2">
              <Button type="button" variant="ghost" disabled={update.isPending} onClick={() => setDraft(null)}>{t("common.cancel")}</Button>
              <Button type="submit" disabled={invalid || update.isPending}>{t("common.save")}</Button>
            </div>
          </form>
        ) : (
          <button type="button" disabled={!data?.canEdit} onClick={() => setDraft(name)}
            className="max-w-full break-words font-semibold enabled:hover:text-primary">
            {name}{data?.canEdit && <Pencil className="ml-2 inline size-4 text-primary" />}
          </button>
        )}
        <p dir="ltr" className="text-muted-foreground">{data?.phone || contact.phone}</p>
      </CardContent></Card>
      {query.isPending && <p role="status" className="py-4">{t("chat.clients.loading")}</p>}
      {query.isError && <Button variant="outline" onClick={() => void query.refetch()}>{t("chat.clients.retry")}</Button>}
      {data && <>
        <h3 className="text-sm font-semibold text-muted-foreground">{t("contacts.infoPanel.relatedDeals")} · {data.deals.length}</h3>
        <div className="grid gap-2 md:gap-4">
          {data.deals.map(deal => (
            <Link key={deal.id} href={`/pipeline/${deal.id}`} onNavigate={onNavigate}
              className="flex items-center gap-2 rounded-xl border bg-card p-2 hover:bg-accent md:gap-4 md:p-4">
              <div className="min-w-0 flex-1">
                <p className="break-words font-semibold">{deal.title}</p>
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <StageBadge stageId={deal.stageId} legacyStage={deal.stage} />
                  {isDealArchived(deal) && <ArchivedBadge />}
                  <span>{formatCurrency(deal.value)}</span>
                </div>
              </div>
              <ChevronRight className="size-5 shrink-0 text-muted-foreground" />
            </Link>
          ))}
        </div>
      </>}
    </div>
  );
}

export function ChatHeader({ target, contact, dealId, onBack, onSearch, embedded }: {
  target: {kind: "deal" | "contact"; id: string}; contact: ChatContact; dealId?: string; onBack?: () => void; onSearch: () => void; embedded?: boolean;
}) {
  const t = useTranslations();
  const { data: me } = useMe();
  const clients = useChatClients(me?.tenantId, me?.id);
  const [panel, setPanel] = useState<"contact" | "deal" | null>(null);
  const client = clients.data?.find(row => row.id === contact.id);
  const avatarUrl = client?.avatarUrl ?? contact.avatarUrl;
  const title = contact.name || contact.phone || "WhatsApp";
  const details = t("pipeline.card.details");
  const text = useText();
  const menu = (importItem?: React.ReactNode) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" size="icon" variant="ghost" aria-label={text("Действия чата", "Chat actions")}>
          <EllipsisVertical />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-max max-w-[calc(100vw-2rem)]">
        <DropdownMenuItem onSelect={onSearch}><Search />{t("chat.whatsapp.searchMessages")}</DropdownMenuItem>
        {dealId && <DropdownMenuItem onSelect={() => setPanel("deal")}><Info />{details}</DropdownMenuItem>}
        {importItem}
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <>
      <header className="@container flex shrink-0 items-center gap-2 border-b bg-card p-2 md:gap-4 md:px-4">
        {onBack && <Button type="button" size="icon" variant="ghost" className={embedded ? "md:hidden" : undefined}
          aria-label={t("chat.whatsapp.back")} onClick={onBack}><ArrowLeft /></Button>}
        <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left md:gap-4"
          onClick={() => setPanel("contact")}>
          <span className="@max-[360px]:hidden"><ChatAvatar src={avatarUrl} /></span>
          <span className="min-w-0">
            <span className="line-clamp-3 font-semibold [overflow-wrap:anywhere]" title={title}>{title}</span>
            {contact.phone && contact.phone !== title && <span dir="ltr" className="block truncate text-xs text-muted-foreground">{contact.phone}</span>}
          </span>
        </button>
        <CallButton name={title} avatar={avatarUrl} phone={contact.phone} />
        {me?.role === "ADMIN"
          ? <ChatImport key={target.kind + target.id} tenantId={me.tenantId} target={target} menu={menu} />
          : menu()}
      </header>
      <Dialog open={!!panel} onOpenChange={open => { if (!open) setPanel(null); }}>
        <DialogContent aria-describedby={undefined}>
          <DialogHeader><DialogTitle>{panel === "deal" ? details : t("contacts.infoPanel.contactInfoHeading")}</DialogTitle></DialogHeader>
          {panel === "contact" && <ContactProfile contact={{ ...contact, avatarUrl }} onNavigate={() => setPanel(null)} />}
          {panel === "deal" && dealId && <DealDetails id={dealId} />}
        </DialogContent>
      </Dialog>
    </>
  );
}
