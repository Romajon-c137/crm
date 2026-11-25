import { Test, TestingModule } from '@nestjs/testing'
import { HttpException, HttpStatus } from '@nestjs/common'
import { InvitationErrorCode } from 'src/common/errors'
import { InvitationsService } from './invitations.service'

const expectAppError = async (promise: Promise<unknown>, code: InvitationErrorCode, status: HttpStatus) => {
  const err: unknown = await promise.then(
    () => {
      throw new Error('expected promise to reject')
    },
    (e: unknown) => e,
  )
  expect(err).toBeInstanceOf(HttpException)
  expect((err as HttpException).getStatus()).toBe(status)
  expect(((err as HttpException).getResponse() as { code: string }).code).toBe(code)
}
import { HashingService } from 'src/common/services/hashing.service'
import { TokenService } from 'src/common/services/token.service'
import { MailService } from 'src/common/services/mail.service'
import { RedisService } from 'src/common/services/redis.service'
import { SharedUserRepository } from 'src/common/repositories/shared-user.repo'
import { InvitationRepository } from './invitation.repo'
import { PrismaService } from 'src/common/services/prisma.service'
import { ROLE } from 'src/common/constants/role.constanst'
import { AccessTokenPayload } from 'src/common/types/jwt.type'

describe('InvitationsService', () => {
  let service: InvitationsService

  const mockHashingService = { hash: jest.fn() }
  const mockTokenService = {
    signAccessToken: jest.fn(),
    signRefreshToken: jest.fn(),
    verifyRefreshToken: jest.fn(),
  }
  const mockMailService = {
    sendInvitationEmail: jest.fn(),
  }
  const mockRedisService = { storeRefreshSession: jest.fn() }
  const mockSharedUserRepo = {
    findUniqueEmail: jest.fn(),
    findTenantUnique: jest.fn(),
    createUserAndAcceptInvitation: jest.fn(),
  }
  const mockInvitationRepo = {
    deleteManyByEmail: jest.fn(),
    create: jest.fn(),
    findByIdAndTenant: jest.fn(),
    updatePending: jest.fn(),
    revokePending: jest.fn(),
  }
  const mockPrismaService = {
    role: {
      findFirst: jest.fn(),
    },
  }

  const tenantId = 'tenant-1'

  const managerUser: AccessTokenPayload = {
    userId: 'user-manager',
    role: ROLE.MANAGER,
    tenantId,
    exp: 0,
    iat: 0,
  }

  beforeEach(async () => {
    jest.clearAllMocks()

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        InvitationsService,
        { provide: HashingService, useValue: mockHashingService },
        { provide: TokenService, useValue: mockTokenService },
        { provide: MailService, useValue: mockMailService },
        { provide: RedisService, useValue: mockRedisService },
        { provide: SharedUserRepository, useValue: mockSharedUserRepo },
        { provide: InvitationRepository, useValue: mockInvitationRepo },
        { provide: PrismaService, useValue: mockPrismaService },
      ],
    }).compile()

    service = module.get<InvitationsService>(InvitationsService)
  })

  describe('createInvitation', () => {
    it('rejects a MANAGER inviting an ADMIN as privilege escalation', async () => {
      mockSharedUserRepo.findUniqueEmail.mockResolvedValue(null)
      mockSharedUserRepo.findTenantUnique.mockResolvedValue({ id: tenantId, name: 'Acme' })
      mockPrismaService.role.findFirst.mockResolvedValue({ id: 'role-admin', name: ROLE.ADMIN, tenantId })

      await expectAppError(
        service.createInvitation({ email: 'new@acme.com', role: ROLE.ADMIN }, tenantId, managerUser),
        InvitationErrorCode.ROLE_ABOVE_SELF,
        HttpStatus.FORBIDDEN,
      )

      expect(mockInvitationRepo.create).not.toHaveBeenCalled()
      expect(mockMailService.sendInvitationEmail).not.toHaveBeenCalled()
    })

    it('allows a MANAGER inviting a SALES_REP', async () => {
      mockSharedUserRepo.findUniqueEmail.mockResolvedValue(null)
      mockSharedUserRepo.findTenantUnique.mockResolvedValue({ id: tenantId, name: 'Acme' })
      mockPrismaService.role.findFirst.mockResolvedValue({ id: 'role-sales', name: ROLE.SALES_REP, tenantId })
      mockInvitationRepo.create.mockResolvedValue({ id: 'inv-1', email: 'new@acme.com' })

      const result = await service.createInvitation(
        { email: 'new@acme.com', role: ROLE.SALES_REP },
        tenantId,
        managerUser,
      )

      expect(result.role).toBe(ROLE.SALES_REP)
      expect(mockInvitationRepo.create).toHaveBeenCalled()
    })

    it('rejects a requester with an unrecognized role, even inviting SALES_REP', async () => {
      const unknownRoleUser: AccessTokenPayload = { ...managerUser, role: 'SOME_CUSTOM_ROLE' }
      mockSharedUserRepo.findUniqueEmail.mockResolvedValue(null)
      mockSharedUserRepo.findTenantUnique.mockResolvedValue({ id: tenantId, name: 'Acme' })
      mockPrismaService.role.findFirst.mockResolvedValue({ id: 'role-sales', name: ROLE.SALES_REP, tenantId })

      await expectAppError(
        service.createInvitation({ email: 'new@acme.com', role: ROLE.SALES_REP }, tenantId, unknownRoleUser),
        InvitationErrorCode.ROLE_ABOVE_SELF,
        HttpStatus.FORBIDDEN,
      )

      expect(mockInvitationRepo.create).not.toHaveBeenCalled()
    })
  })

  describe('acceptInvitation', () => {
    it('stores the invitation refresh token through the indexed session contract', async () => {
      mockHashingService.hash.mockResolvedValue('hashed')
      mockSharedUserRepo.createUserAndAcceptInvitation.mockResolvedValue({
        id: 'new-user',
        role: ROLE.SALES_REP,
        tenantId,
        invitationId: 'inv-1',
      })
      mockTokenService.signAccessToken.mockResolvedValue('access-token')
      mockTokenService.signRefreshToken.mockResolvedValue('refresh-token')
      mockTokenService.verifyRefreshToken.mockResolvedValue({ exp: Math.floor(Date.now() / 1000) + 3600 })

      await service.acceptInvitation({
        token: 'invite-token',
        name: 'New user',
        password: 'Password1!',
        confirmPassword: 'Password1!',
      })

      expect(mockRedisService.storeRefreshSession).toHaveBeenCalledWith(
        'refresh-token',
        { userId: 'new-user', role: ROLE.SALES_REP, tenantId },
        expect.any(Number),
      )
    })

    it('rejects when the transaction cannot consume the current pending token', async () => {
      mockHashingService.hash.mockResolvedValue('hashed')
      mockSharedUserRepo.createUserAndAcceptInvitation.mockResolvedValue(null)

      await expectAppError(
        service.acceptInvitation({
          token: 'stale-token',
          name: 'New user',
          password: 'Password1!',
          confirmPassword: 'Password1!',
        }),
        InvitationErrorCode.TOKEN_INVALID,
        HttpStatus.BAD_REQUEST,
      )

      expect(mockSharedUserRepo.createUserAndAcceptInvitation).toHaveBeenCalledWith({
        token: 'stale-token',
        name: 'New user',
        hashedPassword: 'hashed',
      })
      expect(mockTokenService.signAccessToken).not.toHaveBeenCalled()
    })
  })

  describe('updateInvitation', () => {
    it('rejects a MANAGER updating an invitation to ADMIN', async () => {
      mockInvitationRepo.findByIdAndTenant.mockResolvedValue({
        id: 'inv-1',
        status: 'PENDING',
        email: 'new@acme.com',
        role: { name: ROLE.SALES_REP },
      })
      mockPrismaService.role.findFirst.mockResolvedValue({ id: 'role-admin', name: ROLE.ADMIN, tenantId })

      await expectAppError(
        service.updateInvitation('inv-1', { role: ROLE.ADMIN }, tenantId, managerUser),
        InvitationErrorCode.ROLE_ABOVE_SELF,
        HttpStatus.FORBIDDEN,
      )

      expect(mockInvitationRepo.updatePending).not.toHaveBeenCalled()
    })

    it('rejects changing the email of an existing ADMIN invitation when the requester is MANAGER', async () => {
      mockInvitationRepo.findByIdAndTenant.mockResolvedValue({
        id: 'inv-1',
        status: 'PENDING',
        email: 'admin@acme.com',
        role: { name: ROLE.ADMIN },
      })

      await expectAppError(
        service.updateInvitation('inv-1', { email: 'other@acme.com' }, tenantId, managerUser),
        InvitationErrorCode.ROLE_ABOVE_SELF,
        HttpStatus.FORBIDDEN,
      )

      expect(mockInvitationRepo.updatePending).not.toHaveBeenCalled()
      expect(mockMailService.sendInvitationEmail).not.toHaveBeenCalled()
    })
  })

  describe('revokeInvitation', () => {
    it('rejects revoking an ADMIN invitation when the requester is MANAGER', async () => {
      mockInvitationRepo.findByIdAndTenant.mockResolvedValue({
        id: 'inv-1',
        status: 'PENDING',
        role: { name: ROLE.ADMIN },
      })

      await expectAppError(
        service.revokeInvitation('inv-1', tenantId, managerUser),
        InvitationErrorCode.ROLE_ABOVE_SELF,
        HttpStatus.FORBIDDEN,
      )

      expect(mockInvitationRepo.revokePending).not.toHaveBeenCalled()
    })
  })
})
