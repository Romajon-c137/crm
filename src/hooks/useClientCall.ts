"use client";

import { createContext, useContext, type MouseEvent } from "react";
import { buildTelHref } from "@/lib/dealQuickActions";
import { kyrgyzLocalPhone } from "@/lib/kyrgyz-phone";

export const CallContext = createContext<((number: string) => void) | null>(null);

export function useClientCall(phone: string | null | undefined) {
  const open = useContext(CallContext);
  const number = kyrgyzLocalPhone(phone) ?? buildTelHref(phone)?.slice(4);
  if (!open || !number) return undefined;
  return (event: MouseEvent) => {
    event.stopPropagation();
    open(number);
  };
}
