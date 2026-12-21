"use client";

import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { useTranslations } from "next-intl";
import { CallContext } from "@/hooks/useClientCall";
import { tenantService } from "@/services/tenant.service";
import { buildSipHref, buildTelHref, buildZoiperHref } from "@/lib/dealQuickActions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";

export function ClientCallProvider({ children }: { children: ReactNode }) {
  const [number, setNumber] = useState("");
  return (
    <CallContext.Provider value={setNumber}>
      {children}
      {number && <CallDialog number={number} close={() => setNumber("")} />}
    </CallContext.Provider>
  );
}

function CallDialog({ number, close }: { number: string; close: () => void }) {
  const t = useTranslations("chat.whatsapp");
  // Verify the current company policy on every open, including after a role change.
  const policy = useQuery({
    queryKey: ["tenant", "me", "callMode", number], queryFn: tenantService.get,
    gcTime: 0, refetchOnMount: "always", retry: 1, networkMode: "always",
  });
  const mode = policy.isSuccess && !policy.isFetching ? policy.data.callMode : undefined;
  const sip = mode === "sip" || mode === "both" ? buildSipHref(number) : null;
  const mobile = mode === "mobile" || mode === "both" ? buildTelHref(number) : null;
  const zoiper = sip && /Android/i.test(navigator.userAgent) ? buildZoiperHref(number) : null;
  const [choice, setChoice] = useState("");
  const methods = [
    { href: zoiper, label: "Zoiper" },
    { href: sip, label: zoiper ? "PortSIP / SIP" : "SIP (Zoiper / PortSIP)" },
    { href: mobile, label: t("callMobile") },
  ].filter(method => method.href);
  const href = methods.find(method => method.href === choice)?.href ?? methods[0]?.href;

  return (
    <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent showCloseButton={false} aria-describedby={undefined} className="gap-4 rounded-2xl p-5 text-center sm:max-w-xs">
        <DialogTitle className="text-xl font-semibold tabular-nums">{number}</DialogTitle>
        {policy.isFetching ? (
          <Loader2 aria-label={t("callConfirm")} className="mx-auto size-5 animate-spin" />
        ) : !href ? (
          <p role="alert">{t(mode ? "invalidPhone" : "callUnavailable")}</p>
        ) : methods.length > 1 && (
          <select aria-label={t("callHint")} value={href} onChange={event => setChoice(event.target.value)}
            className="h-11 w-full rounded-xl border border-[#DCE7F5] bg-[#F8FBFF] px-3 text-base text-[#1A1A18]">
            {methods.map(method => (
              <option key={method.href} value={method.href!}>{method.label}</option>
            ))}
          </select>
        )}
        <div className="flex gap-2">
          <Button variant="outline" className="h-11 flex-1 rounded-xl" onClick={close}>{t("cancel")}</Button>
          {href && (
            <Button asChild className="h-11 flex-1 rounded-xl bg-[#2754AE] text-white hover:bg-[#1E438D]">
              <a href={href} onClick={close}>{t("call")}</a>
            </Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
