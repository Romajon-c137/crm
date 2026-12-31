import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common'
import { OnEvent } from '@nestjs/event-emitter'
import { ClsService } from 'nestjs-cls'
import webpush from 'web-push'
import envConfig from 'src/common/config'
import { RedisService } from 'src/common/services/redis.service'
import { PrismaService } from 'src/common/services/prisma.service'
import { AccessTokenPayload } from 'src/common/types/jwt.type'
import { CaslAbilityFactory } from 'src/common/casl/casl-ability.factory'
import { subject } from '@casl/ability'
import { MESSAGE_CREATED_EVENT } from '../chat/chat.service'
import { MessageBaseType } from '../chat/chat.model'
import { WORKSPACE_DEAL_EVENT, WorkspaceDealEvent } from './workspace-event'

type Recipient = Pick<AccessTokenPayload, 'tenantId' | 'userId'>
type Subscription = { endpoint: string; keys: { p256dh: string; auth: string } }
type CallNotice = { kind: 'wa-call' | 'wa-stop'; id: string; until: number; caller?: string }
type Notification = CallNotice | { kind: 'chat' | 'deal' | 'whatsapp'; path: string }

@Injectable()
export class WorkspacePushService {
  private readonly logger = new Logger(WorkspacePushService.name)

  constructor(
    private readonly prisma: PrismaService,
    private readonly cls: ClsService,
    private readonly abilities: CaslAbilityFactory,
    private readonly redis: RedisService,
  ) {}

  publicKey() {
    return this.vapid()?.publicKey ?? null
  }

  async save({ tenantId, userId }: Recipient, { endpoint, keys }: Subscription) {
    if (!this.vapid()) throw new ServiceUnavailableException('Push notifications are unavailable')
    const data = { tenantId, userId, ...keys }
    await this.prisma.workspacePushSubscription.upsert({
      where: { endpoint },
      create: { endpoint, ...data },
      update: data,
    })
  }

  async hasSubscription({ tenantId, userId }: Recipient, endpoint: string) {
    if (!this.vapid()) return false
    return (await this.prisma.workspacePushSubscription.count({ where: { endpoint, tenantId, userId } })) > 0
  }

  async remove({ tenantId, userId }: Recipient, endpoint: string) {
    await this.prisma.workspacePushSubscription.deleteMany({ where: { endpoint, tenantId, userId } })
  }

  @OnEvent(MESSAGE_CREATED_EVENT, { async: true })
  async onMessage(message: MessageBaseType) {
    if (!this.vapid() || (!message.content && !message.attachments.length)) return
    const { tenantId, channelId, senderId } = message
    if (!(await this.redis.acquireLock(`push:chat:${tenantId}:${message.id}`, 'sent', 86400))) return
    const channel = await this.prisma.channel.findFirst({
      where: { id: channelId, tenantId },
      select: { isPrivate: true },
    })
    if (!channel) return
    const recipients = await this.prisma.workspacePushSubscription.findMany({
      where: {
        tenantId,
        userId: { not: senderId },
        user: {
          deletedAt: null,
          tenant: { status: 'ACTIVE' },
          ...(channel.isPrivate ? { channelMemberships: { some: { channelId } } } : {}),
        },
      },
    })
    await this.deliver(recipients, { kind: 'chat', path: `/chat?channel=${encodeURIComponent(channelId)}` })
  }

  @OnEvent(WORKSPACE_DEAL_EVENT, { async: true })
  async onDeal(event: WorkspaceDealEvent) {
    if (!this.vapid()) return
    const { tenantId, userId, dealId, kind } = event
    const recipients = await this.prisma.workspacePushSubscription.findMany({
      where: { tenantId, userId, user: { deletedAt: null, tenant: { status: 'ACTIVE' } } },
      include: { user: { select: { role: { select: { name: true } } } } },
    })
    if (!recipients.length) return
    const authorized = await this.cls.run(async () => {
      this.cls.set('tenantId', tenantId)
      const deal = await this.prisma.deal.findFirst({ where: { tenantId, id: dealId, deletedAt: null } })
      if (!deal) return false
      const user = { userId, tenantId, role: recipients[0].user.role.name }
      const ability = await this.abilities.createForUser(user)
      const policy = await this.abilities.getPipelineVisibility(user, ability)
      return policy ? policy.canOpen(deal) : ability.can('read', subject('Deal', deal))
    })
    if (!authorized) return
    if (
      event.messageId &&
      !(await this.redis.acquireLock(`push:whatsapp:${tenantId}:${event.messageId}`, 'sent', 86400))
    )
      return
    await this.deliver(recipients, { kind, path: `/pipeline/${encodeURIComponent(dealId)}` })
  }

  async call(tenantId: string, id: string, until: number, stop: boolean) {
    if (!this.vapid() || (!stop && until <= Date.now())) return
    const busy = stop ? [] : await this.prisma.waCall.findMany({
      where: { tenantId, operator: { not: null }, endedAt: null }, select: { operator: true },
    })
    const recipients = await this.prisma.workspacePushSubscription.findMany({
      where: {
        tenantId,
        userId: { notIn: busy.flatMap(row => row.operator ? [row.operator] : []) },
        user: {
          tenantId, deletedAt: null, identity: { disabledAt: null },
          tenant: { status: 'ACTIVE' },
          role: { tenantId, name: { in: ['ADMIN', 'MANAGER', 'SALES_REP'] } },
        },
      },
    })
    if (stop) return this.deliver(recipients, { kind: 'wa-stop', id, until })
    if (!recipients.length) return
    const call = await this.prisma.waCall.findFirst({
      where: { tenantId, id, direction: 'inbound', operator: null, status: 'ringing', endedAt: null },
      select: { phone: true, contactId: true, skipped: true },
    })
    if (!call) return
    const contact = call.contactId && await this.prisma.contact.findFirst({
      where: { tenantId, id: call.contactId, deletedAt: null },
      select: { name: true },
    })
    const name = contact && contact.name.replace(/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, 64)
    const caller = name && /\p{L}/u.test(name) ? name + ' · ' + call.phone : call.phone
    await this.deliver(recipients.filter(r => !call.skipped.includes(r.userId)), { kind: 'wa-call', id, until, caller })
  }

  private vapid() {
    const {
      PUSH_VAPID_SUBJECT: subject,
      PUSH_VAPID_PUBLIC_KEY: publicKey,
      PUSH_VAPID_PRIVATE_KEY: privateKey,
    } = envConfig
    return subject && publicKey && privateKey ? { subject, publicKey, privateKey } : null
  }

  private async deliver(
    recipients: Array<Recipient & { endpoint: string; p256dh: string; auth: string }>,
    notice: Notification,
  ) {
    const vapidDetails = this.vapid()
    if (!vapidDetails) return
    const payload = JSON.stringify(notice)
    for (let index = 0; index < recipients.length; index += 10) {
      await Promise.all(
        recipients.slice(index, index + 10).map(async (recipient) => {
          const { endpoint, tenantId, userId, p256dh, auth } = recipient
          try {
            await webpush.sendNotification({ endpoint, keys: { p256dh, auth } }, payload, {
              vapidDetails,
              TTL: 'until' in notice ? Math.max(1, Math.ceil((notice.until - Date.now()) / 1000)) : 3600,
              ...('until' in notice ? { urgency: 'high' as const, topic: notice.id.replace(/-/g, '') } : {}),
              timeout: 5000,
            })
          } catch (error) {
            const status = (error as { statusCode?: number }).statusCode
            if (status === 404 || status === 410) {
              await this.remove({ tenantId, userId }, endpoint)
            } else {
              this.logger.warn(`Workspace push delivery failed (${status ?? 'network'})`)
            }
          }
        }),
      )
    }
  }
}
