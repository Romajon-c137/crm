"use client";

import { usePhone } from "@/components/wa-calls/phone";
import { History } from "@/components/wa-calls/history";
import { useSwipeTabs } from "@/hooks/useSwipeTabs";
import { useState, useSyncExternalStore } from "react";
import { ChevronDown } from "lucide-react";
import { CallJournal } from "../../calls/CallJournal";
import { usePhoneLines } from "@/hooks/usePhoneLines";
import { useMe } from "@/hooks/useAuth";
import { useLocale, useTranslations } from "next-intl";
import {
  MobileDetailTabs,
  type MobileDetailTab,
} from "@/components/mobile-detail-tabs";
import { Button } from "@/components/ui/button";
import { isPhoneViewport, PHONE_MEDIA_QUERY } from "@/lib/viewport";
import { cn } from "@/lib/utils";
import { DealLeftPanel } from "./DealLeftPanel";
import { DealRightPanel } from "./DealRightPanel";
import { DealChatPanel } from "./DealChatPanel";
import type { DealDetail } from "./types";

function subscribePhone(change: () => void) {
  const media = window.matchMedia(PHONE_MEDIA_QUERY);
  media.addEventListener("change", change);
  return () => media.removeEventListener("change", change);
}

export function DealPanels({
  deal,
  canChat,
}: {
  deal: DealDetail;
  canChat: boolean;
}) {
  const t = useTranslations();
  const ru = useLocale() === "ru";
  const wa = usePhone();
  const hasPhone = usePhoneLines(!!useMe().data).data?.some(
    (line) => line.enabled && line.verified,
  );
  const hasCalls = hasPhone || wa.line?.enabled;
  const [selected, choose] = useState(canChat ? "chat" : "history");
  const current =
    (selected === "chat" && !canChat) || (selected === "calls" && !hasCalls)
      ? "history"
      : selected;
  const tabs = [
    ...(canChat ? [["chat", t("sidebar.nav.chat")]] : []),
    ...(hasCalls ? [["calls", t("telephony.title")]] : []),
    ["history", ru ? "История" : "History"],
  ];

  const mobile = useSyncExternalStore(
    subscribePhone,
    isPhoneViewport,
    () => true,
  );
  const [tab, setTab] = useState<MobileDetailTab>("info");
  const [historyOpen, setHistoryOpen] = useState(false);
  const showChat = mobile && canChat && tab === "activity";

  function select(next: MobileDetailTab) {
    setTab(next);
  }

  const swipe = useSwipeTabs(
    showChat ? 1 : 0,
    mobile && canChat ? 2 : 1,
    (next) => select(next ? "activity" : "info"),
    true,
  );
  const history = (
    <>
      <Button
        type="button"
        variant="ghost"
        className="h-12 shrink-0 justify-between rounded-none border-t px-4"
        aria-expanded={historyOpen}
        aria-controls="deal-history-panel"
        onClick={() => setHistoryOpen((open) => !open)}
      >
        {t("pipeline.card.timeline")}
        <ChevronDown
          className={cn("transition-transform", historyOpen && "rotate-180")}
          aria-hidden
        />
      </Button>
      <div id="deal-history-panel" hidden={!historyOpen} className="shrink-0">
        {historyOpen && (
          <DealRightPanel deal={deal} className="overflow-visible" />
        )}
      </div>
    </>
  );

  return (
    <>
      {canChat && (
        <MobileDetailTabs
          value={tab}
          onChange={select}
          activityLabel={t("sidebar.nav.chat")}
        />
      )}
      <div className="relative flex min-h-0 flex-1 overflow-clip">
        <div
          {...swipe}
          className={cn(
            "relative min-w-0 flex flex-1 min-h-0",
            mobile && canChat && "[touch-action:pan-y_pinch-zoom]",
          )}
          style={showChat ? { transform: "translate3d(-100%,0,0)" } : undefined}
        >
          <DealLeftPanel
            deal={deal}
            inactive={showChat}
            className="max-md:pb-[var(--nav-clearance)]"
          >
            {mobile && history}
            {mobile && <History dealId={deal.id} />}
          </DealLeftPanel>
          <section
            inert={mobile && !showChat}
            data-deal-conversation={showChat || undefined}
            className="flex min-h-0 min-w-0 flex-1 flex-col bg-background md:overflow-y-auto max-md:absolute max-md:inset-y-0 max-md:left-full max-md:w-full"
          >
            {!mobile && (
              <nav className="flex shrink-0 border-b px-3 gap-2">
                {tabs.map(([key, name]) => (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={current === key}
                    onClick={() => choose(key)}
                    className={cn(
                      "py-3 px-4 text-sm font-medium border-b-2",
                      current === key
                        ? "border-primary text-primary"
                        : "border-transparent text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {name}
                  </button>
                ))}
              </nav>
            )}
            {canChat && (
              <div
                hidden={!mobile && current !== "chat"}
                className="min-h-0 flex-1"
              >
                <DealChatPanel
                  id={deal.id}
                  contact={deal.contact}
                  active={mobile ? showChat : current === "chat"}
                  onBack={() => select("info")}
                />
              </div>
            )}
            {!mobile && current === "history" && <DealRightPanel deal={deal} />}
            {!mobile && current === "calls" && <History dealId={deal.id} />}
            {!mobile && current === "calls" && hasPhone && deal.contact.id && (
              <CallJournal key={deal.contact.id} contactId={deal.contact.id} />
            )}
          </section>
        </div>
      </div>
    </>
  );
}
