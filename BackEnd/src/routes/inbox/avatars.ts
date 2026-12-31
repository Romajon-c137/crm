import type { Prisma } from '../../../generated/prisma-client/client'
import type { Channel } from './channel'

export function avatarPhone(phone?: string | null) {
  return (phone?.replace(/[+\s().-]/g, '') ?? '').replace(/^0?([1-9]\d{8})$/, '996$1')
}

export function trustedChatPhoto(value?: string | null) {
  if (!value) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.port || url.username || url.password) return null
    return url.hostname === 'store.wazzup24.com' || /(^|\.)(whatsapp\.net|whatsapp\.com|fbcdn\.net)$/.test(url.hostname)
      ? url.href : null
  } catch {
    return null
  }
}

// Only query numbers already visible to the caller on this workspace's selected line.
export async function chatPhotos(
  db: Pick<Prisma.TransactionClient, 'wazzupInboundDialog'>,
  channel: Channel | null,
  numbers: (string | null)[],
) {
  const photos = new Map<string, string>()
  if (!channel || !numbers.length) return photos
  const { tenantId, channelId } = channel
  const rows = await db.wazzupInboundDialog.findMany({
    where: { tenantId, channelId, phone: { in: [...new Set(numbers.map(avatarPhone).filter(Boolean))] }, avatarUrl: { not: null } },
    select: { phone: true, avatarUrl: true },
  })
  for (const row of rows) {
    const url = trustedChatPhoto(row.avatarUrl)
    if (url) photos.set(row.phone, url)
  }
  return photos
}

export async function saveChatPhoto(
  db: Pick<Prisma.TransactionClient, 'wazzupInboundDialog'>,
  tenantId: string, channelId: string, phone: string, avatarUrl: string | null,
) {
  const key = { tenantId, channelId, phone }
  const url = trustedChatPhoto(avatarUrl)
  if (avatarUrl && !url) return
  await db.wazzupInboundDialog.upsert({
    where: { tenantId_channelId_phone: key },
    create: { ...key, avatarUrl: url },
    update: { avatarUrl: url },
  })
}

export async function withChatPhotos<T extends { phone: string | null }>(
  db: Pick<Prisma.TransactionClient, 'wazzupInboundDialog'>, channel: Channel | null, rows: T[],
) {
  const photos = await chatPhotos(db, channel, rows.map(row => row.phone))
  return rows.map(row => ({ ...row, avatarUrl: photos.get(avatarPhone(row.phone)) ?? null }))
}
