import { Controller, HttpCode, Post, Req, UnauthorizedException } from '@nestjs/common'
import { Request } from 'express'
import { AstraTransport } from './astra'
@Controller('inbox/astra')
export class AstraWebhook {
  constructor(private adapter: AstraTransport) {}
  @Post('events')
  @HttpCode(200)
  async events(@Req() req: Request & { rawBody?: Buffer }) {
    const signature = req.get('X-Webhook-Signature')
    if (!req.rawBody || !signature) throw new UnauthorizedException()
    await this.adapter.receive(req.rawBody, signature, req.body)
    return { ok: true }
  }
}
