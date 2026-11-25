import { RedisService, RefreshSessionGenerationChangedError } from './redis.service'

describe('RedisService refresh sessions', () => {
  const client = { eval: jest.fn() }
  const service = new RedisService()

  beforeEach(() => {
    jest.clearAllMocks()
    ;(service as unknown as { redis: typeof client }).redis = client
  })

  it('stores the token and its user index in one Redis script', async () => {
    client.eval.mockResolvedValue(1)

    await service.storeRefreshSession('refresh-token', { userId: 'u1', role: 'ADMIN', tenantId: 't1' }, 3600)

    expect(client.eval).toHaveBeenCalledTimes(1)
    expect(client.eval).toHaveBeenCalledWith(
      expect.stringContaining('session.generation = generation'),
      3,
      'auth:refresh:refresh-token',
      'auth:refresh:user:u1',
      'auth:refresh:generation:u1',
      3600,
      JSON.stringify({ userId: 'u1', role: 'ADMIN', tenantId: 't1' }),
      'refresh-token',
      '',
    )
  })

  it('deletes the indexed tokens and index in one Redis script', async () => {
    client.eval.mockResolvedValue(2)

    await expect(service.deleteUserRefreshSessions('u1')).resolves.toBe(2)

    expect(client.eval).toHaveBeenCalledTimes(1)
    expect(client.eval).toHaveBeenCalledWith(
      expect.stringContaining("redis.call('smembers'"),
      2,
      'auth:refresh:user:u1',
      'auth:refresh:generation:u1',
      'auth:refresh:',
    )
  })

  it('rejects a token issued from a generation that was revoked concurrently', async () => {
    client.eval.mockResolvedValue(-1)

    await expect(
      service.storeRefreshSession('refresh-token', { userId: 'u1', role: 'ADMIN', tenantId: 't1' }, 3600, 4),
    ).rejects.toBeInstanceOf(RefreshSessionGenerationChangedError)
  })
})
