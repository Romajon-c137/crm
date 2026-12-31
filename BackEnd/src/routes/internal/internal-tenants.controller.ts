import { updateWorkspaceStatus } from '../auth/workspace-status'
import { RedisService } from 'src/common/services/redis.service'
import { Body, Controller, NotFoundException, Param, Patch, UseGuards } from '@nestjs/common'
import { ApiExcludeController } from '@nestjs/swagger'
import { PrismaService } from 'src/common/services/prisma.service'
import { InternalAdminGuard } from 'src/common/guards/internal-admin.guard'
import { rootLogger } from 'src/common/logger/root-logger'
import { UpdateTenantStatusDto } from './internal-tenants.dto'

const log = rootLogger.child({ context: 'InternalTenantsController' })

/**
 * TODO: replace with a proper admin panel + PLATFORM_ADMIN role.
 *
 * Ops-only endpoint for manually approving / suspending workspaces while there
 * is no platform-admin UI. Protected by a shared secret header
 * (`X-Internal-Admin-Token`), NOT by the normal JWT/roles stack.
 */
@ApiExcludeController()
@Controller('internal/tenants')
@UseGuards(InternalAdminGuard)
export class InternalTenantsController {
  constructor(private readonly prisma: PrismaService, private readonly redis: RedisService) {}

  @Patch(':id/status')
  async updateStatus(@Param('id') id: string, @Body() body: UpdateTenantStatusDto) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id }, select: { id: true, status: true } })
    if (!tenant) {
      throw new NotFoundException('Tenant not found')
    }

    const updated = await updateWorkspaceStatus(this.prisma, this.redis, id, body.status)

    log.warn({
      event: 'internal.tenant.status_changed',
      tenantId: id,
      from: tenant.status,
      to: body.status,
    })

    return { id: updated.id, name: updated.name, slug: updated.slug, status: updated.status }
  }
}
