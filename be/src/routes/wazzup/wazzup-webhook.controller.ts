import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common'
import { WazzupIntakeService } from './wazzup-intake.service'

@Controller('wazzup/webhook')
export class WazzupWebhookController {
  constructor(private readonly intake: WazzupIntakeService) {}

  @Post(':tenantId/:token/partner')
  @HttpCode(200)
  receivePartner(@Param('tenantId') tenantId: string, @Param('token') token: string, @Body() body: unknown) {
    return this.intake.receivePartner(tenantId, token, body)
  }

  @Post(':tenantId/:token')
  @HttpCode(200)
  receive(@Param('tenantId') tenantId: string, @Param('token') token: string, @Body() body: unknown) {
    return this.intake.receive(tenantId, token, body)
  }
}
