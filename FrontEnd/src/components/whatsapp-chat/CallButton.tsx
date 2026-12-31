"use client";

import { Phone } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { useClientCall, type CallContact } from "@/hooks/useClientCall";

export function CallButton({ phone, ...contact }: CallContact & { phone?: string | null }) {
  const t = useTranslations("chat.whatsapp");
  const requestCall = useClientCall(phone, contact);
  return (
    <Button type="button" size="icon" variant="secondary" disabled={!requestCall}
      aria-label={t("call")} title={requestCall ? t("call") : t("invalidPhone")} onClick={requestCall}>
      <Phone size={19} />
    </Button>
  );
}
