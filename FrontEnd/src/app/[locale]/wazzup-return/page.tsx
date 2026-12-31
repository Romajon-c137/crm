"use client";

import { Suspense, useEffect } from "react";
import { useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";

function WazzupReturn() {
  const t = useTranslations("settings.wazzup");
  const params = useSearchParams();
  const popup = params.get("popup");
  const connected = params.get("wazzup") === "connected";

  useEffect(() => {
    if (!popup || !/^[0-9a-f-]{36}$/i.test(popup)) return;
    const channel = new BroadcastChannel(`wazzup:${popup}`);
    channel.postMessage({ connected });
    channel.close();
    window.close();
  }, [connected, popup]);

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col items-center justify-center gap-4 px-6 text-center">
      <h1 className="text-xl font-semibold">{t(connected ? "signedIn" : "oauthError")}</h1>
      <Button variant="outline" onClick={() => window.close()}>{t("closeWindow")}</Button>
    </main>
  );
}

export default function WazzupReturnPage() {
  return <Suspense><WazzupReturn /></Suspense>;
}
