"use client";

import { useSyncExternalStore } from "react";
import { buildSipHref, buildTelHref, buildZoiperHref } from "@/lib/dealQuickActions";

const subscribe = () => () => {};
const getServerSnapshot = () => false;
const getAndroidSnapshot = () => /Android/i.test(navigator.userAgent);

export function useClientCall(phone: string | null | undefined, desktopProtocol: "sip" | "tel" = "tel") {
  const isAndroid = useSyncExternalStore(subscribe, getAndroidSnapshot, getServerSnapshot);
  const href = isAndroid ? buildZoiperHref(phone)
    : desktopProtocol === "sip" ? buildSipHref(phone) : buildTelHref(phone);
  return { href, isAndroid };
}
