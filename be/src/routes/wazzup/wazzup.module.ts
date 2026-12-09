import { WazzupOAuthService } from './wazzup-oauth.service'
import { Module } from '@nestjs/common'
import { WazzupController } from './wazzup.controller'
import { ContactsModule } from '../contacts/contacts.module'
import { DealModule } from '../deal/deal.module'
import { WazzupIntakeService } from './wazzup-intake.service'
import { WazzupWebhookController } from './wazzup-webhook.controller'

@Module({
  imports: [ContactsModule, DealModule],
  controllers: [WazzupController, WazzupWebhookController],
  providers: [WazzupIntakeService, WazzupOAuthService],
})
export class WazzupModule {}
