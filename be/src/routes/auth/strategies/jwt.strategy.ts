import { ExtractJwt, Strategy } from 'passport-jwt'
import { PassportStrategy } from '@nestjs/passport'
import { Injectable } from '@nestjs/common'
import envConfig from 'src/common/config'
import { AccessTokenPayloadCreate } from 'src/common/types/jwt.type'
import { PrismaService } from 'src/common/services/prisma.service'
import { SessionRevocationService } from 'src/common/services/session-revocation.service'

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly sessionRevocation: SessionRevocationService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromExtractors([(req) => req?.cookies?.['accessToken'] ?? null]),
      ignoreExpiration: false,
      secretOrKey: envConfig.ACCESS_TOKEN_SECRET,
      algorithms: ['HS256'],
    })
  }

  async validate(payload: AccessTokenPayloadCreate) {
    // A deactivated member's still-unexpired token is rejected like an expired
    // one (JwtAuthGuard turns a falsy user into a plain 401).
    if (await this.sessionRevocation.isUserRevoked(payload.userId)) {
      return null
    }
    const user = await this.prisma.user.findUnique({
      where: { id: payload.userId, tenantId: payload.tenantId, deletedAt: null },
      select: { role: { select: { name: true } } },
    })
    if (!user) return null

    return { userId: payload.userId, role: user.role.name, tenantId: payload.tenantId }
  }
}
