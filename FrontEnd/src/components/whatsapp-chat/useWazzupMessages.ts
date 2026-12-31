"use client";

import { toast } from "sonner";
import { useApiError } from "@/hooks/useApiError";

import { useCallback, useMemo, useRef, useState } from "react";
import { InfiniteData, useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useMe } from "@/hooks/useAuth";
import { axiosInstance } from "@/lib/api";
import type { PendingWazzupMessage, WazzupChatRef, WazzupMessage, WazzupMessagesPage } from "./types";

import { chatPolicy, messagePage } from "@/lib/wazzup-cache";

function isSameMessage(left: WazzupMessage, right: WazzupMessage) {
  return left.id === right.id || left.messageId === right.messageId;
}

// Newest message goes to the front of the first page. The socket may deliver
// the same message before the POST response lands, so duplicates are skipped.
function insertIntoPages(data: InfiniteData<WazzupMessagesPage> | undefined, message: WazzupMessage) {
  if (!data || data.pages.length === 0) return data;
  if (data.pages.some((page) => page.messages.some((item) => isSameMessage(item, message)))) {
    return data;
  }
  const [first, ...rest] = data.pages;
  return {
    ...data,
    pages: [{ ...first, messages: [message, ...first.messages] }, ...rest],
  };
}

/**
 * History and sending for one WhatsApp conversation. The cache key follows the
 * contract (К6) and the socket's `wazzupMessage` event invalidates it, so
 * messages arriving while the chat is open show up without a reload.
 * Optimistic bubbles live in local state instead of the query cache: a
 * refetch (socket invalidation, reconnect) must not wipe an unsent message.
 */
export function useWazzupMessages({ kind, id,search }: WazzupChatRef & {search?:string}) {
  const apiError = useApiError();
  const queryClient = useQueryClient();
  const { data: me } = useMe();
  const queryKey = useMemo(
    () => ["wazzup-messages", me?.tenantId, me?.id, kind, id,search] as const,
    [me?.tenantId, me?.id, kind, id,search],
  );
  const draftKey = me ? JSON.stringify(queryKey.slice(0,5)) : null;
  const [pending, setPending] = useState<PendingWazzupMessage[]>([]);
  const tempCounter = useRef(0);

  const query = useInfiniteQuery({
    queryKey,
    enabled: Boolean(me),
    ...chatPolicy,
    queryFn: ({ pageParam, signal }) => messagePage(queryClient, queryKey, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.hasMore && lastPage.messages.length > 0
        ? lastPage.messages[lastPage.messages.length - 1].id
        : undefined,
  });

  const conversation = query.data?.pages[0]?.key;
  const deliver = useCallback(
    async (tempId: string, text: string, replyToMessageId?: string) => {
      try {
        const { data } = await axiosInstance.post<WazzupMessage>("inbox/messages", {
          kind,
          id,
          text,
          conversation,
          replyToMessageId,
        });
        setPending((list) => list.filter((item) => item.id !== tempId));
        queryClient.setQueryData<InfiniteData<WazzupMessagesPage>>(queryKey, (old) =>
          insertIntoPages(old, data),
        );
        void queryClient.invalidateQueries({ queryKey });
        void queryClient.invalidateQueries({ queryKey: ["wazzup-clients"] });
      } catch (error) {
        void queryClient.invalidateQueries({ queryKey });
        const reason = apiError(error);
        if (reason) toast.error(reason);
        setPending((list) => list.map((item) => (item.id === tempId ? { ...item, status: "failed" } : item)));
      }
    },
    [id, kind, queryClient, queryKey, conversation, apiError],
  );

  const send = useCallback(
    (text: string, replyToMessageId?: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      tempCounter.current += 1;
      const draft: PendingWazzupMessage = {
        id: `pending-${Date.now()}-${tempCounter.current}`,
        text: trimmed,
        replyToMessageId,
        sentAt: new Date().toISOString(),
        status: "sending",
      };
      setPending((list) => [...list, draft]);
      void deliver(draft.id, trimmed, replyToMessageId);
    },
    [deliver],
  );

  const retry = useCallback(
    (tempId: string, text: string, replyToMessageId?: string) => {
      setPending((list) =>
        list.map((item) =>
          item.id === tempId && item.status === "failed" ? { ...item, status: "sending" } : item,
        ),
      );
      void deliver(tempId, text, replyToMessageId);
    },
    [deliver],
  );

  // Pages are newest-first; flatten, drop overlaps and reverse into reading order.
  const messages = useMemo(() => {
    const flat = query.data?.pages.flatMap((page) => page.messages) ?? [];
    const seen = new Set<string>();
    const unique = flat.filter((message) => {
      if (seen.has(message.id) || seen.has(message.messageId)) return false;
      seen.add(message.id);
      seen.add(message.messageId);
      return true;
    });
    return unique.reverse();
  }, [query.data]);

  const pendingMessages = useMemo<WazzupMessage[]>(
    () =>
      pending.map((item) => ({
        id: item.id,
        messageId: item.id,
        direction: "outbound",
        type: "text",
        text: item.text,
        mediaUrl: null,
        status: item.status,
        replyToMessageId: item.replyToMessageId ?? null,
        sentAt: item.sentAt,
        edited: false,
        deleted: false,
      })),
    [pending],
  );

  async function sendFile(file: File, voice: boolean, replyToMessageId?: string) {
    const form = new FormData();
    if (conversation) form.append("conversation", conversation);
    form.append("kind", kind);
    form.append("id", id);
    form.append("voice", voice ? "1" : "0");
    form.append("name", file.name);
    form.append("file", file);
    if (replyToMessageId) form.append("replyToMessageId", replyToMessageId);
    const { data } = await axiosInstance.post<WazzupMessage>("inbox/messages/media", form, {
      headers: { "Content-Type": "multipart/form-data" },
      timeout: 90000,
    });
    queryClient.setQueryData<InfiniteData<WazzupMessagesPage>>(queryKey, (old) => insertIntoPages(old, data));
    void queryClient.invalidateQueries({ queryKey });
    void queryClient.invalidateQueries({ queryKey: ["wazzup-clients"] });
  }

  async function change(messageId: string, text?: string) {
    const params = { kind, id, messageId };
    if (text === undefined) await axiosInstance.delete("inbox/messages", { params });
    else await axiosInstance.patch("inbox/messages", { ...params, text });
    void queryClient.invalidateQueries({ queryKey: queryKey.slice(0, 5) });
    void queryClient.invalidateQueries({ queryKey: ["wazzup-clients"] });
  }
  return { query, messages, pendingMessages, send, retry, draftKey, sendFile, change, userId: me?.id, userName: me?.name };
}
