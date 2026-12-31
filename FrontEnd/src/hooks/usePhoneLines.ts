import { useQuery } from "@tanstack/react-query";
import { axiosInstance } from "@/lib/api";

export type PhoneLine = {
  id: string;
  name: string;
  enabled: boolean;
  seen: number | null;
  verified: number | null;
  receiving: boolean;
  online: boolean;
};
export function usePhoneLines(enabled: boolean, interval = 15000) {
  return useQuery({
    queryKey: ["telephony", "connections"],
    enabled,
    queryFn: async ({ signal }) =>
      (await axiosInstance.get<PhoneLine[]>("telephony/connections", { signal })).data,
    refetchInterval: interval,
    retry: 1,
  });
}
