"use client";

import { useChatCalls } from "@/components/wa-calls/history";
import { MessageSkeleton } from "@/components/message-skeleton";
import { useEffect, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { isSameDay } from "date-fns";
import { ChatHeader, type ChatContact } from "./ChatHeader";
import { X, ArrowDown, MessageCircle } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useQueryClient } from "@tanstack/react-query";
import { axiosInstance } from "@/lib/api";
import { Input } from "@/components/ui/input";
import { HybridRoute } from "./HybridRoute";
import { Composer } from "./Composer";
import { DateDivider } from "./DateDivider";
import { MessageBubble } from "./MessageBubble";
import { useWazzupMessages } from "./useWazzupMessages";
import type { WazzupChatKind, WazzupMessage } from "./types";

const NEAR_TOP_THRESHOLD = 80;
const NEAR_BOTTOM_THRESHOLD = 80;
// Messages of the same side sent within this window are visually grouped (the
// native app uses the same three-minute rule).
const GROUP_WINDOW_MS = 3 * 60 * 1000;

const WALLPAPER =
  "relative isolate bg-[#F1F5FA] before:pointer-events-none before:absolute before:inset-0 before:-z-10 before:bg-[url(/whatsapp-wallpaper.png)] before:bg-repeat before:opacity-[0.06]";

function isGrouped(previous: WazzupMessage | undefined, message: WazzupMessage) {
  if (!previous || previous.direction !== message.direction) return false;
  const gap = new Date(message.sentAt).getTime() - new Date(previous.sentAt).getTime();
  return gap >= 0 && gap < GROUP_WINDOW_MS;
}

interface WhatsAppChatProps {
  kind: WazzupChatKind;
  id: string;
  contact: ChatContact;
  className?: string;
  onBack?: () => void;
  embedded?: boolean;
  active?: boolean;
}

/**
 * Native WhatsApp conversation replacing the Wazzup iframe: wallpaper, bubbles,
 * day dividers, infinite history and optimistic sending (contract К2–К6).
 */
export function WhatsAppChat({ kind, id, contact, className, onBack, embedded, active = true }: WhatsAppChatProps) {
  const t = useTranslations("chat.whatsapp");
  const [searchOpen,setSearchOpen]=useState(false);
  const [search,setSearch]=useState("");
  const [replyId, setReplyId] = useState<string>();
  const { query, messages, pendingMessages, send, retry, draftKey, sendFile, change, userId, userName } =
    useWazzupMessages({
      kind,
      id, search: search.trim() || undefined,
    });
  const { hasNextPage, isFetchingNextPage, fetchNextPage, isPending, isError, refetch } = query;

  const timeline = useMemo(() => [...messages, ...pendingMessages], [messages, pendingMessages]);

  const callCards = useChatCalls(kind, id, timeline, !!hasNextPage, search, contact.phone);
  const onlyCalls = !timeline.length ? callCards(0) : undefined;
  const containerRef = useRef<HTMLDivElement>(null);
  const nearBottomRef = useRef(true);
  const prevNewestIdRef = useRef<string | undefined>(undefined);
  const prevOldestIdRef = useRef<string | undefined>(undefined);
  const prevScrollHeightRef = useRef<number | undefined>(undefined);
  const loadingOlderRef = useRef(false);
  const [unseen, setUnseen] = useState(0);

  const cache=useQueryClient();
  const readRef=useRef<string | undefined>(undefined);
  const reading=useRef<string | null>(null);
  const markVisible=useCallback(async()=>{
    const latest=messages.at(-1);
    if(!active || !draftKey || search || !latest || document.visibilityState!=="visible" || !nearBottomRef.current || readRef.current===latest.id || reading.current===latest.id)return;
    const el=containerRef.current;
    if(!el||el.getBoundingClientRect().width===0)return;
    const marker = ["wazzup-read", draftKey];
    if (cache.getQueryData(marker) === latest.id) return;
    reading.current=latest.id;
    try {
      await axiosInstance.post("inbox/messages/read",{kind,id,throughId:latest.id});
      readRef.current=latest.id;
      cache.setQueryData(marker,latest.id);
      void cache.invalidateQueries({queryKey:["wazzup-clients"]});
    }catch{/* Retry on the next visible history refresh. */}
    finally{if(reading.current===latest.id)reading.current=null;}
  },[active,messages,search,kind,id,cache,draftKey]);
  useEffect(()=>{
    void markVisible();
    const visible=()=>{void markVisible();};
    document.addEventListener("visibilitychange",visible);
    return ()=>document.removeEventListener("visibilitychange",visible);
  },[markVisible]);

  const newestId = timeline[timeline.length - 1]?.id;
  const oldestId = timeline[0]?.id;

  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    if (
      loadingOlderRef.current &&
      prevScrollHeightRef.current !== undefined &&
      // Only once the older page has actually landed: an edit or a socket
      // refresh meanwhile must not consume this scroll adjustment.
      oldestId !== prevOldestIdRef.current
    ) {
      el.scrollTop = el.scrollHeight - prevScrollHeightRef.current + el.scrollTop;
      loadingOlderRef.current = false;
      prevScrollHeightRef.current = undefined;
      prevOldestIdRef.current = oldestId;
      return;
    }
    prevOldestIdRef.current = oldestId;

    if (newestId !== prevNewestIdRef.current) {
      const previousId = prevNewestIdRef.current;
      const previousIndex = previousId ? timeline.findIndex((message) => message.id === previousId) : -1;
      const arrived =
        previousId === undefined ? 0 : previousIndex === -1 ? 1 : timeline.length - 1 - previousIndex;

      if (previousId === undefined || nearBottomRef.current) {
        el.scrollTop = el.scrollHeight;
      } else if (arrived > 0) {
        setUnseen((count) => count + arrived);
      }
      prevNewestIdRef.current = newestId;
    }
  }, [timeline, newestId, oldestId]);

  // Keep the bottom pinned during late media loads and mobile viewport changes.
  // Never pull someone away from older messages they are reading.
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    nearBottomRef.current = true;
    const pin = () => {
      if (nearBottomRef.current && !loadingOlderRef.current) el.scrollTop = el.scrollHeight;
    };
    pin();
    const observer = new ResizeObserver(pin);
    observer.observe(el);
    if (el.firstElementChild) observer.observe(el.firstElementChild);
    return () => observer.disconnect();
  }, [kind, id, search]);

  const loadOlder = () => {
    const el = containerRef.current;
    if (el) prevScrollHeightRef.current = el.scrollHeight;
    loadingOlderRef.current = true;
    void fetchNextPage().then((result) => {
      // Nothing was prepended — drop the pending scroll adjustment.
      if (result.isError || !result.data?.pages.at(-1)?.messages.length) {
        loadingOlderRef.current = false;
        prevScrollHeightRef.current = undefined;
      }
    });
  };

  const scrollToNewest = () => {
    const el = containerRef.current;
    if (el) el.scrollTop = el.scrollHeight;
    nearBottomRef.current = true;
    setUnseen(0);
  };

  const handleScroll = () => {
    const el = containerRef.current;
    if (!el) return;
    nearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < NEAR_BOTTOM_THRESHOLD;
    if(nearBottomRef.current)void markVisible();
    if (nearBottomRef.current && unseen > 0) setUnseen(0);
    if (el.scrollTop < NEAR_TOP_THRESHOLD && hasNextPage && !isFetchingNextPage && !loadingOlderRef.current) {
      loadOlder();
    }
  };

  const byId = useMemo(() => new Map(messages.map((m) => [m.messageId, m])), [messages]);
  const quote = replyId && !byId.get(replyId)?.deleted ? byId.get(replyId) : undefined;
  const handleSend = (text: string) => {
    send(text, quote?.messageId);
    setReplyId(undefined);
    nearBottomRef.current = true;
    setUnseen(0);
    requestAnimationFrame(() => {
      const el = containerRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    });
  };

  return (
    <div className={cn("flex min-h-0 min-w-0 flex-col bg-background", className)}>
      <ChatHeader target={{kind,id}} contact={contact} dealId={!embedded && kind === "deal" ? id : undefined}
        onBack={onBack} embedded={embedded}
        onSearch={() => { setSearchOpen(v => !v); setSearch(""); }} />
      {searchOpen && <div className="flex items-center gap-1 border-b p-2"><Input autoFocus value={search} maxLength={200} placeholder={t("searchMessages")} aria-label={t("searchMessages")} onChange={e=>setSearch(e.target.value)}/><Button size="icon" variant="ghost" aria-label={t("cancel")} onClick={()=>{setSearch("");setSearchOpen(false);}}><X size={18}/></Button></div>}
      <div className={cn("flex min-h-0 flex-1 flex-col", WALLPAPER)}>
        <div
          ref={containerRef}
          onScroll={handleScroll}
          className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain [overflow-anchor:none]"
        >
          <div className="flex min-h-full flex-col py-3">
          {hasNextPage && timeline.length > 0 && (
            <div className="flex justify-center pb-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="h-7 gap-1.5 text-xs max-md:h-10"
                onClick={loadOlder}
                disabled={isFetchingNextPage}
              >
                {isFetchingNextPage && <span aria-hidden="true" className="h-3 w-8 animate-pulse rounded-full bg-[#D4E4FF] motion-reduce:animate-none" />}
                {isFetchingNextPage ? t("loadingOlder") : t("loadOlder")}
              </Button>
            </div>
          )}

          {isPending && timeline.length === 0 ? (
            <MessageSkeleton />
          ) : isError && timeline.length === 0 ? (
            <div className="m-auto flex max-w-xs flex-col items-center gap-3 p-6 text-center text-sm text-muted-foreground">
              <MessageCircle aria-hidden="true" />
              <p role="status">{t("loadError")}</p>
              <Button size="sm" variant="outline" onClick={() => void refetch()}>
                {t("retry")}
              </Button>
            </div>
          ) : timeline.length === 0 ? (
            onlyCalls?.length ? onlyCalls : <p className="m-auto p-6 text-center text-sm text-muted-foreground" role="status">
              {t("empty")}
            </p>
          ) : (
            timeline.map((message, index) => (
              <div key={message.id} className="flex flex-col">
                {callCards(index)}
                {(index === 0 ||
                  !isSameDay(new Date(timeline[index - 1].sentAt), new Date(message.sentAt))) && (
                  <DateDivider date={message.sentAt} />
                )}
                {message.senderChange && (
                  <div className="flex justify-center py-2">
                    <span className="rounded-full border bg-background px-3 py-1 text-center text-[11px] font-medium text-muted-foreground">
                      {t("senderChange", { phone: message.senderChange })}
                    </span>
                  </div>
                )}
                <MessageBubble
                  message={message}
                  search={search.trim()}
                  quoted={message.replyToMessageId ? byId.get(message.replyToMessageId) : undefined}
                  sender={message.direction === "inbound"
                    ? contact.name || contact.phone || "WhatsApp"
                    : message.authorName || (message.id.startsWith("pending-") || (userId && message.authorId === userId)
                      ? userName || t("senderSelf") : t("senderUnknown"))}
                  userId={userId}
                  onReply={() => setReplyId(message.messageId)}
                  onChange={(text) => change(message.messageId, text)}
                  chat={{ kind, id }}
                  storageKey={draftKey}
                  own={message.direction === "outbound"}
                  grouped={!message.senderChange && !callCards(index)?.length && isGrouped(timeline[index - 1], message)}
                  onRetry={
                    message.status === "failed" && message.id.startsWith("pending-") && message.text
                      ? () => retry(message.id, message.text ?? "", message.replyToMessageId ?? undefined)
                      : undefined
                  }
                />
                {index === timeline.length-1 && callCards(timeline.length)}
              </div>
            ))
          )}
          </div>
        </div>

        {unseen > 0 && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
            <Button
              type="button"
              size="sm"
              className="pointer-events-auto gap-1.5 shadow-md"
              onClick={scrollToNewest}
            >
              <ArrowDown size={14} aria-hidden="true" />
              {t("newMessages", { count: unseen })}
            </Button>
          </div>
        )}
      </div>

      {query.data?.pages[0]?.hybrid && <HybridRoute route={query.data.pages[0].hybrid} />}
      {draftKey && !query.data?.pages[0]?.hybrid?.blocked && (
        <Composer
          key={draftKey}
          draftKey={draftKey}
          onSend={handleSend}
          quote={quote}
          clearQuote={() => setReplyId(undefined)}
          onFile={async (file, voice) => {
            await sendFile(file, voice, quote?.messageId);
            setReplyId(undefined);
            requestAnimationFrame(scrollToNewest);
          }}
        />
      )}
    </div>
  );
}
