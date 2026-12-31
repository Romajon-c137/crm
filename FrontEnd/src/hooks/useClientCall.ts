"use client";

import { createContext, useContext, type MouseEvent } from "react";
import { buildTelHref } from "@/lib/dealQuickActions";
import { kyrgyzLocalPhone } from "@/lib/kyrgyz-phone";

export type CallContact = { name?: string; avatar?: string | null };
export type CallRequest = CallContact & { number: string; phone: string };
export const CallContext = createContext<((request: CallRequest) => void) | null>(null);

export function useClientCall(phone: string | null | undefined, contact?: CallContact) {
  const open = useContext(CallContext);
  const number = kyrgyzLocalPhone(phone) ?? buildTelHref(phone)?.slice(4);
  if (!open || !number) return undefined;
  return (event: MouseEvent) => {
    event.stopPropagation();
    open({ ...contact, number, phone: phone || number });
  };
}
