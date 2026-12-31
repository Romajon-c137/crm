import { ChatImport } from '../inbox/import'
import { InboxController } from '../inbox/controller'
import { TransportModule } from '../inbox/router'
import { AstraWebhook } from '../inbox/webhook'
import { CampaignController } from '../campaigns/campaign.controller'
import { CampaignQueue } from '../campaigns/campaign.queue'
import { WazzupOAuthCallbackController } from './wazzup-oauth-callback.controller'
import { WazzupSummary } from './wazzup-summary'
import { WazzupAssetController } from './wazzup-asset'

import { Module } from '@nestjs/common'
import { WazzupController } from './wazzup.controller'
import { ContactsModule } from '../contacts/contacts.module'
import { DealModule } from '../deal/deal.module'

import { WazzupWebhookController } from './wazzup-webhook.controller'

@Module({
  imports: [TransportModule,ContactsModule, DealModule],
  controllers: [InboxController,AstraWebhook,
    CampaignController,
    WazzupAssetController,
    WazzupController,
    WazzupWebhookController,
    WazzupOAuthCallbackController,
  ],
  providers: [ChatImport, CampaignQueue, WazzupSummary],
})
export class WazzupModule {}
