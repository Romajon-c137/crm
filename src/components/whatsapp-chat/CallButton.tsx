"use client";

import { Phone } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { useClientCall } from "@/hooks/useClientCall";

export function CallButton({ phone }: { phone?: string | null }) {
  const t = useTranslations("chat.whatsapp");
  const requestCall = useClientCall(phone);
  return (
    <Button size="icon" variant="ghost" disabled={!requestCall}
      title={requestCall ? t("call") : t("invalidPhone")} aria-label={t("call")} onClick={requestCall}>
      <Phone size={19} />
    </Button>
  );
}
