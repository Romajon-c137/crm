import { PreferencesController } from './preferences.controller'
import { Module } from '@nestjs/common'
import { TenantsService } from './tenants.service'
import { TenantsController } from './tenants.controller'

@Module({
  controllers: [TenantsController, PreferencesController],
  providers: [TenantsService],
})
export class TenantsModule {}
