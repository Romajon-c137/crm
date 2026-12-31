"use client";

import { WhatsAppProvider, Dial } from "@/components/wa-calls/phone";
import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Phone } from "lucide-react";
import { useTranslations } from "next-intl";
import { CallContext, type CallRequest } from "@/hooks/useClientCall";
import { tenantService } from "@/services/tenant.service";
import { buildSipHref, buildTelHref, buildZoiperHref } from "@/lib/dealQuickActions";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogHeader, DialogDescription, DialogFooter } from "@/components/ui/dialog";

export function ClientCallProvider({ children }: { children: ReactNode }) {
  const [request, setRequest] = useState<CallRequest>();
  return (
    <CallContext.Provider value={setRequest}>
      <WhatsAppProvider>{children}{request && <CallDialog {...request} close={() => setRequest(undefined)} />}</WhatsAppProvider>
    </CallContext.Provider>
  );
}

function CallDialog({ phone, number, name, avatar, close }: CallRequest & { close: () => void }) {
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
  const methods = [
    { href: zoiper, label: "Zoiper" },
    { href: sip, label: zoiper ? "PortSIP / SIP" : "SIP (Zoiper / PortSIP)" },
    { href: mobile, label: t("callMobile") },
  ].filter(method => method.href);

  return (
    <Dialog open onOpenChange={open => { if (!open) close(); }}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("call")}</DialogTitle>
          <DialogDescription>
            {name && name !== phone && <span className="block break-words">{name}</span>}
            <span dir="ltr">{phone}</span>
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-2 md:gap-4">
          <Dial phone={phone} name={name} avatar={avatar} close={close} showLabels />
          {policy.isFetching ? (
            <Loader2 aria-label={t("callConfirm")} className="mx-auto size-5 animate-spin" />
          ) : methods.length ? methods.map(method => (
            <Button key={method.href} variant="outline" asChild>
              <a href={method.href!} onClick={close}><Phone />{method.label}</a>
            </Button>
          )) : <p role="alert">{t(mode ? "invalidPhone" : "callUnavailable")}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={close}>{t("cancel")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
