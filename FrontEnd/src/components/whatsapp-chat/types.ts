// Shapes of the WhatsApp chat API described in the WV-0001 ↔ WV-0002 contract
// (К2–К3): history pages come newest-first, sending returns the stored message.
export type WazzupChatKind = "deal" | "contact";

export type WazzupChatRef = {
  kind: WazzupChatKind;
  id: string;
};

export type WazzupMessage = {
  senderChange?: string;
  sentVia?: string | null;
  authorName?: string | null;
  authorId?: string | null;
  mediaName?: string | null;
  mediaMime?: string | null;
  mediaBytes?: number | null;
  id: string;
  messageId: string;
  direction: "inbound" | "outbound";
  type: string;
  text: string | null;
  mediaUrl: string | null;
  status: string | null;
  replyToMessageId: string | null;
  sentAt: string;
  edited: boolean;
  deleted: boolean;
};

export type WazzupMessagesPage = {
  messages: WazzupMessage[];
  hasMore: boolean;
  key?: string;
  hybrid?: { until?: number; blocked?: boolean };
};

/** A message the user sent but the server has not confirmed yet. */
export type PendingWazzupMessage = {
  replyToMessageId?: string;
  id: string;
  text: string;
  sentAt: string;
  status: "sending" | "failed";
};
