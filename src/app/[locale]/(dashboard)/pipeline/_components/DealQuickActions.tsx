import { useTranslations } from "next-intl";
import { MessageCircle, Phone } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useClientCall } from "@/hooks/useClientCall";
import { buildWhatsAppHref } from "@/lib/dealQuickActions";
import type { DealDetail } from "./types";

export function DealQuickActions({ deal }: { deal: DealDetail }) {
  const t = useTranslations("pipeline");
  const requestCall = useClientCall(deal.contact.phone);
  const whatsAppHref = buildWhatsAppHref(deal.contact.phone);
  if (!requestCall) return null;

  return (
    <div className="md:hidden px-5 py-4 border-b border-border space-y-3">
      <p
        className="text-muted-foreground uppercase"
        style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.06em" }}
      >
        {t("detail.quickActions")}
      </p>

      {/* Call + WhatsApp: only when the contact has a phone */}
      {requestCall && (
        <div className="grid grid-cols-2 gap-2">
          <Button asChild className="h-11 gap-2 text-sm">
            <button type="button" onClick={requestCall}>
              <Phone size={16} />
              {t("detail.call")}
            </button>
          </Button>
          {whatsAppHref && (
            <Button asChild variant="outline" className="h-11 gap-2 text-sm">
              <a href={whatsAppHref} target="_blank" rel="noopener noreferrer">
                <MessageCircle size={16} style={{ color: "#25D366" }} />
                {t("detail.whatsapp")}
              </a>
            </Button>
          )}
        </div>
      )}

    </div>
  );
}
