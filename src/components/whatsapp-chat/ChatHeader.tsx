"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowLeft, ChevronRight, Info, Pencil, Search } from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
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

function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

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
    <div className="min-h-0 overflow-y-auto overscroll-contain px-4 pb-6">
      <div className="flex flex-col items-center gap-2 rounded-2xl border border-[#DCE7F5] bg-white px-4 py-6">
        {contact.avatarUrl ? (
          <ImagePreview src={contact.avatarUrl} name={name} avatar />
        ) : (
          <Avatar className="size-28"><AvatarFallback className="bg-[#E8F0FF] text-3xl font-semibold text-[#2754AE]">{initials(name)}</AvatarFallback></Avatar>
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
            className="mt-2 max-w-full break-words text-xl font-semibold text-[#1A1A18] enabled:hover:text-[#2754AE]">
            {name}{data?.canEdit && <Pencil className="ml-2 inline size-4 text-[#2754AE]" />}
          </button>
        )}
        <p dir="ltr" className="text-[#58708F]">{data?.phone || contact.phone}</p>
      </div>
      {query.isPending && <p role="status" className="py-4">{t("chat.clients.loading")}</p>}
      {query.isError && <Button className="mt-4" variant="outline" onClick={() => void query.refetch()}>{t("chat.clients.retry")}</Button>}
      {data && <>
        <h3 className="mb-2 mt-5 text-sm font-semibold text-[#58708F]">{t("contacts.infoPanel.relatedDeals")} · {data.deals.length}</h3>
        <div className="space-y-2">
          {data.deals.map(deal => (
            <Link key={deal.id} href={`/pipeline/${deal.id}`} onNavigate={onNavigate}
              className="flex items-center gap-2 rounded-xl border border-[#DCE7F5] bg-white p-3 hover:bg-[#E8F0FF]">
              <div className="min-w-0 flex-1">
                <p className="break-words font-semibold">{deal.title}</p>
                <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
                  <StageBadge stageId={deal.stageId} legacyStage={deal.stage} />
                  {isDealArchived(deal) && <ArchivedBadge />}
                  <span>{formatCurrency(deal.value)}</span>
                </div>
              </div>
              <ChevronRight className="size-5 shrink-0 text-[#58708F]" />
            </Link>
          ))}
        </div>
      </>}
    </div>
  );
}

export function ChatHeader({ contact, dealId, onBack, onSearch, embedded }: {
  contact: ChatContact; dealId?: string; onBack?: () => void; onSearch: () => void; embedded?: boolean;
}) {
  const t = useTranslations();
  const { data: me } = useMe();
  const clients = useChatClients(me?.tenantId, me?.id);
  const [panel, setPanel] = useState<"contact" | "deal" | null>(null);
  const client = clients.data?.find(row => row.id === contact.id);
  const avatarUrl = contact.avatarUrl ?? client?.avatarUrl;
  const title = contact.name || contact.phone || "WhatsApp";
  const details = t("pipeline.card.details");

  return (
    <>
      <header className="flex shrink-0 items-center gap-1.5 border-b border-[#DCE7F5] bg-[#F8FBFF] px-3 py-2 max-md:gap-1 max-md:px-2 max-md:py-1 [&>button]:text-[#58708F] [&>button:hover]:bg-[#E8F0FF] [&>button:hover]:text-[#2754AE]">
        {onBack && <Button size="icon" variant="ghost" className={embedded ? "md:hidden" : undefined} aria-label={t("chat.whatsapp.back")} onClick={onBack}><ArrowLeft /></Button>}
        <button type="button" className="flex min-w-0 flex-1 items-center gap-2 rounded-lg text-left" onClick={() => setPanel("contact")}>
          <Avatar className="size-[38px]">
            {avatarUrl && <AvatarImage src={avatarUrl} alt="" referrerPolicy="no-referrer" />}
            <AvatarFallback className="bg-[#2754AE] text-sm font-semibold text-white">{initials(title)}</AvatarFallback>
          </Avatar>
          <span className="min-w-0">
            <span className="block truncate text-base font-semibold text-[#1A1A18]">{title}</span>
            {contact.phone && <span className="block truncate text-xs text-[#58708F]">{contact.phone}</span>}
          </span>
        </button>
        {dealId && <Button size="icon" variant="ghost" title={details} aria-label={details} onClick={() => setPanel("deal")}><Info /></Button>}
        <CallButton phone={contact.phone} />
        <Button size="icon" variant="ghost" aria-label={t("chat.whatsapp.searchMessages")} onClick={onSearch}><Search /></Button>
      </header>
      <Sheet open={!!panel} onOpenChange={open => { if (!open) setPanel(null); }}>
        <SheetContent side="bottom" aria-describedby={undefined} className="mx-auto max-h-[88dvh] max-w-3xl rounded-t-2xl bg-[#F1F5FA] pb-[env(safe-area-inset-bottom)]">
          <SheetHeader className="shrink-0"><SheetTitle>{panel === "deal" ? details : t("contacts.infoPanel.contactInfoHeading")}</SheetTitle></SheetHeader>
          {panel === "contact" && <ContactProfile contact={{ ...contact, avatarUrl }} onNavigate={() => setPanel(null)} />}
          {panel === "deal" && dealId && <div className="min-h-0 overflow-y-auto px-4"><DealDetails id={dealId} /></div>}
        </SheetContent>
      </Sheet>
    </>
  );
}
