import { createHash, createHmac } from 'node:crypto'
import env from 'src/common/config'

// The workspace socket must never expose a customer's phone, text or record id.
export function conversationKey(tenantId: string, channelId: string, phone: string) {
  return createHmac('sha256', Buffer.from(env.AI_KEY_ENCRYPTION_SECRET, 'base64'))
    .update(JSON.stringify(['conversation-cache-v1', tenantId, channelId, phone]))
    .digest('base64url')
    .slice(0, 22)
}

// Only rows from an already authorized query can appear in the response.
// Positions also encode deletions, access revocation and the new sort order.
export function delta<T>(rows: T[], known: string[]) {
  const positions = new Map(known.map((version, index) => [version, index]))
  return rows.map((row) => {
    const version = createHash('sha256').update(JSON.stringify(row)).digest('base64url').slice(0, 22)
    return positions.get(version) ?? { version, row }
  })
}
