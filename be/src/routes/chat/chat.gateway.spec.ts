jest.mock('@nestjs/event-emitter', () => ({ OnEvent: () => () => undefined }))

import { ChatGateway } from './chat.gateway'

describe('ChatGateway session revocation', () => {
  const chatService = {
    createMessage: jest.fn(),
    getChannelForTenant: jest.fn(),
    listChannels: jest.fn().mockResolvedValue({ data: [] }),
  }
  const wsJwtGuard = { authenticate: jest.fn() }
  const cls = {
    run: jest.fn((callback: () => unknown) => callback()),
    set: jest.fn(),
  }
  let revocationListener: (payload: unknown) => void
  const redis = {
    subscribe: jest.fn((_channel: string, listener: (payload: unknown) => void) => {
      revocationListener = listener
      return Promise.resolve(jest.fn())
    }),
  }

  beforeEach(() => {
    jest.clearAllMocks()
  })

  it('disconnects matching local sockets after a revocation event from Redis', async () => {
    const gateway = new ChatGateway(chatService as never, wsJwtGuard as never, cls as never, redis as never)
    const matching = { data: { user: { userId: 'u1' } }, emit: jest.fn(), disconnect: jest.fn() }
    const other = { data: { user: { userId: 'u2' } }, emit: jest.fn(), disconnect: jest.fn() }
    gateway.server = { fetchSockets: jest.fn().mockResolvedValue([matching, other]) } as never
    await gateway.onModuleInit()

    revocationListener({ userId: 'u1' })
    await new Promise((resolve) => setImmediate(resolve))

    expect(matching.emit).toHaveBeenCalledWith('error', { message: 'Session revoked' })
    expect(matching.disconnect).toHaveBeenCalledWith(true)
    expect(other.disconnect).not.toHaveBeenCalled()
  })

  it('disconnects a revoked socket before processing its next command', async () => {
    wsJwtGuard.authenticate.mockRejectedValueOnce(new Error('revoked'))
    const gateway = new ChatGateway(chatService as never, wsJwtGuard as never, cls as never, redis as never)
    const client = { data: { user: { userId: 'u1' } }, emit: jest.fn(), disconnect: jest.fn() }

    await gateway.handleSendMessage(client as never, { channelId: 'c1', content: 'message' })

    expect(client.disconnect).toHaveBeenCalledWith(true)
    expect(chatService.createMessage).not.toHaveBeenCalled()
  })
})
