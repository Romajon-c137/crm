import {
  Controller,
  Get,
  Header,
  StreamableFile,
  Patch,
  Delete,
  Put,
  Post,
  Body,
  Param,
  UseGuards,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { ApiTags, ApiConsumes } from '@nestjs/swagger'
import { CurrentUser } from 'src/common/decorators/current-user.decorator'
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard'
import { TenantStatusGuard } from 'src/common/guards/tenant-status.guard'
import { RolesGuard } from 'src/common/guards/roles.guard'
import { Roles } from 'src/common/decorators/roles.decorator'
import { ROLE } from 'src/common/constants/role.constanst'
import { AccessTokenPayload } from 'src/common/types/jwt.type'
import { AVATAR_MAX_BYTES, UsersService } from './users.service'
import { UpdateRolePipelineVisibilityDto, UpdateRolePermissionScopeDto, UpdateUserDto, UpdateMeDto } from './users.dto'

@UseGuards(JwtAuthGuard, TenantStatusGuard)
@ApiTags('Users')
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  getUsers(@CurrentUser() user: AccessTokenPayload) {
    return this.usersService.getUsersByTenant(user.tenantId)
  }

  @Get('roles')
  getRoles(@CurrentUser() user: AccessTokenPayload) {
    return this.usersService.getRolesByTenant(user.tenantId)
  }

  @Get('permissions')
  getPermissions() {
    return this.usersService.getAllPermissions()
  }

  // ── Self-service profile ─────────────────────────────────────────────────────
  // Declared before the `:id` routes below so "me" is never captured as an id.

  @Get('me')
  getMe(@CurrentUser() user: AccessTokenPayload) {
    return this.usersService.getMe(user.userId)
  }

  @Patch('me')
  updateMe(@Body() body: UpdateMeDto, @CurrentUser() user: AccessTokenPayload) {
    return this.usersService.updateMe(user.userId, body)
  }

  @Patch('me/avatar')
  @ApiConsumes('multipart/form-data')
  @UseInterceptors(
    FileInterceptor('file', {
      // Hard cap so an oversized body is dropped before buffering the whole
      // file in memory; the service re-checks and returns a localizable error.
      limits: { fileSize: AVATAR_MAX_BYTES },
    }),
  )
  updateMyAvatar(@UploadedFile() file: Express.Multer.File, @CurrentUser() user: AccessTokenPayload) {
    return this.usersService.updateMyAvatar(user.userId, user.tenantId, file)
  }

  @Delete('me/avatar')
  removeMyAvatar(@CurrentUser() user: AccessTokenPayload) {
    return this.usersService.removeMyAvatar(user.userId, user.tenantId)
  }

  @Get(':id/avatar')
  @Header('Cache-Control', 'private, no-store')
  async getAvatar(@Param('id') id: string, @CurrentUser() user: AccessTokenPayload) {
    const { content, mimeType } = await this.usersService.getAvatar(id, user.tenantId)
    return new StreamableFile(content, { type: mimeType })
  }

  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  @Patch('roles/:roleId/permission-scope')
  updateRolePermissionScope(
    @Param('roleId') roleId: string,
    @Body() body: UpdateRolePermissionScopeDto,
    @CurrentUser() user: AccessTokenPayload,
  ) {
    return this.usersService.updateRolePermissionScope(user.tenantId, roleId, body.permissionId, body.scope)
  }

  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  @Patch('roles/:roleId/pipeline-visibility')
  updateRolePipelineVisibility(
    @Param('roleId') roleId: string,
    @Body() body: UpdateRolePipelineVisibilityDto,
    @CurrentUser() user: AccessTokenPayload,
  ) {
    return this.usersService.updateRolePipelineVisibility(user.tenantId, roleId, body)
  }

  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  @Put('roles/:roleId/permissions')
  updateRolePermissions(
    @Param('roleId') roleId: string,
    @Body() body: { permissionIds: string[] },
    @CurrentUser() user: AccessTokenPayload,
  ) {
    return this.usersService.updateRolePermissions(user.tenantId, roleId, body.permissionIds)
  }

  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  @Post('roles')
  createRole(@Body() body: { name: string; description?: string }, @CurrentUser() user: AccessTokenPayload) {
    return this.usersService.createRole(user.tenantId, body)
  }

  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  @Patch('roles/:roleId')
  updateRole(
    @Param('roleId') roleId: string,
    @Body() body: { name: string; description?: string },
    @CurrentUser() user: AccessTokenPayload,
  ) {
    return this.usersService.updateRole(user.tenantId, roleId, body)
  }

  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  @Delete('roles/:roleId')
  deleteRole(@Param('roleId') roleId: string, @CurrentUser() user: AccessTokenPayload) {
    return this.usersService.deleteRole(user.tenantId, roleId)
  }

  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  @Patch(':id')
  updateUser(@Param('id') id: string, @Body() body: UpdateUserDto, @CurrentUser() currentUser: AccessTokenPayload) {
    return this.usersService.updateUser(id, body, currentUser.tenantId, currentUser.userId)
  }

  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  @Delete(':id')
  deleteUser(@Param('id') id: string, @CurrentUser() currentUser: AccessTokenPayload) {
    return this.usersService.deleteUser(id, currentUser.tenantId, currentUser.userId)
  }
}
