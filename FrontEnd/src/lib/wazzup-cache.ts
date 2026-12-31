import { useQuery, useQueryClient, type InfiniteData, type QueryClient } from "@tanstack/react-query";
import { axiosInstance } from "@/lib/api";
import type { WazzupMessage, WazzupMessagesPage } from "@/components/whatsapp-chat/types";

const PREFIX = "crm-chat:v1:";
const lifetime = 30 * 60_000;
export const chatPolicy = {
  staleTime: 5 * 60_000,
  gcTime: lifetime,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
};

export type ChatClient = {
  id: string; name: string; phone: string | null; dealId: string; ownerId?: string;
  avatarUrl?: string | null; unreadCount?: number;
  lastMessage?: {text: string | null; type?: string; deleted?: boolean; direction?: string; status?: string | null; sentAt?: string} | null;
};

type Versioned<T> = T & { _version?: string };
type Delta<T> = Array<number | { row: T; version: string }>;

// Session snapshots are hints only. Never display them until the authorized
// server response confirms the exact versions still visible to this user.
function snapshot<T>(key: string): Versioned<T>[] {
  try {
    const entry = JSON.parse(sessionStorage.getItem(key) ?? "null");
    if (entry?.expires > Date.now() && Array.isArray(entry.rows)) return entry.rows;
    sessionStorage.removeItem(key);
  } catch { /* Private browsing or storage disabled. */ }
  return [];
}

function remember(key: string, rows: unknown[]) {
  try {
    const value = JSON.stringify({ expires: Date.now() + lifetime, rows });
    if (value.length > 400_000) return;
    const keys = Object.keys(sessionStorage).filter(k => k.startsWith(PREFIX));
    if (keys.length >= 12 && !keys.includes(key)) sessionStorage.removeItem(keys[0]);
    sessionStorage.setItem(key, value);
  } catch { /* React Query remains available without storage. */ }
}

export function clearChatSnapshots() {
  try {
    for (const key of Object.keys(sessionStorage)) if (key.startsWith(PREFIX)) sessionStorage.removeItem(key);
  } catch { /* No session storage. */ }
}

function versions<T>(rows: Versioned<T>[]) {
  return rows.filter(r => typeof r?._version === "string" && /^[\w-]{22}$/.test(r._version)).slice(0, 3000);
}
function merge<T>(old: Versioned<T>[], changes: Delta<T>) {
  return changes.map(item => {
    if (typeof item !== "number") return { ...item.row, _version: item.version };
    if (!old[item]) throw new Error("Invalid chat cache reference");
    return old[item];
  });
}

export function useChatClients(tenant?: string, user?: string) {
  const client = useQueryClient();
  const queryKey = ["wazzup-clients", tenant, user];
  return useQuery({
    ...chatPolicy, queryKey, enabled: Boolean(tenant && user),
    refetchOnWindowFocus: true, refetchOnReconnect: true, refetchInterval: 5 * 60_000,
    queryFn: async ({ signal }) => {
      const key = PREFIX + JSON.stringify(queryKey);
      const old = versions(client.getQueryData<Versioned<ChatClient>[]>(queryKey) ?? snapshot<ChatClient>(key));
      const { data } = await axiosInstance.post<Delta<ChatClient>>("inbox/clients/sync",
        { known: old.map(r => r._version) }, { signal });
      const rows = merge(old, data);
      if (!signal.aborted) remember(key, rows);
      return rows;
    },
  });
}

export async function messagePage(client: QueryClient, queryKey: readonly unknown[], beforeId: string | undefined, signal: AbortSignal): Promise<WazzupMessagesPage> {
  const [, , , kind, id, search] = queryKey;
  const key = PREFIX + JSON.stringify(queryKey);
  const pages = client.getQueryData<InfiniteData<WazzupMessagesPage>>(queryKey)?.pages;
  const all = pages?.flatMap(p => p.messages) ?? (search || beforeId ? [] : snapshot<WazzupMessage>(key));
  const start = beforeId ? all.findIndex(m => m.id === beforeId) + 1 : 0;
  const old = versions<WazzupMessage>(all.slice(start, start + 50));
  const { data } = await axiosInstance.post<{ key: string; hybrid?: WazzupMessagesPage["hybrid"]; rows: Delta<WazzupMessage>; hasMore: boolean }>(
    "inbox/messages/sync", { kind, id, search, beforeId, limit: 50, known: old.map(m => m._version) }, { signal },
  );
  const messages = merge(old, data.rows);
  if (!beforeId && !search && !signal.aborted) remember(key, messages);
  return { messages, hasMore: data.hasMore, key: data.key, hybrid: data.hybrid };
}
