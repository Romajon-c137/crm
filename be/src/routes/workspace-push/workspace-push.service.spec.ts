import webpush from 'web-push'
import envConfig from 'src/common/config'
import { MessageBaseType } from '../chat/chat.model'
import { WorkspacePushService } from './workspace-push.service'

jest.mock('@nestjs/event-emitter', () => ({ EventEmitter2: class {}, OnEvent: () => () => undefined }))

describe('workspace push delivery', () => {
  const prisma = {
    channel: { findFirst: jest.fn() },
    workspacePushSubscription: { findMany: jest.fn(), deleteMany: jest.fn() },
  }
  const redis = { acquireLock: jest.fn() }
  const push = new WorkspacePushService(prisma as never, {} as never, {} as never, redis as never)
  const send = jest.spyOn(webpush, 'sendNotification')
  const previous = [envConfig.PUSH_VAPID_PUBLIC_KEY, envConfig.PUSH_VAPID_PRIVATE_KEY, envConfig.PUSH_VAPID_SUBJECT]
  const message = {
    id: 'message',
    tenantId: 'tenant',
    channelId: 'private',
    senderId: 'sender',
    content: 'private text',
    attachments: [],
  } as MessageBaseType

  beforeEach(() => {
    jest.resetAllMocks()
    envConfig.PUSH_VAPID_PUBLIC_KEY = 'public'
    envConfig.PUSH_VAPID_PRIVATE_KEY = 'private'
    envConfig.PUSH_VAPID_SUBJECT = 'mailto:test@example.invalid'
    redis.acquireLock.mockResolvedValue(true)
    prisma.channel.findFirst.mockResolvedValue({ isPrivate: true })
    prisma.workspacePushSubscription.findMany.mockResolvedValue([
      { endpoint: 'endpoint', tenantId: 'tenant', userId: 'member', p256dh: 'key', auth: 'auth' },
    ])
    send.mockResolvedValue({ statusCode: 201, body: '', headers: {} })
  })

  afterAll(() => {
    ;[envConfig.PUSH_VAPID_PUBLIC_KEY, envConfig.PUSH_VAPID_PRIVATE_KEY, envConfig.PUSH_VAPID_SUBJECT] = previous
    send.mockRestore()
  })

  it('sends private channel notices only to active members and omits the message text', async () => {
    await push.onMessage(message)
    expect(prisma.workspacePushSubscription.findMany).toHaveBeenCalledWith({
      where: {
        tenantId: 'tenant',
        userId: { not: 'sender' },
        user: { deletedAt: null, tenant: { status: 'ACTIVE' }, channelMemberships: { some: { channelId: 'private' } } },
      },
    })
    expect(JSON.parse(String(send.mock.calls[0][1]))).toEqual({ kind: 'chat', path: '/chat?channel=private' })
  })

  it('skips duplicate events and removes an expired subscription in its workspace', async () => {
    redis.acquireLock.mockResolvedValueOnce(false)
    await push.onMessage(message)
    expect(send).not.toHaveBeenCalled()

    send.mockRejectedValueOnce({ statusCode: 410 })
    await push.onMessage(message)
    expect(prisma.workspacePushSubscription.deleteMany).toHaveBeenCalledWith({
      where: { endpoint: 'endpoint', tenantId: 'tenant', userId: 'member' },
    })
  })
})
