"use client";

import { useEffect, useState } from "react";
import { useText } from "@/components/wa-calls/phone";
import type { WazzupMessagesPage } from "./types";

export function HybridRoute({ route }: { route: NonNullable<WazzupMessagesPage["hybrid"]> }) {
  const t = useText();
  const [now, setNow] = useState(Date.now);
  const until = route.until ?? 0;
  useEffect(() => {
    if (until <= now) return;
    const timer = setTimeout(() => setNow(Date.now()), Math.min(30000, until - now));
    return () => clearTimeout(timer);
  }, [until, now]);
  const minutes = Math.ceil((until - now) / 60000);
  const time = Math.floor(minutes / 60) + ":" + String(minutes % 60).padStart(2, "0");
  return (
    <div className="border-t bg-card px-3 py-1 text-xs text-muted-foreground">
      {route.blocked
        ? t("Отправка приостановлена. Проверьте подключения WhatsApp.", "Sending paused. Check WhatsApp connections.")
        : minutes > 0
          ? t("Meta · осталось ", "Meta · time left ") + time
          : t("AstraCalls · окно Meta закрыто", "AstraCalls · Meta window closed")}
    </div>
  );
}
