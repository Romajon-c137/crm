import { ConflictException } from '@nestjs/common'
import type { Prisma } from '../../../generated/prisma-client/client'
import type { SendOptions } from '../inbox/media'
import type { ChatMessage } from './events'

export type Channel = {
  hybrid?: string
  tenantId: string
  channelId: string
  phone: string
  provider: string
  ready: boolean
}
export type Delivery = { channel: Channel; phone: string; text: string; options: SendOptions; id: string }
export interface Transport {
  lookup?(channel: Channel, phone: string, preview?: boolean): Promise<{ exists: boolean; avatarUrl?: string | null }>
  localMedia?: boolean
  subscribe?(c: Channel): Promise<void>
  send(command: Delivery): Promise<ChatMessage>
  change(channel: Channel, phone: string, id: string, text?: string): Promise<ChatMessage>
  system(channel: Channel, phone: string, text: string): Promise<void>
  read?(channel: Channel, phone: string, id: string): Promise<void>
}
export const section = 'inbox:primary'
export type Selection = {
  hybrid?: string
  provider: string
  channelId: string
  since: number
  cursor: number
}
type DB = Pick<Prisma.TransactionClient, 'workspaceSetting' | 'tenantWazzupConnection' | 'waLine'>
export async function selection(db: DB, tenantId: string) {
  return (await db.workspaceSetting.findUnique({ where: { tenantId_section: { tenantId, section } } }))?.value as
    | Selection
    | undefined
}
export const sources: Record<string, (db: DB, tenantId: string) => Promise<Channel | null>> = {
  async wazzup(db, tenantId) {
    const c = await db.tenantWazzupConnection.findUnique({
      where: { tenantId },
      select: { channelId: true, phone: true },
    })
    return c && { ...c, tenantId, provider: 'wazzup', ready: true }
  },
  async astra(db, tenantId) {
    const l = await db.waLine.findUnique({ where: { tenantId } })
    return l?.phone
      ? { tenantId, channelId: 'astra:' + l.generation, phone: l.phone, provider: 'astra', ready: l.state === 'ready' }
      : null
  },
}
// Existing accounts retain their explicit connection until an administrator switches.
export async function current(db: DB, tenantId: string) {
  const s = await selection(db, tenantId)
  const source = sources[s?.provider ?? 'wazzup']
  if (!source) return null
  const channel = await source(db, tenantId)
  if (channel?.provider === 'astra' && s?.hybrid) channel.hybrid = s.hybrid
  return !s || s.channelId === channel?.channelId ? channel : null
}
export async function active(db: DB, tenantId: string) {
  const channel = await current(db, tenantId)
  if (!channel) throw new ConflictException('Select a chat channel')
  return channel
}

export async function availableChannels(db: DB, tenantId: string) {
  const lines = await Promise.all(Object.values(sources).map((get) => get(db, tenantId)))
  return lines.filter((line): line is Channel => Boolean(line))
}

// A line generation disappears on logout. Keep only its display number for history.
const prefix = 'inbox:sender:'
export async function rememberSender(db: Pick<DB, 'workspaceSetting'>, tenantId: string, channelId: string, phone: string | null) {
  const value = phone?.replace(/\D/g, '')
  if (!value) return
  const section = prefix + channelId
  await db.workspaceSetting.upsert({
    where: { tenantId_section: { tenantId, section } },
    create: { tenantId, section, value },
    update: { value },
  })
}

export async function senderNumbers(db: DB, tenantId: string, ids: string[], live: Channel | null) {
  const sections = [...new Set(ids)].map(id => prefix + id)
  const rows = await db.workspaceSetting.findMany({
    where: { tenantId, section: { in: sections } }, select: { section: true, value: true },
  })
  const numbers = new Map(rows.map(row => [row.section.slice(prefix.length), String(row.value)]))
  if (live?.phone) numbers.set(live.channelId, live.phone.replace(/\D/g, ''))
  return numbers
}
