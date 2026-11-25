import jwt from 'jsonwebtoken'
import { Socket } from 'socket.io'
import envConfig from '../config'
import { JwtStrategy } from 'src/routes/auth/strategies/jwt.strategy'
import { WsJwtGuard } from '../guards/ws-jwt.guard'
import { RedisService } from './redis.service'
import { SessionRevocationService } from './session-revocation.service'

describe('SessionRevocationService', () => {
  const redis = {
    set: jest.fn(),
    get: jest.fn(),
    delete: jest.fn(),
    deleteUserRefreshSessions: jest.fn(),
    publish: jest.fn(),
  }
  const service = new SessionRevocationService(redis as unknown as RedisService)

  beforeEach(() => {
    jest.clearAllMocks()
    redis.get.mockResolvedValue(null)
    redis.deleteUserRefreshSessions.mockResolvedValue(2)
  })

  it('denylists the user for one access-token lifetime and drops every refresh token', async () => {
    await expect(service.revokeUser('u1')).resolves.toEqual({ revokedSessions: 2 })

    // ACCESS_TOKEN_EXPIRES_IN is '15m' in test/jest-setup-env.ts
    expect(redis.set).toHaveBeenCalledWith('auth:revoked:user:u1', true, 15 * 60)
    expect(redis.deleteUserRefreshSessions).toHaveBeenCalledWith('u1')
    expect(redis.publish).toHaveBeenCalledWith('auth:session-revoked', { userId: 'u1' })
  })

  it('reports whether a user is denylisted', async () => {
    await expect(service.isUserRevoked('u1')).resolves.toBe(false)
    redis.get.mockResolvedValue(true)
    await expect(service.isUserRevoked('u1')).resolves.toBe(true)
    expect(redis.get).toHaveBeenCalledWith('auth:revoked:user:u1')
  })

  describe('enforcement', () => {
    const payload = { userId: 'u1', role: 'SALES_REP', tenantId: 't1' }
    const prisma = {
      user: {
        findUnique: jest.fn().mockResolvedValue({ role: { name: 'MANAGER' } }),
      },
    }

    it('JwtStrategy rejects a revoked user and uses the current database role for an active one', async () => {
      const strategy = new JwtStrategy(service, prisma as never)
      await expect(strategy.validate(payload)).resolves.toEqual({ ...payload, role: 'MANAGER' })
      expect(prisma.user.findUnique).toHaveBeenCalledWith({
        where: { id: 'u1', tenantId: 't1', deletedAt: null },
        select: { role: { select: { name: true } } },
      })
      redis.get.mockResolvedValue(true)
      await expect(strategy.validate(payload)).resolves.toBeNull()
    })

    it('JwtStrategy rejects a deleted or cross-tenant member', async () => {
      prisma.user.findUnique.mockResolvedValueOnce(null)
      const strategy = new JwtStrategy(service, prisma as never)

      await expect(strategy.validate(payload)).resolves.toBeNull()
    })

    it('WsJwtGuard rejects a revoked user and passes an active one', async () => {
      const token = jwt.sign(payload, envConfig.ACCESS_TOKEN_SECRET, { algorithm: 'HS256', expiresIn: '15m' })
      const client = { handshake: { headers: { cookie: `accessToken=${token}` } } } as unknown as Socket
      const guard = new WsJwtGuard(service, prisma as never)

      await expect(guard.authenticate(client)).resolves.toEqual({ ...payload, role: 'MANAGER' })
      redis.get.mockResolvedValue(true)
      await expect(guard.authenticate(client)).rejects.toThrow('User access has been revoked')
    })
  })
})
