"use client";
import { useState, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import { usePhone, useText } from "@/components/wa-calls/phone";
import { CallJournal } from "./CallJournal";

export default function CallsPage() {
  const params = useSearchParams();
  const target = params.get("waCall");
  const showAll = params.get("journal") === "whatsapp";
  const callId =
    target && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(target)
      ? target
      : undefined;
  const highlight = params.get("highlight");
  const at = Number(params.get("at"));
  const jump = showAll && highlight && /^[a-f0-9-]{36}$/i.test(highlight) && at > 0 && at <= 8640000000000000
    ? { id: highlight, at } : undefined;
  const [choice, select] = useState<boolean>();
  const { line } = usePhone();
  const t = useText();
  const [focused, focus] = useState(callId);
  useEffect(() => {
    focus(callId);
    select(undefined);
  }, [callId, showAll]);
  if (!line?.enabled) return <CallJournal />;
  const wa = choice ?? (!!focused || showAll || line.state === "ready");
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-muted/30">
      <div className="mx-auto flex w-full max-w-4xl gap-2 px-2.5 pt-2.5 md:px-4 md:pt-4">
        <Button
          variant={wa ? "outline" : "default"}
          onClick={() => select(false)}
        >
          {t("Телефония", "Telephony")}
        </Button>
        <Button
          variant={wa ? "default" : "outline"}
          onClick={() => {
            focus(undefined);
            select(true);
          }}
        >
          WhatsApp
        </Button>
      </div>
      {wa ? (
        <CallJournal key={focused ?? jump?.id ?? "all"} jumpTo={jump} whatsapp focused={focused} />
      ) : (
        <CallJournal key="pbx" />
      )}
    </div>
  );
}
