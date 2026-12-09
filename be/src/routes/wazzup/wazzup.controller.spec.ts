import { NotFoundException } from '@nestjs/common'
import { encrypt } from 'src/common/crypto/ai-key-cipher'
import type { AccessTokenPayload } from 'src/common/types/jwt.type'
import { WazzupController } from './wazzup.controller'

jest.mock('@nestjs/event-emitter', () => ({ EventEmitter2: class {} }))

jest.mock('../contacts/contacts.service', () => ({ ContactsService: class {} }))
jest.mock('../deal/deal.service', () => ({ DealService: class {} }))

describe('Wazzup workspace integration', () => {
  const manager = { tenantId: 'bilal', userId: 'manager-id', role: 'MANAGER' } as AccessTokenPayload
  const connection = {
    findUnique: jest.fn(),
    deleteMany: jest.fn(),
  }
  const employees = { findFirst: jest.fn() }
  const contacts = { getContactById: jest.fn() }
  const deals = { getDealById: jest.fn() }
  const controller = new WazzupController(
    { tenantWazzupConnection: connection, user: employees } as never,
    contacts as never,
    deals as never,
    {} as never,
  )

  beforeEach(() => jest.resetAllMocks())

  it('queries and disconnects only the authenticated workspace', async () => {
    connection.findUnique.mockResolvedValue({ tenantId: manager.tenantId })
    await expect(controller.status(manager)).resolves.toEqual({ connected: true })
    expect(connection.findUnique).toHaveBeenCalledWith({
      where: { tenantId: 'bilal' },
      select: { tenantId: true },
    })
    await controller.remove(manager)
    expect(connection.deleteMany).toHaveBeenCalledWith({ where: { tenantId: 'bilal' } })
  })

  it('checks contact access before loading the Wazzup connection', async () => {
    contacts.getContactById.mockRejectedValue(new NotFoundException())
    await expect(controller.open(manager, { kind: 'contact', id: 'other-contact' })).rejects.toThrow(NotFoundException)
    expect(contacts.getContactById).toHaveBeenCalledWith('other-contact', 'bilal', manager)
    expect(connection.findUnique).not.toHaveBeenCalled()
  })

  it('checks deal access before loading the Wazzup connection', async () => {
    deals.getDealById.mockRejectedValue(new NotFoundException())
    await expect(controller.open(manager, { kind: 'deal', id: 'other-deal' })).rejects.toThrow(NotFoundException)
    expect(deals.getDealById).toHaveBeenCalledWith('other-deal', 'bilal', manager)
    expect(connection.findUnique).not.toHaveBeenCalled()
  })

  it('opens the global inbox only as the authenticated workspace employee', async () => {
    employees.findFirst.mockResolvedValue({ id: manager.userId, name: 'Manager' })
    connection.findUnique.mockResolvedValue({
      encryptedKey: encrypt('test-key', 'wazzup:bilal'),
      channelId: 'channel-id',
    })
    const url = 'https://example.wazzup24.com/chat/fixture'
    const api = jest.spyOn(globalThis, 'fetch')
    try {
      api.mockResolvedValueOnce(Response.json({ id: manager.userId })).mockResolvedValueOnce(Response.json({ url }))
      await expect(controller.openChats(manager)).resolves.toEqual({ url })
      expect(employees.findFirst).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: manager.userId, tenantId: manager.tenantId, deletedAt: null },
        }),
      )
      expect(api).toHaveBeenNthCalledWith(
        2,
        'https://api.wazzup24.com/v3/iframe',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({ user: { id: manager.userId }, scope: 'global' }),
        }),
      )
    } finally {
      api.mockRestore()
    }
  })
})
