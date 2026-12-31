import type { ChatClient } from "@/lib/wazzup-cache";
import { threads, type Thread } from "./MetaInbox";

export type Channel = "WhatsApp" | "Telegram";
export type Scope = "all" | "unread";
export type Row = {
  key: string;
  channel: Channel;
  name: string;
  info: string;
  at: number;
  unread: number;
  client?: ChatClient;
  thread?: Thread;
  dealId?: string;
  avatar?: string | null;
};
type Feed = Thread["messages"];
const digits = (value?: string | null) => (value?.replace(/\D/g, "") || "").replace(/^0?([1-9]\d{8})$/, "996$1");
export const clientKey = (c: ChatClient) => "w:" + (digits(c.phone) || c.id);

export function conversations(
  clients: ChatClient[],
  connected: boolean,
  meta: Feed,
  tg: Feed,
  reads: Record<string, number>,
) {
  const byId = new Map(clients.map((c) => [c.id, c]));
  const phones = new Map<string, ChatClient | null>();
  const rows = new Map<string, Row>();
  for (const c of clients) {
    const phone = digits(c.phone);
    if (!phone) continue;
    phones.set(phone, phones.has(phone) ? null : c);
    if (!connected || !c.lastMessage) continue;
    const key = clientKey(c);
    const at = Date.parse(c.lastMessage.sentAt || "") || 0;
    if ((rows.get(key)?.at ?? -1) >= at) continue;
    rows.set(key, {
      key,
      channel: "WhatsApp",
      client: c,
      dealId: c.dealId,
      avatar: c.avatarUrl,
      name: c.name || c.phone || "—",
      info: c.phone || "",
      at,
      unread: c.unreadCount || 0,
    });
  }
  for (const [source, feed] of [
    ["Meta", meta],
    ["Telegram", tg],
  ] as const) {
    for (const thread of threads([...feed].sort((a, b) => a.at - b.at))) {
      const key = source + ":" + thread.key;
      const { last, messages } = thread;
      if (source === "Meta" && last.hybrid && rows.has("w:" + digits(last.peer))) continue;
      const contactId = messages.find((m) => m.contactId)?.contactId;
      // Telegram peer IDs can look like telephone numbers.
      const c =
        source === "Telegram"
          ? contactId
            ? byId.get(contactId)
            : undefined
          : phones.get(digits(last.peer));
      const seen = reads[key] ?? 0;
      rows.set(key, {
        key,
        channel: source === "Telegram" ? "Telegram" : "WhatsApp",
        thread,
        avatar: c?.avatarUrl,
        name: c?.name || thread.title,
        info: last.peer + " · " + last.line,
        at: last.at,
        unread: messages.filter((m) => !m.outgoing && m.at > seen).length,
        dealId: c?.dealId,
      });
    }
  }
  return Array.from(rows.values()).sort(
    (a, b) => b.at - a.at || a.key.localeCompare(b.key),
  );
}
export function matches(
  r: Row,
  channel: Channel | "",
  scope: Scope,
  search: string,
) {
  if (channel && channel !== r.channel) return false;
  if (scope === "unread" && !r.unread) return false;
  const q = search.trim().toLowerCase();
  return (
    !q ||
    [r.name, r.info, r.client?.lastMessage?.text, r.thread?.last.text].some(
      (x) => x?.toLowerCase().includes(q),
    ) ||
    (/^[+() .\d-]+$/.test(q) &&
      !!digits(q) &&
      digits(r.info).includes(digits(q)))
  );
}
