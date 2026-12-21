"use client";
import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useQuery } from "@tanstack/react-query";
import { X, FileText, ImageIcon, Video, Mic, Check, CheckCheck, AlertCircle, Search } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { InboxSlot } from "@/components/inbox-host";
import { useChatClients } from "@/lib/wazzup-cache";
import { WhatsAppChat } from "@/components/whatsapp-chat/WhatsAppChat";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useMe } from "@/hooks/useAuth";
import { useRecentDealVisit } from "@/hooks/useRecentDealVisit";
import { axiosInstance } from "@/lib/api";
import { cn } from "@/lib/utils";

type Last = {text:string|null;type?:string;deleted?:boolean;direction?:string;status?:string|null;sentAt?:string};
function Status({status}:{status?:string|null}){
 if(!status)return null;
 const Icon=status==="read"||status==="delivered"?CheckCheck:status==="sent"?Check:status==="error"||status==="failed"?AlertCircle:Check;
 return <Icon size={15} aria-hidden className={status==="read"?"shrink-0 text-[#008D92]":status==="failed"||status==="error"?"shrink-0 text-[#A32D2D]":"shrink-0 text-muted-foreground"}/>;
}
function Preview({last}:{last:Last}){
 const t=useTranslations("chat.whatsapp");
 if(last.deleted)return <span className="italic">{t("deleted")}</span>;
 const type=last.type??"text";
 const Icon=type==="image"?ImageIcon:type==="video"?Video:type==="voice"||type==="audio"?Mic:type!=="text"?FileText:null;
 return <><Status status={last.direction==="outbound"?last.status:null}/>{Icon&&<Icon size={15} className="shrink-0" aria-hidden/>}<span className="truncate">{last.text||t(type==="voice"||type==="audio"?"voice":"attachment")}</span></>;
}
export function ClientChats(){
 const {data:me}=useMe();
 return me?<ClientChatView key={me.tenantId+":"+me.id+":"+me.role} admin={me.role==="ADMIN"} tenantId={me.tenantId} userId={me.id}/>:null;
}
function ClientChatView({ tenantId, userId, admin }: { tenantId: string; userId: string; admin: boolean }) {
  const t = useTranslations("chat.clients");
  const panel = useChatViewport();
  const selectedDeal = useSearchParams().get("deal");
  const cancel = useTranslations("chat.whatsapp")("cancel");
  const [search, setSearch] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  function closeSearch() {
    setSearch("");
    setSearchOpen(false);
  }
  const [view, setView] = useState<"all" | "deals">(!admin || selectedDeal ? "deals" : "all");
  const status = useQuery({
    queryKey: ["wazzup-status", tenantId],
    queryFn: async ({ signal }) => (await axiosInstance.get<{ connected: boolean }>("wazzup/status", { signal })).data,
  });

  return (
    <div ref={panel} className={cn("flex min-h-0 min-w-0 flex-col",view==="all" && status.data?.connected ? "shrink-0" : "flex-1")}>
      <div data-chat-tabs className="flex shrink-0 items-center gap-1 border-b bg-background px-1 py-1 md:gap-2 md:px-3 md:py-2">
        <div className={cn("flex min-w-0 gap-1 max-md:flex-1 md:gap-2", searchOpen && "max-md:hidden")}>
          {admin && <Button size="sm" className="max-md:flex-1 max-md:px-1" variant={view === "all" ? "secondary" : "ghost"} aria-pressed={view === "all"} onClick={() => { closeSearch(); setView("all"); }}>
            {t("allConversations")}
          </Button>}
          <Button size="sm" className="max-md:flex-1 max-md:px-1" variant={view === "deals" ? "secondary" : "ghost"} aria-pressed={view === "deals"} onClick={() => setView("deals")}>
            {t("dealConversations")}
          </Button>
        </div>
        {view === "deals" && (searchOpen ? (
          <div className="flex min-w-0 flex-1 items-center gap-1 md:hidden">
            <Input autoFocus type="search" className="h-10 bg-[#F1F5FA]! text-[#1A1A18] placeholder:text-[#58708F]" aria-label={t("search")} placeholder={t("search")}
              value={search} onChange={e => setSearch(e.target.value)} onKeyDown={e => { if (e.key === "Escape") closeSearch(); }} />
            <Button size="icon-sm" variant="ghost" aria-label={cancel} onClick={closeSearch}><X className="size-5" /></Button>
          </div>
        ) : (
          <Button size="icon-sm" variant="ghost" className="md:hidden" aria-label={t("search")} onClick={() => setSearchOpen(true)}>
            <Search className="size-5" />
          </Button>
        ))}
      </div>
      {view === "deals" ? <DealChats tenantId={tenantId} userId={userId} search={search} setSearch={setSearch} /> :
        status.isPending ? <p className="m-auto p-4" role="status">{t("loading")}</p> :
        status.isError ? <Button className="m-auto" variant="outline" onClick={() => void status.refetch()}>{t("retry")}</Button> :
        status.data.connected ? <InboxSlot tenantId={tenantId} userId={userId} /> :
        <p className="m-auto p-4 text-center text-muted-foreground">{t("disconnected")}</p>}
    </div>
  );
}

// iOS can move the visual viewport when the keyboard opens without resizing 100dvh.
function useChatViewport() {
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const viewport = window.visualViewport;
    const element = panel.current?.closest("main");
    if (!viewport || !element) return;

    function resize() {
      if (!viewport || !element || viewport.scale !== 1) return;
      element.style.setProperty("--conversation-height", viewport.height + "px");
      element.style.setProperty("--conversation-top", viewport.offsetTop + "px");
    }

    resize();
    viewport.addEventListener("resize", resize);
    viewport.addEventListener("scroll", resize);
    return () => {
      viewport.removeEventListener("resize", resize);
      viewport.removeEventListener("scroll", resize);
      element.style.removeProperty("--conversation-height");
      element.style.removeProperty("--conversation-top");
    };
  }, []);
  return panel;
}

function DealChats({ tenantId, userId, search, setSearch }: {
  tenantId: string;
  userId: string;
  search: string;
  setSearch: (value: string) => void;
}) {
 const t=useTranslations("chat.clients"),w=useTranslations("chat.whatsapp"),format=useFormatter();
 const selectedDeal=useSearchParams().get("deal");
 const clients=useChatClients(tenantId,userId);
 const status=useQuery({queryKey:["wazzup-status",tenantId],queryFn:async({signal})=>(await axiosInstance.get<{connected:boolean}>("wazzup/status",{signal})).data});
 const selected=clients.data?.find(c=>c.dealId===selectedDeal);
 useRecentDealVisit(selected?.dealId);
 const conversationOpen = Boolean(selected?.phone && status.data?.connected);

 function select(id?:string){
  const url=new URL(window.location.href);
  if(id)url.searchParams.set("deal",id);else url.searchParams.delete("deal");
  window.history.replaceState(null,"",url);
 }
 const query=search.trim().toLowerCase(),digits=/^[+() .0-9-]+$/.test(query)?query.replace(/\D/g,""):"";
 const visible=clients.data?.filter(c=>(c.name||"").toLowerCase().includes(query)||(digits&&c.phone?.replace(/\D/g,"").includes(digits)));
 return <div className="flex min-h-0 min-w-0 flex-1">
  <aside className={cn("flex w-full shrink-0 flex-col border-r border-[#DCE7F5] bg-white md:w-[320px]",selected&&"max-md:hidden")}>
   <div className="hidden border-b border-[#DCE7F5] bg-white p-3 md:block"><h1 className="mb-3 text-xl font-semibold text-[#1A1A18]">WhatsApp</h1><div className="relative"><Search size={17} className="absolute left-3 top-3 text-[#58708F]"/><Input className="h-10 rounded-xl border-0 bg-[#F1F5FA]! pl-9 text-[#1A1A18] placeholder:text-[#58708F]" placeholder={t("search")} aria-label={t("search")} value={search} onChange={e=>setSearch(e.target.value)}/></div></div>
   <div className="min-h-0 flex-1 overflow-auto overscroll-y-contain max-md:pb-[var(--nav-clearance)]">
    {clients.isPending&&<p className="p-4" role="status">{t("loading")}</p>}
    {clients.isError&&<Button className="m-3" onClick={()=>void clients.refetch()}>{t("retry")}</Button>}
    {visible?.length===0&&<p className="p-4 text-sm text-muted-foreground">{t(query?"noResults":"empty")}</p>}
    {visible?.map(c=><button type="button" key={c.dealId} onClick={()=>select(c.dealId)} aria-pressed={c.dealId===selectedDeal}
      className={cn("flex min-h-16 w-full items-center gap-2.5 px-3 md:min-h-[78px] md:gap-3 text-left transition-colors hover:bg-[#F5F8FD]",c.dealId===selectedDeal&&"bg-[#E8F0FF]")}>
      <Avatar className="size-11 shrink-0 md:size-12">{c.avatarUrl&&<AvatarImage src={c.avatarUrl} alt="" referrerPolicy="no-referrer"/>}<AvatarFallback className="bg-[#E8F0FF] font-semibold text-[#2754AE]">{(c.name||c.phone||"?").slice(0,2).toUpperCase()}</AvatarFallback></Avatar>
      <span className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 self-stretch border-b border-[#DCE7F5]/60 py-2 md:gap-1.5 md:py-3">
       <span className="flex min-w-0 items-center gap-2"><span className="min-w-0 flex-1 truncate text-[15px] font-semibold text-[#1A1A18]">{c.name||c.phone}</span>{c.lastMessage?.sentAt&&<time className={cn("shrink-0 text-[11px]",c.unreadCount?"font-medium text-[#2754AE]":"text-[#58708F]")} dateTime={c.lastMessage.sentAt}>{format.dateTime(new Date(c.lastMessage.sentAt),{hour:"2-digit",minute:"2-digit",...(new Date(c.lastMessage.sentAt).toDateString()!==new Date().toDateString()?{day:"2-digit",month:"2-digit"}:{})})}</time>}</span>
       <span className="flex min-w-0 items-center gap-1 text-[13px] text-[#58708F]"><span className="flex min-w-0 flex-1 items-center gap-1">{c.lastMessage?<Preview last={c.lastMessage}/>:<span className="truncate">{c.phone}</span>}</span>{!!c.unreadCount&&<span aria-label={w("unread",{count:c.unreadCount})} className="grid min-w-5 shrink-0 place-items-center rounded-full bg-[#2754AE] px-1 text-[11px] font-semibold text-white">{c.unreadCount>99?"99+":c.unreadCount}</span>}</span>
      </span>
    </button>)}
   </div>
  </aside>
  <section
    data-deal-conversation={conversationOpen || undefined}
    className={cn("flex min-h-0 min-w-0 flex-1 flex-col", !selected && "max-md:hidden")}
  >
   {selected?.phone&&status.data?.connected?<WhatsAppChat key={selected.dealId} kind="deal" id={selected.dealId}
    contact={selected} className="h-full w-full" onBack={()=>select()}/>:
    <div className="m-auto p-6 text-center text-sm text-muted-foreground">{!selected?t("select"):status.isPending?t("loading"):!selected.phone?t("noPhone"):t("disconnected")}{status.isError&&<Button onClick={()=>void status.refetch()}>{t("retry")}</Button>}</div>}
  </section>
 </div>;
}
