import { AiModule } from '../ai/ai.module'
import { Module } from '@nestjs/common'
import { ContactActivitiesController, DealActivitiesController, ActivitiesController } from './activities.controller'
import { ActivitiesService } from './activities.service'
import { ActivitiesRepository } from './activities.repo'
import { ContactsRepository } from '../contacts/contacts.repo'
import { DealRepository } from '../deal/deal.repo'

@Module({
  imports: [AiModule],
  controllers: [ContactActivitiesController, DealActivitiesController, ActivitiesController],
  providers: [ActivitiesService, ActivitiesRepository, ContactsRepository, DealRepository],
})
export class ActivitiesModule {}
