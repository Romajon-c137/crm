export const CHAT_WINDOW_EVENT = 'inbox.window'
export const CHAT_READ_EVENT = 'inbox.read'
export const CHAT_MESSAGE_EVENT = 'inbox.message'

// Internal event: carries the whole message for pushes and logs.
export type ChatEvent = {
  tenantId: string
  channelId: string
  phone: string
  messageId: string
  message: ChatMessage
}

// Shape returned by GET/POST inbox/messages.
export type ChatMessage = {
  sentVia?: string | null
  authorId?: string | null
  mediaName?: string | null
  mediaMime?: string | null
  mediaBytes?: number | null
  id: string
  messageId: string
  direction: 'inbound' | 'outbound'
  type: string
  text: string | null
  mediaUrl: string | null
  status: string | null
  replyToMessageId: string | null
  sentAt: Date
  edited: boolean
  deleted: boolean
}

export function toChatMessage(
  message: Omit<ChatMessage, 'direction'> & { direction: string; assetId?: string | null },
): ChatMessage {
  return {
    ...(message.sentVia && { sentVia: message.sentVia }),
    ...(message.authorId && { authorId: message.authorId }),
    mediaName: message.mediaName,
    mediaMime: message.mediaMime,
    mediaBytes: message.mediaBytes,
    id: message.id,
    messageId: message.messageId,
    direction: message.direction === 'outbound' ? 'outbound' : 'inbound',
    type: message.type,
    text: message.text,
    mediaUrl: message.assetId ? '/inbox/attachments/' + encodeURIComponent(message.id) : message.mediaUrl,
    status: message.status,
    replyToMessageId: message.replyToMessageId,
    sentAt: message.sentAt,
    edited: message.edited,
    deleted: message.deleted,
  }
}
