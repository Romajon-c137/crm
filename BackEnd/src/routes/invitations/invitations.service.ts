import { issueSession } from '../auth/session-tokens'
import { Injectable } from '@nestjs/common'
import { AppException, InvitationErrorCode, RoleErrorCode } from 'src/common/errors'
import { HashingService } from 'src/common/services/hashing.service'
import { TokenService } from 'src/common/services/token.service'
import { MailService } from 'src/common/services/mail.service'
import { RedisService } from 'src/common/services/redis.service'
import { SharedUserRepository } from 'src/common/repositories/shared-user.repo'
import { InvitationRepository } from './invitation.repo'
import { CreateInvitationType, AcceptInvitationType, UpdateInvitationType } from './invitations.model'
import { randomUUID } from 'crypto'
import envConfig from 'src/common/config'
import { PrismaService } from 'src/common/services/prisma.service'
import { getRoleWeight, getRequesterRoleWeight } from 'src/common/constants/role-hierarchy.constant'
import { AccessTokenPayload } from 'src/common/types/jwt.type'
import { rootLogger } from 'src/common/logger/root-logger'
import { PrismaClientKnownRequestError } from '../../../generated/prisma-client/internal/prismaNamespace'

// Module-level logger; `requestId` is attached from CLS per request. The invite
// `token` (a uuid that grants account creation) and the `inviteLink` are
// secrets — only `invitationId` is ever logged.
const log = rootLogger.child({ context: 'InvitationsService' })

@Injectable()
export class InvitationsService {
  constructor(
    private readonly hashingService: HashingService,
    private readonly tokenService: TokenService,
    private readonly mailService: MailService,
    private readonly redisService: RedisService,
    private readonly sharedUserRepo: SharedUserRepository,
    private readonly invitationRepo: InvitationRepository,
    private readonly prismaService: PrismaService,
  ) {}

  // ─── CREATE INVITATION ────────────────────────────────────────────────────

  async createInvitation(body: CreateInvitationType, tenantId: string, currentUser: AccessTokenPayload) {
    log.info({
      event: 'invitation.create',
      email: body.email,
      role: body.role,
      tenantId,
      invitedBy: currentUser.userId,
    })
    const previous = await this.invitationRepo.findByEmail(body.email, tenantId)
    const existingUser = await this.sharedUserRepo.findUniqueEmail(body.email, tenantId)
    if (existingUser) {
      log.warn({ event: 'invitation.create.rejected', email: body.email, tenantId, reason: 'user_exists' })
      throw AppException.conflict(InvitationErrorCode.EMAIL_TAKEN, 'Already a member')
    }
    const tenant = await this.sharedUserRepo.findTenantUnique(tenantId)
    if (!tenant) {
      log.warn({ event: 'invitation.create.rejected', tenantId, reason: 'tenant_not_found' })
      throw AppException.notFound(InvitationErrorCode.WORKSPACE_NOT_FOUND, 'Workspace not found')
    }
    // Find Role in tenant based on submitted name
    const dbRole = await this.prismaService.role.findFirst({
      where: { tenantId, name: body.role },
    })
    if (!dbRole) {
      log.warn({ event: 'invitation.create.rejected', email: body.email, tenantId, reason: 'invalid_role' })
      throw AppException.badRequest(RoleErrorCode.INVALID, 'Invalid role')
    }
    if (getRoleWeight(dbRole.name) > getRequesterRoleWeight(currentUser.role)) {
      log.warn({ event: 'invitation.create.rejected', email: body.email, tenantId, reason: 'role_escalation' })
      throw AppException.forbidden(
        InvitationErrorCode.ROLE_ABOVE_SELF,
        'You cannot invite a user with a role higher than your own',
      )
    }
    if (previous?.status === 'PENDING') this.assertAssignableRole(previous.role.name, currentUser.role)
    const token = randomUUID()
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    const invitation = await this.invitationRepo
      .create({ email: body.email, roleId: dbRole.id, token, expiresAt, tenantId }, previous)
      .catch((error: unknown) => {
        if (error instanceof PrismaClientKnownRequestError && error.code === 'P2002') return null
        throw error
      })
    if (!invitation) {
      throw AppException.conflict(InvitationErrorCode.DUPLICATE, 'Invitation changed. Refresh before retrying.')
    }
    const inviteLink = `${envConfig.FRONTEND_URL}/invite?token=${token}`
    const emailSent = await this.mailService.sendInvitationEmail({
      to: body.email,
      companyName: tenant.name,
      role: body.role,
      inviteLink,
      locale: tenant.defaultLocale ?? 'ru',
    })
    log.info({
      event: 'invitation.created',
      invitationId: invitation.id,
      email: body.email,
      role: body.role,
      tenantId,
    })
    return {
      ...invitation,
      emailSent,
      role: body.role,
    }
  }

  // ─── GET INVITATIONS ──────────────────────────────────────────────────────

  async getInvitationsByTenant(tenantId: string) {
    return this.invitationRepo.findManyByTenant(tenantId)
  }

  // ─── REVOKE INVITATION ────────────────────────────────────────────────────

  async revokeInvitation(id: string, tenantId: string, currentUser: AccessTokenPayload) {
    const invitation = await this.invitationRepo.findByIdAndTenant(id, tenantId)
    if (!invitation) {
      log.warn({ event: 'invitation.revoke.rejected', invitationId: id, tenantId, reason: 'not_found' })
      throw AppException.notFound(
        InvitationErrorCode.NOT_FOUND,
        'Invitation not found or does not belong to this workspace',
      )
    }

    this.assertAssignableRole(invitation.role.name, currentUser.role)

    const result = await this.invitationRepo.revokePending(id, invitation.token)
    if (result.count !== 1) {
      throw AppException.badRequest(InvitationErrorCode.NOT_PENDING, 'Invitation state changed before revocation')
    }
    log.info({ event: 'invitation.revoked', invitationId: id, tenantId })
    return result
  }

  // ─── VERIFY TOKEN ─────────────────────────────────────────────────────────

  async verifyInvitationToken(token: string) {
    log.debug({ event: 'invitation.verify' })
    const invitation = await this.invitationRepo.findByToken(token)
    if (!invitation) {
      log.warn({ event: 'invitation.verify.rejected', reason: 'invalid' })
      throw AppException.badRequest(InvitationErrorCode.TOKEN_INVALID, 'Invitation is invalid or the link is broken')
    }
    if (invitation.status !== 'PENDING') {
      log.warn({ event: 'invitation.verify.rejected', invitationId: invitation.id, reason: 'not_pending' })
      throw AppException.badRequest(
        InvitationErrorCode.ALREADY_RESOLVED,
        'This invitation has already been accepted or cancelled',
      )
    }
    const now = new Date()
    if (invitation.expiresAt <= now) {
      await this.invitationRepo.expirePending(invitation.id, token, now)
      log.warn({ event: 'invitation.verify.rejected', invitationId: invitation.id, reason: 'expired' })
      throw AppException.badRequest(InvitationErrorCode.EXPIRED, 'This invitation has expired (older than 7 days)')
    }
    log.info({
      event: 'invitation.verified',
      invitationId: invitation.id,
      email: invitation.email,
      tenantId: invitation.tenantId,
    })
    return {
      email: invitation.email,
      role: invitation.role.name, // Return role name string
      companyName: invitation.tenant.name,
      existingAccount: !!(await this.prismaService.identity.findUnique({
        where: { email: invitation.email },
        select: { id: true },
      })),
      token: invitation.token,
    }
  }

  // ─── ACCEPT INVITATION ────────────────────────────────────────────────────

  async acceptExisting(token: string, identityId: string) {
    if (!(await this.sharedUserRepo.createUserAndAcceptInvitation({ token, identityId }))) {
      throw AppException.badRequest(InvitationErrorCode.TOKEN_INVALID, 'Invitation unavailable for this account')
    }
    return { message: 'Invitation accepted' }
  }

  async acceptInvitation(body: AcceptInvitationType) {
    const hashedPassword = await this.hashingService.hash(body.password)
    let newUser
    try {
      newUser = await this.sharedUserRepo.createUserAndAcceptInvitation({
        token: body.token,
        name: body.name,
        hashedPassword,
      })
    } catch (error) {
      if (error instanceof PrismaClientKnownRequestError && error.code === 'P2002') {
        throw AppException.conflict(
          InvitationErrorCode.EMAIL_IN_OTHER_WORKSPACE,
          'This email is already registered in another workspace',
        )
      }
      throw error
    }
    if (!newUser) {
      log.warn({ event: 'invitation.accept.rejected', reason: 'invalid_or_expired' })
      throw AppException.badRequest(InvitationErrorCode.TOKEN_INVALID, 'Invitation is invalid or has expired')
    }
    const { accessToken, refreshToken } = await issueSession(
      this.prismaService,
      this.tokenService,
      this.redisService,
      newUser.identityId,
    )
    log.info({
      event: 'invitation.accepted',
      invitationId: newUser.invitationId,
      tenantId: newUser.tenantId,
      userId: newUser.id,
    })
    return {
      message: 'Account registered successfully',
      accessToken,
      refreshToken,
    }
  }

  // ─── UPDATE INVITATION ────────────────────────────────────────────────────

  async updateInvitation(id: string, body: UpdateInvitationType, tenantId: string, currentUser: AccessTokenPayload) {
    const invitation = await this.invitationRepo.findByIdAndTenant(id, tenantId)
    if (!invitation) {
      log.warn({ event: 'invitation.update.rejected', invitationId: id, tenantId, reason: 'not_found' })
      throw AppException.notFound(InvitationErrorCode.NOT_FOUND, 'Invitation not found')
    }
    if (invitation.status !== 'PENDING') {
      log.warn({ event: 'invitation.update.rejected', invitationId: id, tenantId, reason: 'not_pending' })
      throw AppException.badRequest(
        InvitationErrorCode.NOT_PENDING,
        'Only invitations in the pending state can be edited',
      )
    }
    this.assertAssignableRole(invitation.role.name, currentUser.role)
    const updateData: {
      token: string
      expiresAt: Date
      email?: string
      roleId?: string
    } = {
      token: randomUUID(),
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
    }
    if (body.email && body.email !== invitation.email) {
      const existingUser = await this.sharedUserRepo.findUniqueEmail(body.email, tenantId)
      if (existingUser) throw AppException.conflict(InvitationErrorCode.EMAIL_TAKEN, 'This email is already registered')
      const existingInv = await this.invitationRepo.findDuplicateEmail(body.email, tenantId, id)
      if (existingInv)
        throw AppException.conflict(InvitationErrorCode.DUPLICATE, 'Another invitation already exists for this email')
      updateData.email = body.email
    }
    if (body.role) {
      const dbRole = await this.prismaService.role.findFirst({ where: { tenantId, name: body.role } })
      if (!dbRole) throw AppException.badRequest(RoleErrorCode.INVALID, 'Invalid role')
      this.assertAssignableRole(dbRole.name, currentUser.role)
      updateData.roleId = dbRole.id
    }
    const updatedInvitation = await this.invitationRepo.updatePending(id, invitation.token, updateData)
    if (!updatedInvitation) {
      throw AppException.badRequest(InvitationErrorCode.NOT_PENDING, 'Invitation state changed before update')
    }
    const tenant = await this.sharedUserRepo.findTenantUnique(tenantId)
    const inviteLink = `${envConfig.FRONTEND_URL}/invite?token=${updateData.token}`
    const emailSent = await this.mailService.sendInvitationEmail({
      to: updatedInvitation.email,
      companyName: tenant?.name || 'Workspace CRM',
      role: updatedInvitation.role.name,
      inviteLink,
      locale: tenant?.defaultLocale ?? 'ru',
    })
    log.info({
      event: 'invitation.updated',
      invitationId: id,
      tenantId,
      changed: [...(updateData.email ? ['email'] : []), ...(updateData.roleId ? ['role'] : [])],
    })
    return {
      ...updatedInvitation,
      emailSent,
      role: updatedInvitation.role.name,
    }
  }

  private assertAssignableRole(role: string, requesterRole: string) {
    if (getRoleWeight(role) > getRequesterRoleWeight(requesterRole)) {
      throw AppException.forbidden(
        InvitationErrorCode.ROLE_ABOVE_SELF,
        'You cannot modify an invitation with a role higher than your own',
      )
    }
  }
}
