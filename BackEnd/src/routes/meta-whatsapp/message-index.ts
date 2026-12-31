import { createHash } from 'node:crypto'
import { conversationKey } from '../inbox/delta'

export const day = 86400000

// The Graph ID is opaque. Only use a recognized device stanza for echo
// correlation. Never infer a recipient or authorize a send from these bytes.
export function stanzaId(id: string) {
  if (!/^wamid\.[A-Za-z0-9+/=_-]+$/.test(id)) return
  const raw = Buffer.from(id.slice(6), 'base64')
  const offset = 3 + raw[2]
  if (raw[0] !== 28 || raw[1] !== 24 || raw[offset + 4] !== 24) return
  const size = raw[offset + 5]
  if (!size || raw.length !== offset + 7 + size || raw.at(-1) !== 0) return
  const key = raw.subarray(offset + 6, -1).toString('latin1')
  return /^[A-Za-z0-9_-]{1,128}$/.test(key) ? key : undefined
}
export function outboundId(id: string) {
  return stanzaId(id) ?? 'meta_' + createHash('sha256').update(id).digest('hex')
}
export function indexInbound(tenantId: string, connectionId: string, payload: Record<string, unknown>) {
  const { from, timestamp, type, id } = payload
  if (
    typeof from !== 'string' ||
    !/^[1-9]\d{7,14}$/.test(from) ||
    typeof timestamp !== 'string' ||
    !/^\d{10}$/.test(timestamp) ||
    typeof type !== 'string' ||
    ![
      'text',
      'image',
      'audio',
      'video',
      'document',
      'sticker',
      'location',
      'contacts',
      'interactive',
      'button',
      'order',
    ].includes(type) ||
    typeof id !== 'string' ||
    Number(timestamp) * 1000 > Date.now() + 60000
  )
    return {}
  return {
    peerKey: conversationKey(tenantId, connectionId, from),
    inboundAt: new Date(Number(timestamp) * 1000),
    stanzaId: stanzaId(id),
  }
}
