import { Injectable } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { z } from 'zod'
import { PrismaService } from 'src/common/services/prisma.service'
import { WazzupOAuthService, partnerRequest } from './wazzup-oauth.service'
import { WazzupIntakeService } from './wazzup-intake.service'
import { Channel, Transport, Delivery } from '../inbox/channel'
@Injectable()
export class WazzupTransport implements Transport {
  constructor(
    private db: PrismaService,
    private adapter: WazzupIntakeService,
    private oauth: WazzupOAuthService,
  ) {}
  private credentials(c: Channel) {
    return this.db.tenantWazzupConnection.findFirstOrThrow({ where: { tenantId: c.tenantId, channelId: c.channelId } })
  }
  async send({ channel: c, phone, text, options, id }: Delivery) {
    return this.adapter.send(c.tenantId, await this.credentials(c), phone, text, { ...options, crmMessageId: id })
  }
  async change(c: Channel, phone: string, id: string, text?: string) {
    return this.adapter.changeOutgoing(c.tenantId, await this.credentials(c), z.string().uuid().parse(id), text)
  }
  async system(c: Channel, phone: string, text: string) {
    const line = await this.credentials(c),
      oauth = this.oauth
    const token = await oauth.accessToken(line.tenantId, line)

    if (line.oauthExpiresAt) {
      await partnerRequest(token, 'messages', z.object({ data: z.object({ request_id: z.string().uuid() }) }), 'POST', {
        channel_id: line.channelId,
        ext_message_id: randomUUID(),
        recipient: { chat_type: 'whatsapp', chat_id: phone },
        text,
      })
    } else {
      const resp = await fetch('https://api.wazzup24.com/v3/message', {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(5500),
        headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          channelId: line.channelId,
          chatId: phone,
          chatType: 'whatsapp',
          crmMessageId: randomUUID(),
          text,
        }),
      })
      if (!resp.ok || !z.object({ messageId: z.string().min(1) }).safeParse(await resp.json()).success)
        throw new Error()
    }
  }
}
