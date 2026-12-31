import { ExtractJwt, Strategy } from 'passport-jwt'
import { PassportStrategy } from '@nestjs/passport'
import { Injectable } from '@nestjs/common'
import envConfig from 'src/common/config'
import { PrismaService } from 'src/common/services/prisma.service'
import { loadSession } from '../workspaces'

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(private readonly prisma: PrismaService) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([(req) => req?.cookies?.['accessToken'] ?? null]),
      ignoreExpiration: false,
      secretOrKey: envConfig.ACCESS_TOKEN_SECRET,
      algorithms: ['HS256'],
    })
  }

  validate(payload: { sid?: string; userId: string }) {
    // Legacy JWTs must go through refresh and start with an empty selection.
    if (!payload.sid || !payload.userId) return null
    return loadSession(this.prisma, payload.sid, payload.userId)
  }
}
