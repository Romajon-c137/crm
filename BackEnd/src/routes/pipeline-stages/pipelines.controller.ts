import { Body, Controller, Get, Param, Patch, Post, UseGuards } from '@nestjs/common'
import { createZodDto, ZodSerializerDto } from 'nestjs-zod'
import { z } from 'zod'
import { ROLE } from 'src/common/constants/role.constanst'
import { CurrentUser } from 'src/common/decorators/current-user.decorator'
import { Roles } from 'src/common/decorators/roles.decorator'
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard'
import { RolesGuard } from 'src/common/guards/roles.guard'
import { TenantStatusGuard } from 'src/common/guards/tenant-status.guard'
import { AccessTokenPayload } from 'src/common/types/jwt.type'
import { PipelineStagesService } from './pipeline-stages.service'

const PipelineSchema = z.object({ id: z.string(), name: z.string(), isDefault: z.boolean() })

class PipelineNameDto extends createZodDto(z.object({ name: z.string().trim().min(1).max(80) }).strict()) {}
class PipelineDto extends createZodDto(PipelineSchema) {}
class PipelinesDto extends createZodDto(z.array(PipelineSchema)) {}

@Controller('pipelines')
@UseGuards(JwtAuthGuard, TenantStatusGuard)
export class PipelinesController {
  constructor(private readonly service: PipelineStagesService) {}

  @Get()
  @ZodSerializerDto(PipelinesDto)
  list(@CurrentUser() user: AccessTokenPayload) {
    return this.service.listPipelines(user)
  }

  @Post()
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  @ZodSerializerDto(PipelineDto)
  create(@CurrentUser() user: AccessTokenPayload, @Body() body: PipelineNameDto) {
    return this.service.createPipeline(user, body.name)
  }

  @Patch(':pipelineId')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  @ZodSerializerDto(PipelineDto)
  rename(
    @CurrentUser() user: AccessTokenPayload,
    @Param('pipelineId') pipelineId: string,
    @Body() body: PipelineNameDto,
  ) {
    return this.service.renamePipeline(user, pipelineId, body.name)
  }
}
