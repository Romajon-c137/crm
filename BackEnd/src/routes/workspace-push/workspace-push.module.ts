import { Module } from '@nestjs/common'
import { WorkspacePushController } from './workspace-push.controller'
import { WorkspacePushService } from './workspace-push.service'

@Module({
  controllers: [WorkspacePushController],
  exports: [WorkspacePushService],
  providers: [WorkspacePushService],
})
export class WorkspacePushModule {}
