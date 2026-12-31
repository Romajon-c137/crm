import { BadRequestException, ExecutionContext, Injectable } from '@nestjs/common'
import { randomUUID } from 'crypto'
import { z } from 'zod'
import { PhoneFinish } from './phone.controller'
import {
  Headers,
  Body,
  Controller,
  Delete,
  Get,
  Header,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
  Req,
  Res,
} from '@nestjs/common'
import { ApiTags, ApiOkResponse } from '@nestjs/swagger'
import { Response, Request } from 'express'
import { ZodSerializerDto } from 'nestjs-zod'
import {
  ChangePasswordBodyDto,
  ForgotPasswordBodyDto,
  LoginBodyDto,
  RegisterBodyDto,
  ResetPasswordBodyDto,
} from './auth.dto'
import { AuthService } from './auth.service'
import { WorkspacesService } from './workspaces.service'
import { createZodDto } from 'nestjs-zod'
import { AccountSession, workspaceInput, selectInput } from './workspaces'
import { AccountGuard, JwtAuthGuard } from '../../common/guards/jwt-auth.guard'
import { CurrentUser } from 'src/common/decorators/current-user.decorator'
import { RolesGuard } from 'src/common/guards/roles.guard'
import { Roles } from 'src/common/decorators/roles.decorator'
import { ROLE } from 'src/common/constants/role.constanst'
import { MessageDto } from 'src/common/dto/message.dto'
import { COOKIE_OPTIONS } from './auth.constants'
import { AccessTokenPayload } from 'src/common/types/jwt.type'
import { AuthGuard } from '@nestjs/passport'
import { Throttle } from '@nestjs/throttler'
import { rootLogger } from 'src/common/logger/root-logger'

const googleCookie = { ...COOKIE_OPTIONS, sameSite: 'lax' as const }
class GoogleLinkBody extends createZodDto(
  z.object({ attempt: z.uuid(), password: z.string().min(1).max(128) }).strict(),
) {}

@Injectable()
export class GoogleStartGuard extends AuthGuard('google') {
  getAuthenticateOptions(context: ExecutionContext) {
    const state = randomUUID()
    const res = context.switchToHttp().getResponse<Response>()
    res.clearCookie('googleLink', COOKIE_OPTIONS)
    res.cookie('googleState', state, { ...googleCookie, maxAge: 600000 })
    return { state }
  }
}

class CreateWorkspace extends createZodDto(workspaceInput) {}
class SelectWorkspace extends createZodDto(selectInput) {}
const BRUTE_FORCE_GUARD_THROTTLE = { default: { limit: 5, ttl: 60000 } }

// Module-level logger; `requestId` is attached from CLS per request. Cookie
// values, tokens and `req.user.accessToken` (Google) are never logged.
const log = rootLogger.child({ context: 'AuthController' })

function readRefreshToken(req: Request): string {
  const token: unknown = req.cookies?.refreshToken
  return typeof token === 'string' ? token : ''
}

interface GoogleAuthRequest extends Request {
  user: {
    provider: string
    providerAccountId: string
    email: string
    emailVerified: boolean
    name: string
    picture?: string
    accessToken: string
  }
}

// COOKIE_OPTIONS moved to auth.constants to avoid circular imports

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly phoneFinish: PhoneFinish,
    private readonly workspaces: WorkspacesService,
  ) {}

  @Post('register')
  @Throttle(BRUTE_FORCE_GUARD_THROTTLE)
  async register(@Body() body: RegisterBodyDto, @Res({ passthrough: true }) res: Response) {
    this.cookies(res, await this.authService.register(body))
    return { message: 'Account registered successfully' }
  }

  @UseGuards(AccountGuard)
  @Get('workspaces')
  list(@CurrentUser() account: AccountSession) {
    return this.workspaces.list(account)
  }

  @UseGuards(AccountGuard)
  @Post('workspaces')
  @Throttle(BRUTE_FORCE_GUARD_THROTTLE)
  create(
    @CurrentUser() account: AccountSession,
    @Headers('x-workspace-context') context: string,
    @Body() body: CreateWorkspace,
  ) {
    return this.workspaces.create(account, context, body)
  }

  @UseGuards(AccountGuard)
  @Post('workspaces/select')
  select(
    @CurrentUser() account: AccountSession,
    @Headers('x-workspace-context') context: string,
    @Body() body: SelectWorkspace,
  ) {
    return this.workspaces.select(account, context, body.tenantId)
  }

  @Post('login')
  @Throttle(BRUTE_FORCE_GUARD_THROTTLE)
  @ApiOkResponse({ type: MessageDto })
  @ZodSerializerDto(MessageDto)
  async login(@Body() body: LoginBodyDto, @Res({ passthrough: true }) res: Response) {
    this.cookies(res, await this.authService.login(body))
    return { message: 'Signed in successfully' }
  }

  private cookies(res: Response, { accessToken, refreshToken }: { accessToken: string; refreshToken: string }) {
    res.cookie('accessToken', accessToken, { ...COOKIE_OPTIONS, maxAge: 15 * 60 * 1000 })
    res.cookie('refreshToken', refreshToken, { ...COOKIE_OPTIONS, maxAge: 7 * 24 * 60 * 60 * 1000 })
  }

  @Post('logout')
  @ApiOkResponse({ type: MessageDto })
  @ZodSerializerDto(MessageDto)
  logout(@Res({ passthrough: true }) res: Response, @Req() req: Request) {
    const refreshToken = readRefreshToken(req)

    res.clearCookie('accessToken', COOKIE_OPTIONS)
    res.clearCookie('refreshToken', COOKIE_OPTIONS)
    log.info({ event: 'logout.cookies_cleared' })

    return this.authService.logout(refreshToken)
  }

  @Post('refresh-token')
  @Throttle(BRUTE_FORCE_GUARD_THROTTLE)
  @ApiOkResponse({ type: MessageDto })
  @ZodSerializerDto(MessageDto)
  async refreshToken(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const refreshToken = readRefreshToken(req)
    return this.authService.refreshToken(refreshToken, res)
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  getProfile(@CurrentUser() user: AccessTokenPayload) {
    return this.authService.getProfile(user.userId)
  }

  @UseGuards(AccountGuard)
  @Get('security')
  @Header('Cache-Control', 'no-store')
  getSecurity(@CurrentUser() account: AccountSession) {
    return this.authService.getSecurity(account)
  }

  @UseGuards(AccountGuard)
  @Delete('sessions/:sid')
  @HttpCode(HttpStatus.NO_CONTENT)
  revokeSession(@CurrentUser() account: AccountSession, @Param('sid', ParseUUIDPipe) sid: string) {
    return this.authService.revokeSession(account, sid)
  }

  @UseGuards(AccountGuard)
  @Patch('password')
  @Throttle(BRUTE_FORCE_GUARD_THROTTLE)
  @ApiOkResponse({ type: MessageDto })
  @ZodSerializerDto(MessageDto)
  changePassword(@Body() body: ChangePasswordBodyDto, @CurrentUser() user: AccountSession) {
    return this.authService.changePassword(user.identityId, body)
  }

  // Public (no JwtAuthGuard). Always 200 with the same body, whether or not
  // the email belongs to an account.
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  @Throttle(BRUTE_FORCE_GUARD_THROTTLE)
  @ApiOkResponse({ type: MessageDto })
  @ZodSerializerDto(MessageDto)
  forgotPassword(@Body() body: ForgotPasswordBodyDto) {
    return this.authService.forgotPassword(body)
  }

  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  @Throttle(BRUTE_FORCE_GUARD_THROTTLE)
  @ApiOkResponse({ type: MessageDto })
  @ZodSerializerDto(MessageDto)
  resetPassword(@Body() body: ResetPasswordBodyDto) {
    return this.authService.resetPassword(body)
  }

  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles(ROLE.MANAGER)
  @Get('admin')
  getAdminProfile(@CurrentUser() user: AccessTokenPayload) {
    return { message: 'ADMIN route', user }
  }

  @Get('google')
  @UseGuards(GoogleStartGuard)
  async googleAuth() {
    // Flow automatically redirects to Google Login
  }
  @Get('google/callback')
  @UseGuards(AuthGuard('google'))
  async googleAuthRedirect(@Req() req: GoogleAuthRequest, @Res({ passthrough: true }) res: Response) {
    // req.user contains info returned by GoogleStrategy in validate()
    if (typeof req.query.state === 'string' && req.query.state.startsWith('join.')) {
      const result = await this.phoneFinish.google(req, req.user, res)
      res.redirect(new URL(result.path, process.env.FRONTEND_URL || 'http://localhost:3000').href)
      return
    }
    const state = req.cookies?.googleState
    if (!state || req.query.state !== state) throw new BadRequestException('Invalid Google state')
    res.clearCookie('googleState', googleCookie)
    const user = await this.authService.validateGoogleUser(req.user)
    if ('ticket' in user) {
      const attempt = randomUUID()
      res.cookie('googleLink', attempt + '.' + user.ticket, { ...COOKIE_OPTIONS, maxAge: 300000 })
      res.redirect(new URL('/login?linkGoogle=' + attempt, process.env.FRONTEND_URL || 'http://localhost:3000').href)
      return
    }
    this.cookies(res, await this.authService.generateTokens({ userId: user.id }))
    res.redirect(new URL('/workspaces', process.env.FRONTEND_URL || 'http://localhost:3000').href)
  }

  @Post('google/link')
  @HttpCode(HttpStatus.OK)
  @Throttle(BRUTE_FORCE_GUARD_THROTTLE)
  async linkGoogle(@Req() req: Request, @Body() body: GoogleLinkBody, @Res({ passthrough: true }) res: Response) {
    const origin = new URL(process.env.FRONTEND_URL || 'http://localhost:3000').origin
    if (req.headers.origin !== origin) throw new BadRequestException('Invalid Google link origin')
    const cookie: unknown = req.cookies?.googleLink
    if (typeof cookie !== 'string' || !cookie.startsWith(body.attempt + '.')) {
      throw new BadRequestException('Expired Google sign-in attempt')
    }
    const ticket = cookie.slice(body.attempt.length + 1)
    const user = await this.authService.confirmGoogleLink(ticket, body.password)
    res.clearCookie('googleLink', COOKIE_OPTIONS)
    this.cookies(res, await this.authService.generateTokens({ userId: user.id }))
    return { message: 'Signed in successfully' }
  }
}
