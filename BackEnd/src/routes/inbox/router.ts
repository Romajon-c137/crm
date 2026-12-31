import { HybridInbox } from './hybrid'
import { MetaInbox } from '../meta-whatsapp/inbox'
import { Injectable, ConflictException, Module } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { WazzupTransport } from '../wazzup/transport'
import { PrismaService } from 'src/common/services/prisma.service'

import { WazzupOAuthService } from '../wazzup/wazzup-oauth.service'
import { WazzupIntakeService } from '../wazzup/wazzup-intake.service'
import { Channel, Transport, Delivery, active } from './channel'
import { AstraTransport } from './astra'
import { InboxStore } from './store'
@Injectable()
export class InboxRouter {
  private adapters: Map<string, Transport>
  constructor(
    private db: PrismaService,
    wz: WazzupTransport,
    astra: AstraTransport,
    readonly hybrid: HybridInbox,
  ) {
    this.adapters = new Map<string, Transport>([
      ['wazzup', wz],
      ['astra', astra],
    ])
  }
  transport(c: Channel) {
    const a = this.adapters.get(c.provider)
    if (!a || !c.ready) throw new ConflictException('Channel offline')
    return a
  }
  async send(tenantId: string, c: Channel, phone: string, text: string, options: Delivery['options'] = {}) {
    const live = await active(this.db, tenantId)
    if (c.channelId !== live.channelId) throw new ConflictException('Channel changed')
    const adapter = this.transport(live)
    const command = { channel: live, phone, text, options, id: options.crmMessageId ?? randomUUID() }
    if (!options.crmMessageId && c.hybrid !== live.hybrid) throw new ConflictException('Hybrid mode changed')
    if (live.hybrid && !options.crmMessageId) {
      return this.hybrid.send(command, () => adapter.send(command))
    }
    return adapter.send(command)
  }
}
@Module({
  providers: [
    HybridInbox,
    MetaInbox,
    InboxRouter,
    WazzupTransport,
    AstraTransport,
    InboxStore,
    WazzupOAuthService,
    WazzupIntakeService,
  ],
  exports: [InboxRouter, AstraTransport, WazzupOAuthService, WazzupIntakeService],
})
export class TransportModule {}
