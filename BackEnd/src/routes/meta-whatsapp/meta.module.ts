import { InboxStore } from '../inbox/store'
import { MetaInbox } from './inbox'
import { UploadedFile, UseInterceptors } from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { maxMediaBytes } from '../wazzup/wazzup-media'
import { Body, Controller, Delete, Get, Header, Module, Param, Post, Put, Query, UseGuards } from '@nestjs/common'
import { Throttle } from '@nestjs/throttler'
import { createZodDto } from 'nestjs-zod'
import { ROLE } from 'src/common/constants/role.constanst'
import { CurrentUser } from 'src/common/decorators/current-user.decorator'
import { Roles } from 'src/common/decorators/roles.decorator'
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard'
import { RolesGuard } from 'src/common/guards/roles.guard'
import { TenantStatusGuard } from 'src/common/guards/tenant-status.guard'
import { AccessTokenPayload } from 'src/common/types/jwt.type'
import { MetaWebhook } from './webhook'
import { MetaService, signup } from './meta.service'
import { MetaBilling, budgetSchema } from './billing'
class Budget extends createZodDto(budgetSchema) {}
class Grant extends createZodDto(signup) {}
@Controller('meta-whatsapp')
@UseGuards(JwtAuthGuard, TenantStatusGuard, RolesGuard)
@Roles(ROLE.ADMIN)
class MetaController {
  constructor(
    private readonly service: MetaService,
    private readonly inbox: MetaInbox,
    private readonly billing: MetaBilling,
  ) {}
  @Get('inbox')
  @Header('Cache-Control', 'no-store')
  list(@CurrentUser() u: AccessTokenPayload) {
    return this.inbox.list(u.tenantId)
  }
  @Get('inbox/:id/media')
  @Header('Cache-Control', 'no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  media(@CurrentUser() u: AccessTokenPayload, @Param('id') id: string) {
    return this.inbox.media(u.tenantId, id)
  }
  @Post('inbox/:id/reply')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: maxMediaBytes, files: 1, fields: 2 } }))
  reply(
    @CurrentUser() u: AccessTokenPayload,
    @Param('id') id: string,
    @Body() body: unknown,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    return this.inbox.reply(u.tenantId, id, body, file)
  }
  @Get('billing')
  @Header('Cache-Control', 'no-store')
  report(@CurrentUser() u: AccessTokenPayload, @Query('month') month?: string) {
    return this.billing.report(u.tenantId, month)
  }
  @Put('budget')
  budget(@CurrentUser() u: AccessTokenPayload, @Body() data: Budget) {
    return this.billing.save(u.tenantId, data)
  }
  @Get('settings')
  @Header('Cache-Control', 'no-store')
  settings(@CurrentUser() u: AccessTokenPayload) {
    return this.service.settings(u)
  }
  @Post('session')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  session(@CurrentUser() u: AccessTokenPayload) {
    return this.service.session(u)
  }
  @Post('templates')
  @Header('Cache-Control', 'no-store')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  templates(@CurrentUser() u: AccessTokenPayload, @Body() data: Parameters<MetaService['templates']>[1]) {
    return this.service.templates(u, data)
  }
  @Post('connect')
  @Throttle({ default: { limit: 10, ttl: 60000 } })
  connect(@CurrentUser() u: AccessTokenPayload, @Body() data: Grant) {
    return this.service.connect(u, data)
  }
  @Delete('connections/:id')
  disconnect(@CurrentUser() u: AccessTokenPayload, @Param('id') id: string) {
    return this.service.disconnect(u, id)
  }
}
@Module({ controllers: [MetaController, MetaWebhook], providers: [InboxStore, MetaService, MetaBilling, MetaInbox] })
export class MetaWhatsappModule {}
