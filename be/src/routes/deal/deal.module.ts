import { Module } from '@nestjs/common'
import { DealController } from './deal.controller'
import { DealService } from './deal.service'
import { DealRepository } from './deal.repo'
import { TaskRepository } from './task.repo'
import { DealFieldsController } from '../deal-fields/deal-fields.controller'
import { DealFieldsService } from '../deal-fields/deal-fields.service'
import { PrismaService } from 'src/common/services/prisma.service'
import { AiModule } from 'src/routes/ai/ai.module'
import { ContactsRepository } from '../contacts/contacts.repo'
import { PipelineStagesModule } from '../pipeline-stages/pipeline-stages.module'

@Module({
  imports: [AiModule, PipelineStagesModule],
  controllers: [DealController, DealFieldsController],
  exports: [DealService],
  providers: [DealService, DealFieldsService, DealRepository, TaskRepository, PrismaService, ContactsRepository],
})
export class DealModule {}
