import {
  Body,
  Controller,
  Delete,
  Get,
  Header,
  Param,
  Query,
  Patch,
  Post,
  Put,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { CurrentUser } from 'src/common/decorators/current-user.decorator'
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard'
import { TenantStatusGuard } from 'src/common/guards/tenant-status.guard'
import { AccessTokenPayload } from 'src/common/types/jwt.type'
import { DealFieldsService } from './deal-fields.service'
import { maxFileBytes } from './deal-fields.model'

@UseGuards(JwtAuthGuard, TenantStatusGuard)
@Controller()
export class DealFieldsController {
  constructor(private readonly fields: DealFieldsService) {}

  @Get('deal-fields/creation')
  @Header('Cache-Control', 'private, no-store')
  creation(@CurrentUser() user: AccessTokenPayload, @Query('stageId') stageId?: string) {
    return this.fields.creation(user,stageId)
  }

  @Put('deal-fields/creation')
  saveCreation(@CurrentUser() user: AccessTokenPayload, @Body() body: unknown) {
    return this.fields.saveCreation(user,body)
  }

  @Get('deal-fields')
  settings(@CurrentUser() user: AccessTokenPayload) {
    return this.fields.settings(user)
  }

  @Post('deal-fields')
  create(@CurrentUser() user: AccessTokenPayload, @Body() body: unknown) {
    return this.fields.saveSettings(user, body)
  }

  @Patch('deal-fields/:fieldId')
  update(@CurrentUser() user: AccessTokenPayload, @Param('fieldId') fieldId: string, @Body() body: unknown) {
    return this.fields.saveSettings(user, body, fieldId)
  }

  @Get('deals/:dealId/fields')
  @Header('Cache-Control', 'private, no-store')
  list(@CurrentUser() user: AccessTokenPayload, @Param('dealId') dealId: string) {
    return this.fields.list(user, dealId)
  }

  @Put('deals/:dealId/fields/:fieldId')
  save(
    @CurrentUser() user: AccessTokenPayload,
    @Param('dealId') dealId: string,
    @Param('fieldId') fieldId: string,
    @Body('value') value: unknown,
  ) {
    return this.fields.saveValue(user, dealId, fieldId, value)
  }

  @Delete('deals/:dealId/fields/:fieldId')
  clear(@CurrentUser() user: AccessTokenPayload, @Param('dealId') dealId: string, @Param('fieldId') fieldId: string) {
    return this.fields.saveValue(user, dealId, fieldId, null)
  }

  @Put('deals/:dealId/fields/:fieldId/file')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: maxFileBytes, files: 1, fields: 1, fieldSize: 1024 } }),
  )
  upload(
    @CurrentUser() user: AccessTokenPayload,
    @Param('dealId') dealId: string,
    @Param('fieldId') fieldId: string,
    @Body('fileName') fileName: unknown,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    const upload = file && typeof fileName === 'string' ? { ...file, originalname: fileName } : file
    return this.fields.saveValue(user, dealId, fieldId, undefined, upload)
  }

  @Get('deals/:dealId/fields/:fieldId/file')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async download(
    @CurrentUser() user: AccessTokenPayload,
    @Param('dealId') dealId: string,
    @Param('fieldId') fieldId: string,
  ) {
    const file = await this.fields.download(user, dealId, fieldId)
    const name = encodeURIComponent(file.name).replace(/['()*]/g, (char) => '%' + char.charCodeAt(0).toString(16))
    return new StreamableFile(file.data, {
      disposition: `attachment; filename*=UTF-8''${name}`,
      type: 'application/octet-stream',
    })
  }
}
