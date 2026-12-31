import {
  Body,
  Controller,
  Get,
  Post,
  Param,
  Delete,
  UseGuards,
  Res,
  Req,
  Header,
  Injectable,
  ExecutionContext,
  BadRequestException,
} from '@nestjs/common'
import { Throttle } from '@nestjs/throttler'
import { AuthGuard } from '@nestjs/passport'
import { z } from 'zod'
import { randomUUID } from 'node:crypto'
import { Request, Response } from 'express'
import { CurrentUser } from 'src/common/decorators/current-user.decorator'
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard'
import { RolesGuard } from 'src/common/guards/roles.guard'
import { Roles } from 'src/common/decorators/roles.decorator'
import { ROLE } from 'src/common/constants/role.constanst'
import { AccessTokenPayload } from 'src/common/types/jwt.type'
import { PlatformAdminAuthGuard } from '../platform-admin/guards/platform-admin-auth.guard'
import { RedisService } from 'src/common/services/redis.service'
import { TokenService } from 'src/common/services/token.service'
import { PrismaService } from 'src/common/services/prisma.service'
import { AuthService } from './auth.service'
import { PhoneService } from './phone.service'
import { COOKIE_OPTIONS } from './auth.constants'
import { createZodDto } from 'nestjs-zod'

const name = z.string().trim().min(2).max(80)
const pass = z
  .string()
  .min(8)
  .max(72)
  .refine((p) => Buffer.byteLength(p) <= 72)
const code = z.string().regex(/^\d{6}$/)
const token = z.string().min(1).max(130)
const phone = z.string().max(30)
class NewInvite extends createZodDto(z.object({ name, role: z.string().min(1).max(128), phone }).strict()) {}
class Verify extends createZodDto(z.object({ token, code }).strict()) {}
class Preview extends createZodDto(z.object({ token }).strict()) {}
class Reset extends createZodDto(z.object({ phone, code, password: pass }).strict()) {}
class Start extends createZodDto(
  z
    .object({ kind: z.enum(['invite', 'reset']), token: token.optional(), phone: phone.optional() })
    .strict()
    .refine((b) => (b.kind === 'invite' ? !!b.token : !!b.phone)),
) {}
class Finish extends createZodDto(
  z.object({ name, ticket: z.uuid(), password: pass, email: z.email().optional() }).strict(),
) {}
class GoogleBegin extends createZodDto(z.object({ name, ticket: z.uuid() }).strict()) {}
class ChangeNumber extends createZodDto(
  z.object({ memberId: z.string().min(1), phone, code: code.optional() }).strict(),
) {}
class Sender extends createZodDto(z.object({ tenantId: z.string(), channelId: z.string() }).strict()) {}
const temporary = { ...COOKIE_OPTIONS, sameSite: 'lax' as const, maxAge: 600000 }
@Injectable()
export class JoinGoogleGuard extends AuthGuard('google') {
  getAuthenticateOptions(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest<Request>()
    const nonce = req.cookies?.phoneOauth
    if (!nonce || !z.uuid().safeParse(nonce).success) throw new BadRequestException()
    return { state: 'join.' + nonce }
  }
}
@Injectable()
export class PhoneFinish {
  constructor(
    private service: PhoneService,
    private auth: AuthService,
    private db: PrismaService,
    private tokens: TokenService,
    private redis: RedisService,
  ) {}
  async google(
    req: Request,
    profile: { email: string; emailVerified: boolean; providerAccountId: string },
    res: Response,
  ) {
    const nonce = req.cookies?.phoneOauth
    if (!nonce || req.query.state !== 'join.' + nonce) throw new BadRequestException()
    const raw = await this.redis.getClient().getdel('phone:google:' + nonce)
    if (!raw) throw new BadRequestException()
    const { ticket, name } = JSON.parse(raw)
    const result = await this.service.accept(ticket, name, undefined, profile)
    return this.complete(req, res, result)
  }
  async complete(req: Request, res: Response, result: { userId: string; memberId: string; first: boolean }) {
    const agent = req.headers['user-agent'] || ''
    if (result.first && /Android/i.test(agent)) {
      res.clearCookie('accessToken', COOKIE_OPTIONS)
      res.clearCookie('refreshToken', COOKIE_OPTIONS)
      return { path: '/ru/install' }
    }
    const { accessToken, refreshToken } = await this.auth.generateTokens({ userId: result.userId })
    const { sid } = await this.tokens.verifyRefreshToken(refreshToken)
    if (!sid) throw new BadRequestException()
    await this.db.workspaceSession.update({
      where: { id: sid, identityId: result.userId },
      data: { memberId: result.memberId },
    })
    res.cookie('accessToken', accessToken, { ...COOKIE_OPTIONS, maxAge: 900000 })
    res.cookie('refreshToken', refreshToken, { ...COOKIE_OPTIONS, maxAge: 604800000 })
    if (result.first && /iPhone/i.test(agent)) res.cookie('installTip', '1', { ...temporary, httpOnly: false })
    return { path: '/ru/pipeline' }
  }
}
@Controller('phone/invites')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles(ROLE.ADMIN, ROLE.MANAGER)
export class PhoneInvites {
  constructor(private service: PhoneService) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  list(@CurrentUser() u: AccessTokenPayload) {
    return this.service.list(u)
  }
  @Post()
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  create(@CurrentUser() u: AccessTokenPayload, @Body() input: NewInvite) {
    return this.service.invite(u, input)
  }
  @Delete(':id')
  revoke(@CurrentUser() u: AccessTokenPayload, @Param('id') id: string) {
    return this.service.revoke(u, id)
  }
}
@Controller('platform-admin/sender')
@UseGuards(PlatformAdminAuthGuard)
export class SenderAdmin {
  constructor(private service: PhoneService) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  list() {
    return this.service.channels()
  }
  @Post('number')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  changeNumber(@Req() req: Request & { user: { platformAdminId: string } }, @Body() b: ChangeNumber) {
    return this.service.updateNumber(req.user.platformAdminId, b.memberId, b.phone, b.code)
  }
  @Post()
  set(@Body() b: Sender) {
    return this.service.configure(b.tenantId, b.channelId)
  }
}
@Controller('phone')
@Throttle({ default: { limit: 5, ttl: 60000 } })
export class PhoneAuth {
  constructor(
    private service: PhoneService,
    private finish: PhoneFinish,
    private redis: RedisService,
  ) {}
  @Post('preview') preview(@Body() b: Preview) {
    return this.service.preview(b.token)
  }
  @Post('code') code(@Body() b: Start) {
    return this.service.otp(b.kind, b.kind === 'invite' ? b.token! : b.phone!)
  }
  @Post('verify') verify(@Body() b: Verify) {
    return this.service.verify(b.token, b.code)
  }
  @Post('reset') reset(@Body() b: Reset) {
    return this.service.reset(b.phone, b.code, b.password)
  }
  @Post('accept') async accept(@Body() b: Finish, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.finish.complete(req, res, await this.service.accept(b.ticket, b.name, b.password, undefined, b.email))
  }
  @Post('google') async prepare(@Body() b: GoogleBegin, @Res({ passthrough: true }) res: Response) {
    if (!(await this.redis.get('phone:verified:' + b.ticket))) throw new BadRequestException()
    const nonce = randomUUID()
    await this.redis.set('phone:google:' + nonce, b, 600)
    res.cookie('phoneOauth', nonce, temporary)
    return { ok: true }
  }
  @Get('google') @UseGuards(JoinGoogleGuard) google() {}
}
