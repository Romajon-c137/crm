import { Body, Controller, Delete, Get, Header, Put, UseGuards } from '@nestjs/common'
import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'
import { CurrentUser } from 'src/common/decorators/current-user.decorator'
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard'
import { TenantStatusGuard } from 'src/common/guards/tenant-status.guard'
import { AccessTokenPayload } from 'src/common/types/jwt.type'
import { WorkspacePushService } from './workspace-push.service'

const endpoint = z
  .string()
  .max(4096)
  .url()
  .refine((value) => {
    const url = new URL(value)
    return (
      url.origin === 'https://fcm.googleapis.com' &&
      !url.username &&
      !url.password &&
      /^\/fcm\/send\/[A-Za-z0-9:_-]+$/.test(url.pathname) &&
      !url.search &&
      !url.hash
    )
  })
class SubscriptionDto extends createZodDto(
  z.object({
    endpoint,
    keys: z.object({
      p256dh: z.string().regex(/^[A-Za-z0-9_-]{87}={0,1}$/),
      auth: z.string().regex(/^[A-Za-z0-9_-]{22}={0,2}$/),
    }),
  }),
) {}
class RemoveSubscriptionDto extends createZodDto(z.object({ endpoint })) {}

@Controller('workspace/push')
@UseGuards(JwtAuthGuard, TenantStatusGuard)
export class WorkspacePushController {
  constructor(private readonly push: WorkspacePushService) {}

  @Get('key')
  @Header('Cache-Control', 'no-store')
  key() {
    return { publicKey: this.push.publicKey() }
  }

  @Put('subscription')
  async save(@CurrentUser() user: AccessTokenPayload, @Body() subscription: SubscriptionDto) {
    await this.push.save(user, subscription)
    return { subscribed: true }
  }

  @Delete('subscription')
  async remove(@CurrentUser() user: AccessTokenPayload, @Body() { endpoint }: RemoveSubscriptionDto) {
    await this.push.remove(user, endpoint)
    return { subscribed: false }
  }
}
