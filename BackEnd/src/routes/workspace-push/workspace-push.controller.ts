import { Body, Controller, Delete, Get, Header, HttpCode, Post, Put, UseGuards } from '@nestjs/common'
import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'
import { CurrentUser } from 'src/common/decorators/current-user.decorator'
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard'
import { TenantStatusGuard } from 'src/common/guards/tenant-status.guard'
import { AccessTokenPayload } from 'src/common/types/jwt.type'
import { WorkspacePushService } from './workspace-push.service'

export const endpoint = z
  .string()
  .max(4096)
  .url()
  .refine((value) => {
    return (
      /^https:\/\/fcm\.googleapis\.com\/fcm\/send\/[A-Za-z0-9:_-]+$/.test(value) ||
      /^https:\/\/web\.push\.apple\.com\/[A-Za-z0-9_-]+={0,2}$/.test(value)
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
class EndpointDto extends createZodDto(z.object({ endpoint })) {}

@Controller('workspace/push')
@UseGuards(JwtAuthGuard, TenantStatusGuard)
export class WorkspacePushController {
  constructor(private readonly push: WorkspacePushService) {}

  @Get('key')
  @Header('Cache-Control', 'no-store')
  key() {
    return { publicKey: this.push.publicKey() }
  }

  @Post('subscription/status')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async status(@CurrentUser() user: AccessTokenPayload, @Body() { endpoint }: EndpointDto) {
    return { subscribed: await this.push.hasSubscription(user, endpoint) }
  }

  @Put('subscription')
  async save(@CurrentUser() user: AccessTokenPayload, @Body() subscription: SubscriptionDto) {
    await this.push.save(user, subscription)
    return { subscribed: true }
  }

  @Delete('subscription')
  async remove(@CurrentUser() user: AccessTokenPayload, @Body() { endpoint }: EndpointDto) {
    await this.push.remove(user, endpoint)
    return { subscribed: false }
  }
}
