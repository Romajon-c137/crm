import { ConflictException, NotFoundException } from '@nestjs/common'
import { createHmac } from 'crypto'
import envConfig from 'src/common/config'
import { encrypt } from 'src/common/crypto/ai-key-cipher'
import { WazzupIntakeService } from './wazzup-intake.service'

jest.mock('@nestjs/event-emitter', () => ({ EventEmitter2: class {} }))

const tenantId = 'bilal'
const channelId = '1053d114-ce68-48fa-8b88-ded00608a81e'
const phone = '996555123456'
const token = createHmac('sha256', Buffer.from(envConfig.AI_KEY_ENCRYPTION_SECRET, 'base64'))
  .update(JSON.stringify(['wazzup-webhook', tenantId, channelId]))
  .digest('hex')
const event = {
  channelId,
  chatType: 'whatsapp',
  chatId: phone,
  isEcho: false,
  contact: { name: '  Айгуль 🌷  ', avatarUri: 'https://store.wazzup24.com/test-avatar' },
}

describe('Wazzup webhook configuration', () => {
  const connection = { channelId, encryptedKey: encrypt('test-key', `wazzup:${tenantId}`) }
  const callback = new URL(`/api/wazzup/webhook/${tenantId}/${token}`, envConfig.FRONTEND_URL).href
  const provider = jest.spyOn(globalThis, 'fetch')
  const prisma = { tenantWazzupConnection: { findUnique: jest.fn().mockResolvedValue(connection) } }
  const service = new WazzupIntakeService(prisma as never)

  afterEach(() => provider.mockReset())
  afterAll(() => provider.mockRestore())

  it('keeps an active webhook without re-registering it', async () => {
    provider.mockResolvedValueOnce(
      Response.json({ webhooksUri: callback, subscriptions: { messagesAndStatuses: 'true' } }),
    )
    await expect(service.subscribe(tenantId)).resolves.toEqual({ enabled: true })
    expect(provider).toHaveBeenCalledTimes(1)
  })

  it('reports an external destination and keeps its configuration', async () => {
    const external = { webhooksUri: 'https://other.example.invalid/webhook' }
    provider.mockResolvedValueOnce(Response.json(external)).mockResolvedValueOnce(Response.json(external))
    await expect(service.status(tenantId, connection)).resolves.toBe('conflict')
    await expect(service.subscribe(tenantId)).rejects.toThrow(ConflictException)
    expect(provider.mock.calls.every(([, options]) => !options?.method)).toBe(true)
  })

  it('replaces an external recipient only on explicit redirect', async () => {
    provider
      .mockResolvedValueOnce(Response.json({ webhooksUri: 'https://other.example.invalid/webhook' }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(Response.json({ webhooksUri: callback, subscriptions: { messagesAndStatuses: true } }))
    await expect(service.subscribe(tenantId, true)).resolves.toEqual({ enabled: true })
    expect(provider).toHaveBeenNthCalledWith(2, expect.any(String), expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({ webhooksUri: callback, subscriptions: { messagesAndStatuses: true } }),
    }))
  })

  it('keeps the recipient of another CRM workspace even on explicit redirect', async () => {
    const other = new URL('/api/wazzup/webhook/another-workspace/token', envConfig.FRONTEND_URL).href
    provider.mockResolvedValueOnce(Response.json({ webhooksUri: other }))
    await expect(service.subscribe(tenantId, true)).rejects.toThrow(ConflictException)
    expect(provider).toHaveBeenCalledTimes(1)
  })

  it('distinguishes a configured subscription from a reachable CRM callback', async () => {
    const config = { webhooksUri: callback, subscriptions: { messagesAndStatuses: true } }
    provider
      .mockResolvedValueOnce(Response.json(config))
      .mockResolvedValueOnce(new Response(null, { status: 502 }))
      .mockResolvedValueOnce(Response.json(config))
      .mockResolvedValueOnce(new Response(null, { status: 200 }))

    await expect(service.status(tenantId, connection)).resolves.toBe('unreachable')
    await expect(service.status(tenantId, connection)).resolves.toBe('active')
    expect(provider).toHaveBeenNthCalledWith(
      2,
      callback,
      expect.objectContaining({ method: 'POST', body: '{"test":true}' }),
    )
  })

  it('registers an unconfigured channel and verifies the updated subscription', async () => {
    provider
      .mockResolvedValueOnce(Response.json({ webhooksUri: null, subscriptions: { channelsUpdates: 'true' } }))
      .mockResolvedValueOnce(new Response(null, { status: 200 }))
      .mockResolvedValueOnce(Response.json({ webhooksUri: callback, subscriptions: { messagesAndStatuses: true } }))
    await expect(service.subscribe(tenantId)).resolves.toEqual({ enabled: true })
    const options = provider.mock.calls[1][1]
    expect(options?.method).toBe('PATCH')
    if (typeof options?.body !== 'string') throw new Error('Expected a JSON request body')
    expect(JSON.parse(options.body)).toEqual({
      webhooksUri: callback,
      subscriptions: { channelsUpdates: true, messagesAndStatuses: true },
    })
  })
})

describe('Wazzup inbound deals', () => {
  function fixture() {
    const tx = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      tenantWazzupConnection: { findFirst: jest.fn().mockResolvedValue({ channelId }) },
      wazzupChatPreview: { findUnique: jest.fn(), upsert: jest.fn(), update: jest.fn() },
      wazzupInboundDialog: {
        findUnique: jest.fn().mockResolvedValueOnce(null).mockResolvedValue({ phone }),
        create: jest.fn(),
        update: jest.fn(),
      },
      user: { findFirst: jest.fn().mockResolvedValue({ id: 'admin' }) },
      contact: { create: jest.fn().mockResolvedValue({ id: 'contact' }) },
      deal: { findMany: jest.fn().mockResolvedValue([]), create: jest.fn(), updateMany: jest.fn() },
      pipeline: { findFirst: jest.fn().mockResolvedValue({ id: 'pipeline' }) },
      pipelineStage: {
        findFirst: jest
          .fn()
          .mockImplementation(({ where }) =>
            Promise.resolve(where.id ? { id: where.id, kind: 'OPEN', outboundTunnel: null } : null),
          ),
        count: jest.fn().mockResolvedValue(3),
        updateMany: jest.fn(),
        create: jest.fn().mockResolvedValue({ id: 'new-stage', kind: 'OPEN' }),
      },
    }
    const db = {
      tenantWazzupConnection: tx.tenantWazzupConnection,
      $transaction: jest.fn((operation: (db: typeof tx) => unknown) => operation(tx)),
    }
    return { tx, db, service: new WazzupIntakeService(db as never) }
  }

  it('checks the token, channel and direction before writing', async () => {
    const { db, service } = fixture()
    await expect(service.receive(tenantId, '0'.repeat(64), { messages: [event] })).rejects.toThrow(NotFoundException)
    await service.receive(tenantId, token, { test: true })
    await service.receive(tenantId, token, {
      messages: [
        { ...event, isEcho: true },
        { ...event, channelId: '10eea57c-4062-4feb-91a9-23269f2e996a' },
      ],
    })
    expect(db.$transaction).not.toHaveBeenCalled()
  })

  it('captures outgoing messages without opening a deal and ignores an older delivery', async () => {
    const { tx, service } = fixture()
    const sent = {
      ...event,
      isEcho: true,
      type: 'text',
      messageId: '4c88cce6-02c9-4dc3-a905-0607449597f1',
      dateTime: '2026-12-08T09:31:00Z',
      text: '  Добрый день! \n Договор готов.  ',
    }
    const last = { messageId: sent.messageId, sentAt: new Date(sent.dateTime), deleted: false }
    tx.wazzupChatPreview.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(last)
      .mockResolvedValueOnce(last)
      .mockResolvedValue({ ...last, deleted: true })

    await service.receive(tenantId, token, {
      messages: [
        sent,
        { ...sent, dateTime: '2026-12-08T09:30:00Z', messageId: '4c88cce6-02c9-4dc3-a905-0607449597f2' },
        { ...sent, isDeleted: true },
        sent,
      ],
    })

    expect(tx.wazzupChatPreview.upsert).toHaveBeenCalledTimes(1)
    expect(tx.wazzupChatPreview.upsert).toHaveBeenCalledWith(
      expect.objectContaining({ update: { ...last, text: 'Добрый день! Договор готов.' } }),
    )
    expect(tx.wazzupChatPreview.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { deleted: true, text: null } }),
    )
    expect(tx.deal.create).not.toHaveBeenCalled()
  })

  it('creates an admin-owned deal once and accepts subsequent avatar updates', async () => {
    const { tx, service } = fixture()
    await service.receive(tenantId, token, { messages: [event, event] })
    await service.receive(tenantId, token, { messages: [event] })

    expect(tx.contact.create).toHaveBeenCalledWith({
      data: { tenantId, ownerId: 'admin', phone: `+${phone}`, name: 'Айгуль 🌷' },
      select: { id: true },
    })
    expect(tx.pipelineStage.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ tenantId, pipelineId: 'pipeline', kind: 'OPEN', order: 0 }),
      }),
    )
    expect(tx.deal.create).toHaveBeenCalledTimes(1)
    expect(tx.deal.create).toHaveBeenCalledWith({
      data: {
        tenantId,
        contactId: 'contact',
        ownerId: 'admin',
        stageId: 'new-stage',
        stage: 'PROSPECT',
        title: `+${phone}`,
      },
      select: { id: true },
    })
    expect(tx.wazzupInboundDialog.create).toHaveBeenCalledTimes(1)
    expect(tx.wazzupInboundDialog.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: { avatarUrl: event.contact.avatarUri },
      }),
    )
  })

  it('routes a new WhatsApp deal through the pipeline tunnel', async () => {
    const { tx, service } = fixture()
    tx.pipelineStage.findFirst
      .mockResolvedValueOnce({ id: 'intake', kind: 'OPEN' })
      .mockResolvedValueOnce({ id: 'intake', kind: 'OPEN', outboundTunnel: { targetStageId: 'curtains' } })
      .mockResolvedValueOnce({ id: 'curtains', kind: 'OPEN', outboundTunnel: null })

    await service.receive(tenantId, token, { messages: [event] })

    expect(tx.deal.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ stageId: 'curtains', stage: 'PROSPECT' }),
      select: { id: true },
    })
  })

  it.each([undefined, '   ', 123])('uses the phone when the display name is unavailable (%s)', async (name) => {
    const { tx, service } = fixture()
    await service.receive(tenantId, token, { messages: [{ ...event, contact: { ...event.contact, name } }] })
    expect(tx.contact.create).toHaveBeenCalledWith({
      data: { tenantId, ownerId: 'admin', phone: `+${phone}`, name: `+${phone}` },
      select: { id: true },
    })
  })

  it('reuses a CRM contact with an open deal and never overwrites its name', async () => {
    const { tx, service } = fixture()
    tx.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'existing-contact' }])
    tx.deal.findMany.mockResolvedValue([{ id: 'existing-deal', archivedAt: null, stage: 'PROSPECT' }])
    await service.receive(tenantId, token, { messages: [event] })
    expect(tx.contact.create).not.toHaveBeenCalled()
    expect(tx.deal.create).not.toHaveBeenCalled()
    expect(tx.wazzupInboundDialog.create).toHaveBeenCalledTimes(1)
  })

  it.each([
    [null, '2026-12-02T10:01:00Z', true],
    [null, '2026-12-02T09:59:00Z', false],
    [new Date('2026-12-02T10:00:00Z'), '2026-12-02T10:01:00Z', false],
  ])('only reopens a lost unarchived deal for a fresh message (%s, %s)', async (archivedAt, dateTime, reopens) => {
    const { tx, service } = fixture()
    const closed = new Date('2026-12-02T10:00:00Z')
    tx.wazzupInboundDialog.findUnique.mockReset().mockResolvedValue({ phone })
    tx.$queryRaw.mockResolvedValueOnce([]).mockResolvedValueOnce([{ id: 'existing-contact' }])
    tx.deal.findMany.mockResolvedValue([{ id: 'old-deal', archivedAt, updatedAt: closed, stage: 'CLOSED_LOST' }])
    await service.receive(tenantId, token, { messages: [{ ...event, dateTime }] })
    expect(tx.deal.create).not.toHaveBeenCalled()
    if (reopens) {
      expect(tx.deal.updateMany).toHaveBeenCalledWith({
        where: { tenantId, id: 'old-deal', archivedAt: null, deletedAt: null, updatedAt: closed },
        data: { stageId: 'new-stage', stage: 'PROSPECT' },
      })
    } else {
      expect(tx.deal.updateMany).not.toHaveBeenCalled()
    }
  })
})
