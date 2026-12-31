import { BILAL_WORKSPACE_SLUG } from 'src/common/constants/workspace-features'
import { BadRequestException, Injectable } from '@nestjs/common'
import { createHash, randomBytes } from 'crypto'
import { AppException, AuthErrorCode } from 'src/common/errors'
import { PrismaService } from 'src/common/services/prisma.service'
import { HashingService } from 'src/common/services/hashing.service'
import {
  ChangePasswordBodyType,
  ForgotPasswordBodyType,
  LoginBodyType,
  RegisterBodyType,
  ResetPasswordBodyType,
} from './auth.model'
import { issueSession } from './session-tokens'
import { SESSION_REVOKED_CHANNEL } from 'src/common/services/session-revocation.service'
import { SharedUserRepository } from 'src/common/repositories/shared-user.repo'
import { TokenService } from 'src/common/services/token.service'
import { AuthRepository } from './auth.repo'
import { Response as ExpressResponse } from 'express'
import { COOKIE_OPTIONS } from './auth.constants'
import { RedisService, RefreshSessionGenerationChangedError } from 'src/common/services/redis.service'
import { rootLogger } from 'src/common/logger/root-logger'
import { MailService } from 'src/common/services/mail.service'
import envConfig from 'src/common/config'
import type { AccountSession } from './workspaces'

// Module-level logger. During an HTTP request the pino `mixin` pulls the
// per-request `requestId` from CLS automatically, so every line here is
// correlated without touching the constructor. Only explicit primitive fields
// are logged (ids, email, role, outcome) — never passwords, tokens, hashes or
// whole request/profile objects.
const log = rootLogger.child({ context: 'AuthService' })

// Password reset. Only the SHA-256 of the reset token is stored, so a Redis
// dump does not yield usable links. The raw token exists only in the email.
const PASSWORD_RESET_TTL_SECONDS = 60 * 60
const PASSWORD_RESET_EMAIL_COOLDOWN_SECONDS = 60
const resetTokenKey = (tokenHash: string) => `auth:reset:${tokenHash}`
const resetUserKey = (userId: string) => `auth:reset:user:${userId}`
const resetCooldownKey = (emailHash: string) => `auth:reset-cooldown:${emailHash}`
const sha256 = (value: string) => createHash('sha256').update(value).digest('hex')

// Same answer whether or not the email exists, so the endpoint cannot be used
// to enumerate accounts.
const FORGOT_PASSWORD_RESPONSE = {
  message: 'If an account with this email exists, we have sent password reset instructions to it',
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prismaService: PrismaService,
    private readonly hashingService: HashingService,
    private readonly sharedUserRepository: SharedUserRepository,
    private readonly tokenService: TokenService,
    private readonly authRepository: AuthRepository,
    private readonly redisService: RedisService,
    private readonly mailService: MailService,
  ) {}

  async register(body: RegisterBodyType) {
    const password = await this.hashingService.hash(body.password)
    try {
      const account = await this.prismaService.identity.create({
        data: { email: body.email, name: body.name, password },
      })
      return this.generateTokens({ userId: account.id })
    } catch (error) {
      if ((error as { code?: string }).code === 'P2002')
        throw AppException.conflict(AuthErrorCode.EMAIL_TAKEN, 'Email already registered')
      throw error
    }
  }

  async login(body: LoginBodyType) {
    log.info({ event: 'login.attempt' })
    const user = await this.authRepository.findUserByEmail(body.email)

    if (!user?.password) {
      log.warn({ event: 'login.failed', reason: 'user_not_found' })
      throw AppException.unauthorized(AuthErrorCode.INVALID_CREDENTIALS, 'Incorrect email or password')
    }

    const sessionGeneration = await this.redisService.getRefreshSessionGeneration(user.id)
    const isPasswordValid = await this.hashingService.compare(body.password, user.password)
    if (!isPasswordValid) {
      log.warn({ event: 'login.failed', email: body.email, userId: user.id, reason: 'bad_password' })
      throw AppException.unprocessable(AuthErrorCode.WRONG_PASSWORD, 'Wrong password. Please try again.', {
        path: 'password',
      })
    }

    return issueSession(
      this.prismaService,
      this.tokenService,
      this.redisService,
      user.id,
      undefined,
      sessionGeneration,
      user.password,
    )
  }

  async getSecurity({ identityId, sid }: AccountSession) {
    const identity = await this.prismaService.identity.findUnique({
      where: { id: identityId, disabledAt: null },
      select: {
        email: true,
        password: true,
        phoneIdentity: { select: { phone: true } },
        accounts: { where: { provider: 'google' }, select: { id: true }, take: 1 },
        sessions: { where: { expiresAt: { gt: new Date() } }, select: { id: true, expiresAt: true } },
      },
    })
    if (!identity) throw AppException.unauthorized(AuthErrorCode.INVALID_CREDENTIALS, 'Account is unavailable')

    return {
      email: identity.email.toLowerCase().endsWith('@phone.invalid') ? null : identity.email,
      phone: identity.phoneIdentity?.phone ?? null,
      hasPassword: identity.password !== null,
      hasGoogle: identity.accounts.length > 0,
      sessions: identity.sessions.map(({ id, expiresAt }) => ({ id, current: id === sid, expiresAt })),
    }
  }

  async revokeSession(account: AccountSession, targetSid: string) {
    const sid = targetSid.toLowerCase()
    if (sid === account.sid.toLowerCase()) throw new BadRequestException('Use sign out to end the current session')

    const { count } = await this.prismaService.workspaceSession.deleteMany({
      where: { id: sid, identityId: account.identityId, expiresAt: { gt: new Date() } },
    })
    if (!count) return
    // The database already invalidated this session. Retry the socket notification
    // here since a second DELETE cannot prove ownership after deletion.
    for (const delay of [0, 150, 600]) {
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay))
      try {
        await this.redisService.publish(SESSION_REVOKED_CHANNEL, { sid })
        return
      } catch {
        log.warn({ event: 'security.disconnect.retry', delay })
      }
    }
    await this.redisService.publish(SESSION_REVOKED_CHANNEL, { sid })
  }

  async logout(refreshToken: string) {
    // The refresh token value itself is a credential — never logged.
    const decoded = refreshToken ? await this.tokenService.verifyRefreshToken(refreshToken).catch(() => null) : null
    if (decoded?.sid) {
      // A concurrent refresh may already have removed the presented key.
      // The signed session ID still identifies the session being logged out.
      await this.prismaService.workspaceSession.deleteMany({
        where: { id: decoded.sid, identityId: decoded.userId },
      })
      await this.redisService.publish(SESSION_REVOKED_CHANNEL, { sid: decoded.sid }).catch(() => undefined)
    }
    if (decoded) {
      await this.redisService.delete(`auth:refresh:${refreshToken}`)
      await this.redisService.removeFromSet(`auth:refresh:user:${decoded.userId}`, refreshToken)
    }
    log.info({ event: 'logout' })
    return { message: 'Signed out successfully' }
  }

  generateTokens({ userId, sid, sessionGeneration }: { userId: string; sid?: string; sessionGeneration?: number }) {
    return issueSession(this.prismaService, this.tokenService, this.redisService, userId, sid, sessionGeneration)
  }

  async refreshToken(refreshToken: string, res: ExpressResponse) {
    if (!refreshToken) {
      log.warn({ event: 'refresh.failed', reason: 'no_token' })
      throw AppException.unauthorized(AuthErrorCode.REFRESH_TOKEN_MISSING, 'Refresh token not found')
    }

    let userId: string
    try {
      const decoded = await this.tokenService.verifyRefreshToken(refreshToken)
      userId = decoded.userId
    } catch {
      log.warn({ event: 'refresh.failed', reason: 'invalid' })
      throw AppException.unauthorized(AuthErrorCode.REFRESH_TOKEN_INVALID, 'Refresh token is invalid or has expired')
    }

    const refreshKey = `auth:refresh:${refreshToken}`
    const rotationLockKey = `auth:refresh:rotation:${sha256(refreshToken)}`
    const rotationOwner = randomBytes(16).toString('hex')
    if (!(await this.redisService.acquireLock(rotationLockKey, rotationOwner, 10))) {
      log.warn({ event: 'refresh.failed', userId, reason: 'rotation_in_progress' })
      throw AppException.unauthorized(
        AuthErrorCode.REFRESH_TOKEN_NOT_IN_STORE,
        'Refresh token is already being rotated',
      )
    }

    try {
      const storedToken = await this.redisService.get(refreshKey)
      if (!storedToken) {
        log.warn({ event: 'refresh.failed', userId, reason: 'not_in_store' })
        throw AppException.unauthorized(
          AuthErrorCode.REFRESH_TOKEN_NOT_IN_STORE,
          'Refresh token does not exist in the current session',
        )
      }

      // Existing pre-migration refresh sessions have no sid. Upgrade once,
      // only if the original member still exists. Never restore its tenant.
      const legacy = !storedToken.sid
      const valid =
        storedToken.userId === userId &&
        (!legacy ||
          (await this.prismaService.user.findUnique({
            where: {
              id: userId,
              identityId: userId,
              tenantId: storedToken.tenantId,
              deletedAt: null,
              identity: { disabledAt: null },
            },
            select: { id: true },
          })))
      if (!valid) {
        await this.redisService.delete(refreshKey)
        await this.redisService.removeFromSet(`auth:refresh:user:${userId}`, refreshToken)
        log.warn({ event: 'refresh.failed', userId, reason: 'user_deactivated' })
        throw AppException.unauthorized(AuthErrorCode.REFRESH_TOKEN_INVALID, 'Refresh token is invalid or has expired')
      }

      let tokens: { accessToken: string; refreshToken: string }
      try {
        tokens = await this.generateTokens({
          userId,
          sid: storedToken.sid,
          sessionGeneration: storedToken.generation ?? 0,
        })
      } catch (error) {
        if (error instanceof RefreshSessionGenerationChangedError) {
          throw AppException.unauthorized(
            AuthErrorCode.REFRESH_TOKEN_NOT_IN_STORE,
            'Refresh sessions were revoked while the token was rotating',
          )
        }
        throw error
      }

      await this.redisService.delete(refreshKey)
      await this.redisService.removeFromSet(`auth:refresh:user:${userId}`, refreshToken)

      res.cookie('accessToken', tokens.accessToken, {
        ...COOKIE_OPTIONS,
        maxAge: 15 * 60 * 1000,
      })

      res.cookie('refreshToken', tokens.refreshToken, {
        ...COOKIE_OPTIONS,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      })

      log.info({ event: 'refresh.success', userId, tenantId: storedToken.tenantId })
      return { message: 'Token refreshed successfully' }
    } finally {
      await this.redisService.releaseLock(rotationLockKey, rotationOwner)
    }
  }

  async getProfile(userId: string) {
    const user = await this.prismaService.user.findUnique({
      where: { id: userId, deletedAt: null },
      include: {
        role: true,
        identity: { select: { password: true } },
        tenant: {
          select: {
            name: true,
            status: true,
            slug: true,
            pipelines: { where: { assignMasterOnClaim: true }, select: { id: true }, take: 1 },
          },
        },
      },
    })
    if (!user) {
      log.warn({ event: 'profile.fetch', userId, reason: 'not_found' })
      return null
    }

    // Fetch permissions list via user's role (Using Redis Cache)
    const cacheKey = `tenant:${user.tenantId}:role:${user.role.name}:permissions`
    let permissions = await this.redisService.get(cacheKey)
    const permissionsCacheHit = Boolean(permissions)

    if (!permissions) {
      const dbRolePermissions = await this.prismaService.rolePermission.findMany({
        where: {
          roleId: user.roleId,
        },
        include: {
          permission: true,
        },
      })

      permissions = dbRolePermissions.map((rp) => ({
        action: rp.permission.action,
        subject: rp.permission.subject,
        conditions: rp.conditions,
      }))

      // Cache in Redis (TTL: 1 hour)
      await this.redisService.set(cacheKey, permissions, 3600)
    }

    const pipelineRules = user.role.pipelineVisibility
    const pipelineEntries =
      pipelineRules && typeof pipelineRules === 'object' && !Array.isArray(pipelineRules)
        ? Object.entries(pipelineRules)
        : []
    const hasExplicitPipelineAccess = pipelineEntries.some(
      ([key, scope]) => key.startsWith('pipeline:') && (scope === 'ALL' || scope === 'OWN' || scope === 'VIEW'),
    )
    const profilePermissions =
      hasExplicitPipelineAccess &&
      Array.isArray(permissions) &&
      !permissions.some(({ action, subject }) => action === 'read' && subject === 'Deal')
        ? [...permissions, { action: 'read', subject: 'Deal', conditions: null }]
        : permissions

    log.debug({ event: 'profile.fetch', userId, tenantId: user.tenantId, permissionsCacheHit })
    return {
      id: user.id,
      email: user.email.endsWith('@phone.invalid') ? '' : user.email,
      phone: user.email.endsWith('@phone.invalid')
        ? (
            await this.prismaService.$queryRaw<
              { phone: string }[]
            >`SELECT phone FROM "PhoneIdentity" WHERE "identityId"=${user.identityId}`
          )[0]?.phone
        : undefined,
      name: user.name,
      avatarUrl: user.avatarUrl,
      role: user.role.name, // Map string
      tenantId: user.tenantId,
      // Lets the frontend hide the "change password" form for accounts that
      // only have a Google identity (no local password to verify against).
      hasPassword: user.identity.password !== null,
      tenantName: user.tenant.name,
      // Lets the frontend show the "awaiting approval" / "suspended" screen
      // instead of the dashboard. GET /auth/me stays reachable for non-ACTIVE
      // tenants (no TenantStatusGuard) precisely so this field can be read.
      tenantStatus: user.tenant.status,
      dealCardDeadlineEnabled: user.tenant.slug === BILAL_WORKSPACE_SLUG,
      usesPipelineVisibility: pipelineEntries.length > 0 || !!user.tenant.pipelines?.length,
      permissions: profilePermissions,
    }
  }

  async changePassword(userId: string, body: ChangePasswordBodyType) {
    const user = await this.prismaService.identity.findUnique({ where: { id: userId } })
    if (!user) {
      log.warn({ event: 'password.change', userId, reason: 'user_not_found' })
      throw AppException.unauthorized(AuthErrorCode.INVALID_CREDENTIALS, 'User not found')
    }

    // Google-only accounts have no local password to verify against. Setting one
    // from here would need its own "create password" flow — out of scope.
    if (user.password === null) {
      log.warn({ event: 'password.change', userId, reason: 'oauth_no_password' })
      throw AppException.badRequest(
        AuthErrorCode.OAUTH_NO_PASSWORD,
        'This account signs in with Google and has no password to change',
      )
    }

    const currentValid = await this.hashingService.compare(body.currentPassword, user.password)
    if (!currentValid) {
      log.warn({ event: 'password.change', userId, reason: 'wrong_current_password' })
      throw AppException.unprocessable(AuthErrorCode.WRONG_PASSWORD, 'Current password is incorrect', {
        path: 'currentPassword',
      })
    }

    if (await this.hashingService.compare(body.newPassword, user.password)) {
      throw AppException.badRequest(AuthErrorCode.PASSWORD_SAME, 'New password must differ from the current one', {
        path: 'newPassword',
      })
    }

    const hashedPassword = await this.hashingService.hash(body.newPassword)
    await this.prismaService.$transaction([
      this.prismaService.identity.update({ where: { id: userId }, data: { password: hashedPassword } }),
      this.prismaService.workspaceSession.deleteMany({ where: { identityId: userId } }),
    ])
    await this.redisService.publish(SESSION_REVOKED_CHANNEL, { identityId: userId })
    const revokedSessions = await this.redisService.deleteUserRefreshSessions(userId)

    log.info({ event: 'password.change', userId, outcome: 'success', revokedSessions })
    return { message: 'Password changed successfully' }
  }

  async forgotPassword({ email, locale }: ForgotPasswordBodyType) {
    const redis = this.redisService.getClient()

    // One email per address per minute. Checked before the user lookup so the
    // pause behaves the same for known and unknown addresses. Lower-cased only
    // for the key, so case variants of one address share the pause.
    const cooldownSet = await redis.set(
      resetCooldownKey(sha256(email.toLowerCase())),
      '1',
      'EX',
      PASSWORD_RESET_EMAIL_COOLDOWN_SECONDS,
      'NX',
    )
    if (cooldownSet !== 'OK') {
      log.info({ event: 'password.forgot', outcome: 'cooldown' })
      return FORGOT_PASSWORD_RESPONSE
    }

    // Same lookup as login: exact email, deactivated members excluded.
    const user = await this.authRepository.findUserByEmail(email)
    if (!user) {
      log.info({ event: 'password.forgot', outcome: 'unknown_email' })
      return FORGOT_PASSWORD_RESPONSE
    }

    if (user.password === null) {
      this.sendPasswordResetEmailInBackground({ to: user.email, resetLink: null, locale }, user.id)
      log.info({ event: 'password.forgot', userId: user.id, outcome: 'google_only_notice' })
      return FORGOT_PASSWORD_RESPONSE
    }

    const token = randomBytes(32).toString('base64url')
    const tokenHash = sha256(token)

    // A new request invalidates the previous link of this user.
    const previousHash = await redis.get(resetUserKey(user.id))
    if (previousHash) {
      await redis.del(resetTokenKey(previousHash))
    }
    await redis.set(resetTokenKey(tokenHash), user.id, 'EX', PASSWORD_RESET_TTL_SECONDS)
    await redis.set(resetUserKey(user.id), tokenHash, 'EX', PASSWORD_RESET_TTL_SECONDS)

    // Built from config only — never from request headers (Host / Origin).
    const resetLink = `${envConfig.FRONTEND_URL.replace(/\/$/, '')}/${locale}/reset-password?token=${token}`
    this.sendPasswordResetEmailInBackground({ to: user.email, resetLink, locale }, user.id)

    log.info({ event: 'password.forgot', userId: user.id, outcome: 'reset_link_issued' })
    return FORGOT_PASSWORD_RESPONSE
  }

  // Not awaited: waiting for the mail provider would make the response slower
  // for existing accounts than for unknown ones and leak which emails exist.
  private sendPasswordResetEmailInBackground(
    args: { to: string; resetLink: string | null; locale: string },
    userId: string,
  ) {
    this.mailService
      .sendPasswordResetEmail(args)
      .then((sent) => {
        if (!sent) log.error({ event: 'password.forgot.mail_failed', userId })
      })
      .catch((err: unknown) => {
        log.error({
          event: 'password.forgot.mail_failed',
          userId,
          error: err instanceof Error ? err.message : 'unknown error',
        })
      })
  }

  async resetPassword({ token, newPassword }: ResetPasswordBodyType) {
    const redis = this.redisService.getClient()
    const tokenHash = sha256(token)

    const userId = await redis.get(resetTokenKey(tokenHash))
    if (!userId) {
      log.warn({ event: 'password.reset', outcome: 'rejected', reason: 'token_not_found' })
      throw this.passwordResetTokenInvalid()
    }

    // Single use: of two concurrent requests with the same token only the one
    // whose DEL actually removed the key may continue.
    const deleted = await redis.del(resetTokenKey(tokenHash))
    if (deleted !== 1) {
      log.warn({ event: 'password.reset', userId, outcome: 'rejected', reason: 'token_already_used' })
      throw this.passwordResetTokenInvalid()
    }

    const user = await this.prismaService.identity.findUnique({
      where: { id: userId, disabledAt: null },
      select: { id: true },
    })
    if (!user) {
      log.warn({ event: 'password.reset', userId, outcome: 'rejected', reason: 'user_not_found' })
      throw this.passwordResetTokenInvalid()
    }

    const hashedPassword = await this.hashingService.hash(newPassword)
    await this.prismaService.$transaction([
      this.prismaService.identity.update({ where: { id: userId }, data: { password: hashedPassword } }),
      this.prismaService.refreshToken.deleteMany({ where: { userId } }),
      this.prismaService.workspaceSession.deleteMany({ where: { identityId: userId } }),
    ])

    // Drop the per-user pointer; if a newer link was requested meanwhile, kill
    // that one too — the password has just been changed.
    const currentHash = await redis.get(resetUserKey(userId))
    if (currentHash && currentHash !== tokenHash) {
      await redis.del(resetTokenKey(currentHash))
    }
    await redis.del(resetUserKey(userId))

    await this.redisService.publish(SESSION_REVOKED_CHANNEL, { identityId: userId })
    const revokedSessions = await this.redisService.deleteUserRefreshSessions(userId)

    log.info({ event: 'password.reset', userId, outcome: 'success', revokedSessions })
    return { message: 'Password has been reset successfully' }
  }

  // 400, not 401: a 401 would make the frontend axios interceptor try a token
  // refresh and redirect to /login.
  private passwordResetTokenInvalid() {
    return AppException.badRequest(
      AuthErrorCode.PASSWORD_RESET_TOKEN_INVALID,
      'Password reset link is invalid or has expired',
    )
  }

  async validateGoogleUser(profile: {
    provider: string
    providerAccountId: string
    email: string
    emailVerified: boolean
    name: string
  }) {
    // `profile` also carries a Google `accessToken` upstream — never pass the
    // whole object to the logger; destructure the safe fields only.
    const { provider, providerAccountId, email, emailVerified, name } = profile
    log.info({ event: 'google.login', email, provider, emailVerified })
    // Defense-in-depth: the Google strategy already rejects unverified emails
    // before this is called, but account-linking below is security-critical
    // (an unverified email would let an attacker silently take over an
    // existing password-based account), so re-check here rather than trust
    // the caller.
    if (!emailVerified) {
      log.warn({ event: 'google.login', email, outcome: 'rejected_unverified' })
      throw AppException.unauthorized(AuthErrorCode.GOOGLE_EMAIL_NOT_VERIFIED, 'Google email is not verified')
    }
    const account = await this.prismaService.account.findUnique({
      where: { provider_providerAccountId: { provider, providerAccountId } },
      include: { identity: { select: { id: true, disabledAt: true } } },
    })
    if (account) {
      if (account.identity.disabledAt)
        throw AppException.unauthorized(AuthErrorCode.INVALID_CREDENTIALS, 'Account disabled')
      return { id: account.identity.id }
    }
    // The local password may have been set before the mailbox was verified.
    const existing = await this.prismaService.identity.findUnique({
      where: { email },
      select: { id: true, disabledAt: true, password: true, accounts: { where: { provider }, select: { id: true } } },
    })
    if (existing) {
      if (existing.disabledAt || !existing.password || existing.accounts.length) {
        throw AppException.unauthorized(AuthErrorCode.INVALID_CREDENTIALS, 'Google sign-in unavailable')
      }
      const ticket = randomBytes(32).toString('hex')
      await this.redisService
        .getClient()
        .set('auth:google-link:' + ticket, JSON.stringify({ id: existing.id, email, providerAccountId }), 'EX', 300)
      return { ticket }
    }
    return this.prismaService.identity.create({
      data: { email, name, accounts: { create: { provider, providerAccountId } } },
      select: { id: true },
    })
  }

  async confirmGoogleLink(ticket: unknown, password: string) {
    const invalid = () => AppException.unauthorized(AuthErrorCode.INVALID_CREDENTIALS, 'Google link not confirmed')
    if (typeof ticket !== 'string' || !/^[a-f0-9]{64}$/.test(ticket)) throw invalid()
    const redis = this.redisService.getClient()
    const key = 'auth:google-link:' + ticket
    const raw = await redis.get(key)
    if (!raw) throw invalid()
    const { id, email, providerAccountId }: { id: string; email: string; providerAccountId: string } = JSON.parse(raw)
    const eligible = { id, email, disabledAt: null, accounts: { none: { provider: 'google' } } }
    const identity = await this.prismaService.identity.findUnique({
      where: eligible,
      select: { password: true },
    })
    if (!identity?.password || !(await this.hashingService.compare(password, identity.password))) throw invalid()
    if (!(await redis.del(key))) throw invalid()
    try {
      return await this.prismaService.identity.update({
        where: { ...eligible, password: identity.password },
        data: { accounts: { create: { provider: 'google', providerAccountId } } },
        select: { id: true },
      })
    } catch (error) {
      if (error?.code === 'P2002' || error?.code === 'P2025') throw invalid()
      throw error
    }
  }
}
