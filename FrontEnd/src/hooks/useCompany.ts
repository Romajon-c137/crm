"use client";

import { useQuery } from "@tanstack/react-query";
import { useLocale } from "next-intl";
import { axiosInstance } from "@/lib/api";
import { useMe } from "@/hooks/useAuth";
import { formatCurrency } from "@/lib/helper";

export type Hours = { start: number; end: number; days: number[] };
export type Company = Hours & { currency: string };
export type Marketing = Hours & {
  min: number;
  max: number;
  templates: { name: string; text: string }[];
};

export function useCompany() {
  const { data: me } = useMe();
  return useQuery({
    queryKey: ["company-hours", me?.tenantId],
    enabled: !!me?.tenantId,
    queryFn: async () =>
      (await axiosInstance.get<Company | null>("workspace-settings/company"))
        .data || null,
    staleTime: 300000,
    retry: false,
  });
}
export function useMoney() {
  const { data } = useCompany();
  const locale = useLocale();
  return (value: number) =>
    formatCurrency(
      value,
      locale === "ru" ? "ru-KG" : "en-US",
      data?.currency ?? "KGS",
    );
}
