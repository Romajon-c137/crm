import { TransportModule } from '../inbox/router'
import { PhoneService } from './phone.service'
import { PhoneInvites, PhoneAuth, SenderAdmin, PhoneFinish, JoinGoogleGuard } from './phone.controller'

import { WorkspacesService } from './workspaces.service'
import { Module } from '@nestjs/common'
import { AuthService } from './auth.service'
import { AuthController } from './auth.controller'
import { CommonModule } from 'src/common/common.module'
import { AuthRepository } from './auth.repo'
import { JwtModule } from '@nestjs/jwt'
import envConfig from 'src/common/config'
import { JwtStrategy } from './strategies/jwt.strategy'
import { GoogleStrategy } from './strategies/google.strategy'

@Module({
  imports: [
    CommonModule,TransportModule,
    JwtModule.register({
      secret: envConfig.ACCESS_TOKEN_SECRET,
      signOptions: { expiresIn: '60s' },
    }),
  ],
  providers: [PhoneService,PhoneFinish,JoinGoogleGuard,WorkspacesService, AuthService, AuthRepository, JwtStrategy, GoogleStrategy],
  controllers: [AuthController,PhoneInvites,PhoneAuth,SenderAdmin],
})
export class AuthModule {}
