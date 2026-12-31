import { IntakeController } from './intake.controller'
import { PipelineTunnelsController } from './pipeline-tunnels.controller'
import { PipelineTunnelsService } from './pipeline-tunnels.service'
import { PipelinesController } from './pipelines.controller'
import { Module } from '@nestjs/common'
import { PipelineStagesController } from './pipeline-stages.controller'
import { PipelineStagesService } from './pipeline-stages.service'
import { PipelineStagesRepository } from './pipeline-stages.repo'

@Module({
  controllers: [IntakeController, PipelineStagesController, PipelinesController, PipelineTunnelsController],
  providers: [PipelineStagesService, PipelineStagesRepository, PipelineTunnelsService],
  // DealModule reads the stages for GET /deals/board.
  exports: [PipelineStagesRepository],
})
export class PipelineStagesModule {}
