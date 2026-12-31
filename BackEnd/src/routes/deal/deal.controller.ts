import {
  Body,
  Controller,
  Optional,
  Patch,
  Post,
  UseGuards,
  Get,
  Delete,
  Param,
  Query,
  HttpCode,
  HttpException,
  HttpStatus,
} from '@nestjs/common'
import { ApiTags, ApiOkResponse } from '@nestjs/swagger'
import { AnalyzeDealBodyType, UpdateDealBodyType } from './deal.model'
import { DealService } from './deal.service'
import { ZodSerializerDto } from 'nestjs-zod'
import {
  ArchiveDealsBodyDto,
  ArchiveDealsResDto,
  CreateDealBodyDto,
  CreateDealResDto,
  GetDealResDto,
  GetDealsPipelineResDto,
  GetDealsBoardResDto,
  GetBoardQueryDto,
  GetPipelineQueryDto,
  UpdateDealResDto,
  UpdateDealStageBodyDto,
  UpdateDealCardBodyDto,
  GetDealHistoryQueryDto,
} from './deal.dto'
import { CreateTaskBodyDto, CreateTasksBulkBodyDto, UpdateTaskBodyDto, TaskResDto } from './task.dto'
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard'
import { TenantStatusGuard } from 'src/common/guards/tenant-status.guard'
import { CurrentUser } from 'src/common/decorators/current-user.decorator'
import { AccessTokenPayload } from 'src/common/types/jwt.type'
import { MessageDto } from 'src/common/dto/message.dto'
import { AiService } from '../ai/ai.service'
import { AiRateLimitGuard } from 'src/common/guards/ai-rate-limit.guard'
import { subscribeToAiStream } from '../ai/ai.sse'
import { Res } from '@nestjs/common'
import { Response } from 'express'
import { SkipThrottle } from '@nestjs/throttler'
import { EventEmitter2 } from '@nestjs/event-emitter'
import { WORKSPACE_DEAL_EVENT, WorkspaceDealEvent } from '../workspace-push/workspace-event'

@UseGuards(JwtAuthGuard, TenantStatusGuard)
@ApiTags('Deals')
@Controller('deals')
export class DealController {
  constructor(
    private readonly dealService: DealService,
    private readonly aiService: AiService,
    @Optional() private readonly events?: EventEmitter2,
  ) {}

  @Post()
  @ApiOkResponse({ type: CreateDealResDto })
  @ZodSerializerDto(CreateDealResDto)
  async create(@Body() body: CreateDealBodyDto, @CurrentUser() user: AccessTokenPayload) {
    const deal = await this.dealService.create(user.tenantId, { ...body }, user)
    if (deal?.id)
      this.events?.emit(WORKSPACE_DEAL_EVENT, {
        tenantId: user.tenantId,
        userId: deal.ownerId,
        dealId: deal.id,
        kind: 'deal',
      } satisfies WorkspaceDealEvent)
    return deal
  }

  @Get('pipeline')
  @ApiOkResponse({ type: GetDealsPipelineResDto })
  @ZodSerializerDto(GetDealsPipelineResDto)
  getPipeline(@CurrentUser() user: AccessTokenPayload, @Query() query: GetPipelineQueryDto) {
    return this.dealService.getPipleline(user.tenantId, user, query)
  }

  // Declared before `:id` so "board" is never captured as an id.
  @Get('board')
  @ApiOkResponse({ type: GetDealsBoardResDto })
  @ZodSerializerDto(GetDealsBoardResDto)
  getBoard(@CurrentUser() user: AccessTokenPayload, @Query() query: GetBoardQueryDto) {
    return this.dealService.getBoard(user.tenantId, user, query)
  }

  @Post('archive')
  @ApiOkResponse({ type: ArchiveDealsResDto })
  @ZodSerializerDto(ArchiveDealsResDto)
  archive(@Body() body: ArchiveDealsBodyDto, @CurrentUser() user: AccessTokenPayload) {
    return this.dealService.setArchived(user.tenantId, body.dealIds, true, user)
  }

  @Post('unarchive')
  @ApiOkResponse({ type: ArchiveDealsResDto })
  @ZodSerializerDto(ArchiveDealsResDto)
  unarchive(@Body() body: ArchiveDealsBodyDto, @CurrentUser() user: AccessTokenPayload) {
    return this.dealService.setArchived(user.tenantId, body.dealIds, false, user)
  }

  @Get(':id')
  @ApiOkResponse({ type: GetDealResDto })
  @ZodSerializerDto(GetDealResDto)
  getDealById(@Param('id') dealId: string, @CurrentUser() user: AccessTokenPayload) {
    return this.dealService.getDealById(dealId, user.tenantId, user)
  }

  @Get(':id/history')
  getHistory(
    @Param('id') dealId: string,
    @CurrentUser() user: AccessTokenPayload,
    @Query() query: GetDealHistoryQueryDto,
  ) {
    return this.dealService.getHistory(dealId, user.tenantId, user, query.cursor)
  }

  @Patch(':id/card')
  @ApiOkResponse({ type: UpdateDealResDto })
  @ZodSerializerDto(UpdateDealResDto)
  updateCard(
    @Param('id') dealId: string,
    @CurrentUser() user: AccessTokenPayload,
    @Body() body: UpdateDealCardBodyDto,
  ) {
    return this.dealService.updateCard(dealId, user.tenantId, body, user)
  }

  @Patch(':id/stage')
  @ApiOkResponse({ type: UpdateDealResDto })
  @ZodSerializerDto(UpdateDealResDto)
  updateStage(
    @Param('id') dealId: string,
    @CurrentUser() user: AccessTokenPayload,
    @Body() body: UpdateDealStageBodyDto,
  ) {
    return this.dealService.updateDealStage(dealId, user.tenantId, body, user)
  }

  @Patch(':id/deadline')
  @ZodSerializerDto(UpdateDealResDto)
  updateDeadline(@Param('id') dealId: string, @CurrentUser() user: AccessTokenPayload, @Body() body: unknown) {
    return this.dealService.updateDeadline(dealId, body, user)
  }

  @Patch(':id')
  @ApiOkResponse({ type: UpdateDealResDto })
  @ZodSerializerDto(UpdateDealResDto)
  update(@Param('id') dealId: string, @CurrentUser() user: AccessTokenPayload, @Body() body: UpdateDealBodyType) {
    return this.dealService.update(dealId, user.tenantId, body, user)
  }

  @Delete(':id')
  @ApiOkResponse({ type: MessageDto })
  @ZodSerializerDto(MessageDto)
  delete(@Param('id') dealId: string, @CurrentUser() user: AccessTokenPayload) {
    return this.dealService.delete(dealId, user.tenantId, user)
  }

  @UseGuards(AiRateLimitGuard)
  @Post(':id/analyze')
  @HttpCode(202)
  async analyze(
    @Param('id') dealId: string,
    @Body() body: AnalyzeDealBodyType,
    @CurrentUser() user: AccessTokenPayload,
  ) {
    try {
      return await this.dealService.analyze(dealId, user.tenantId, user.userId, body, user)
    } catch (err) {
      if (err instanceof HttpException) throw err
      // log original error for debugging before returning generic 503

      console.error('analyze() unexpected error', { err })
      throw new HttpException('AI analysis temporarily unavailable. Please try later.', HttpStatus.SERVICE_UNAVAILABLE)
    }
  }

  @Get(':id/ai-stream')
  @SkipThrottle()
  async aiStream(@Param('id') dealId: string, @CurrentUser() user: AccessTokenPayload, @Res() res: Response) {
    // verify deal exists and belongs to tenant
    await this.dealService.getDealById(dealId, user.tenantId, user)

    // subscribe and keep connection open
    subscribeToAiStream(user.tenantId, dealId, res, user)
    // Express response will be kept open by SSE helper
    return
  }

  @Post(':id/tasks')
  @ApiOkResponse({ type: TaskResDto })
  @ZodSerializerDto(TaskResDto)
  async createTask(
    @Param('id') dealId: string,
    @Body() body: CreateTaskBodyDto,
    @CurrentUser() user: AccessTokenPayload,
  ) {
    return this.dealService.createTask(dealId, user.tenantId, body, user)
  }

  @Post(':id/tasks/bulk')
  async createTasksBulk(
    @Param('id') dealId: string,
    @Body() body: CreateTasksBulkBodyDto,
    @CurrentUser() user: AccessTokenPayload,
  ) {
    return this.dealService.createTasksBulk(dealId, user.tenantId, body.tasks, user)
  }

  @Patch(':id/tasks/:taskId')
  @ApiOkResponse({ type: TaskResDto })
  @ZodSerializerDto(TaskResDto)
  async updateTask(
    @Param('id') dealId: string,
    @Param('taskId') taskId: string,
    @Body() body: UpdateTaskBodyDto,
    @CurrentUser() user: AccessTokenPayload,
  ) {
    return this.dealService.updateTask(dealId, user.tenantId, taskId, body, user)
  }

  @Delete(':id/tasks/:taskId')
  async deleteTask(
    @Param('id') dealId: string,
    @Param('taskId') taskId: string,
    @CurrentUser() user: AccessTokenPayload,
  ) {
    await this.dealService.deleteTask(dealId, user.tenantId, taskId, user)
    return { ok: true }
  }
}
