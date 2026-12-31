import { Controller, Get, Header, Query, Redirect, Req } from '@nestjs/common'
import { Throttle } from '@nestjs/throttler'
import type { Request } from 'express'
import { WazzupOAuthService } from './wazzup-oauth.service'

export const wazzupOAuthCookie = 'wazzupOAuthBrowser'

@Controller('wazzup/oauth')
export class WazzupOAuthCallbackController {
  constructor(private readonly oauth: WazzupOAuthService) {}

  @Get('callback')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  @Redirect()
  async callback(@Req() req: Request, @Query('state') state: unknown, @Query('code') code: unknown) {
    const browserKey: unknown = req.cookies?.[wazzupOAuthCookie]
    return { url: await this.oauth.completeBrowser(browserKey, state, code) }
  }
}
