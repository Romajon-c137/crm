import { Body, Controller, Delete, Get, HttpCode, Param, Put, UseGuards } from '@nestjs/common'
import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'
import { ROLE } from 'src/common/constants/role.constanst'
import { CurrentUser } from 'src/common/decorators/current-user.decorator'
import { Roles } from 'src/common/decorators/roles.decorator'
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard'
import { RolesGuard } from 'src/common/guards/roles.guard'
import { TenantStatusGuard } from 'src/common/guards/tenant-status.guard'
import { AccessTokenPayload } from 'src/common/types/jwt.type'
import { PipelineTunnelsService } from './pipeline-tunnels.service'

class ReplaceTunnelDto extends createZodDto(z.object({ targetStageId: z.string().min(1) }).strict()) {}

@Controller('pipeline-tunnels')
@UseGuards(JwtAuthGuard, TenantStatusGuard, RolesGuard)
@Roles(ROLE.ADMIN)
export class PipelineTunnelsController {
  constructor(private readonly tunnels: PipelineTunnelsService) {}

  @Get()
  list(@CurrentUser() user: AccessTokenPayload) {
    return this.tunnels.list(user.tenantId)
  }

  @Put(':sourceStageId')
  replace(
    @CurrentUser() user: AccessTokenPayload,
    @Param('sourceStageId') sourceStageId: string,
    @Body() body: ReplaceTunnelDto,
  ) {
    return this.tunnels.replace(user.tenantId, sourceStageId, body.targetStageId)
  }

  @Delete(':sourceStageId')
  @HttpCode(204)
  remove(@CurrentUser() user: AccessTokenPayload, @Param('sourceStageId') sourceStageId: string) {
    return this.tunnels.remove(user.tenantId, sourceStageId)
  }
}
