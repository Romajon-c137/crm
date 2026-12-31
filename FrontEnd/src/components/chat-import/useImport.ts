import { toast } from "sonner";
import { useText } from "@/components/wa-calls/phone";
import { useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { axiosInstance } from "@/lib/api";

export type Target = { kind: "contact" | "deal"; id: string };
export type Job = {
  scope: string;
  id: string;
  channelId: string;
  phase: "listing" | "reading" | "saving" | "done" | "failed";
  total: number;
  scanned: number;
  chats: number;
  fetched: number;
  processed: number;
  added: number;
  skipped: number;
};
type Result = { job: Job | null };
type Channels = {
  active?: string;
  channels: {
    provider: string;
    ready: boolean;
    phone: string;
    channelId: string;
  }[];
};
const running = (job?: Job | null) =>
  !!job && job.phase !== "done" && job.phase !== "failed";

export function useImport(tenantId: string, target?: Target) {
  const t = useText();
  const client = useQueryClient();
  const key = ["chat-import", tenantId];
  const [visible, show] = useState<string>();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState(false);
  const channels = useQuery({
    queryKey: ["inbox-channels", tenantId, "import"],
    queryFn: async ({ signal }) =>
      (await axiosInstance.get<Channels>("inbox/channels", { signal })).data,
    refetchInterval: 10000,
    staleTime: 0,
  });
  const line = channels.data?.channels.find(
    (c) => c.provider === "astra" && c.channelId === channels.data?.active,
  );
  const status = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) =>
      (await axiosInstance.get<Result>("inbox/import", { signal })).data,
    refetchInterval: (q) => (running(q.state.data?.job) ? 1000 : false),
    refetchIntervalInBackground: true,
    staleTime: 0,
    retry: false,
  });
  const scope = target ? target.kind + ":" + target.id : "existing";
  const current = status.data?.job;
  const job = current?.scope === scope ? current : null;
  useEffect(() => {
    if (running(job)) show(job!.id);
    if (job && !running(job) && visible === job.id) {
      for (const prefix of ["wazzup-clients", "wazzup-messages", "contacts", "campaigns", "chat-contacts"])
        void client.invalidateQueries({ queryKey: [prefix] });
    }
  }, [job, visible, client]);

  async function start() {
    if (!line?.ready || starting || running(job)) return;
    setStarting(true);
    setError(false);
    try {
      await client.cancelQueries({ queryKey: key });
      const { data } = await axiosInstance.post<{ job: Job }>("inbox/import", {
        channelId: line.channelId,
        target,
      });
      await client.cancelQueries({ queryKey: key });
      client.setQueryData(key, data);
      show(data.job.id);
    } catch {
      setError(true);
      if (target)
        toast.error(
          t(
            "Не удалось начать импорт. Проверьте канал и повторите попытку.",
            "Could not start import. Check the channel and retry.",
          ),
        );
      await status.refetch();
    } finally {
      setStarting(false);
    }
  }
  return {
    job,
    line,
    start,
    starting,
    close: () => show(undefined),
    open: !!job && (running(job) || visible === job.id),
    pending:
      status.isPending || channels.isPending || (running(current) && !job),
    error: error || status.isError || channels.isError,
    reconnecting: status.isError,
  };
}
