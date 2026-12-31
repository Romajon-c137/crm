import { Injectable } from '@nestjs/common'
import { parse } from 'cookie'
import jwt from 'jsonwebtoken'
import { Socket } from 'socket.io'
import envConfig from 'src/common/config'
import { loadSession, checkWorkspace } from 'src/routes/auth/workspaces'
import { AccessTokenPayload } from 'src/common/types/jwt.type'
import { PrismaService } from 'src/common/services/prisma.service'

export type WsAuthenticatedUser = Pick<AccessTokenPayload, 'userId' | 'role' | 'tenantId'> & {
  context?: string
  identityId?: string
  sid?: string
}

// Not a Nest CanActivate guard: Passport's JwtAuthGuard runs per HTTP request
// via the HTTP execution context, which Socket.io events don't have. Instead
// this is called once from ChatGateway.handleConnection — the same
// cookie/JWT the REST API trusts (see JwtStrategy), verified up front so the
// rest of the connection's lifetime can trust `client.data.user`.
@Injectable()
export class WsJwtGuard {
  constructor(private readonly prisma: PrismaService) {}

  async authenticate(client: Socket): Promise<WsAuthenticatedUser> {
    const cookieHeader = client.handshake.headers.cookie
    if (!cookieHeader) {
      throw new Error('Missing cookie header')
    }

    const { accessToken } = parse(cookieHeader)
    if (!accessToken) {
      throw new Error('Missing accessToken cookie')
    }

    const payload = jwt.verify(accessToken, envConfig.ACCESS_TOKEN_SECRET, {
      algorithms: ['HS256'],
    }) as AccessTokenPayload

    if (!payload.sid || !payload.userId) throw new Error('Session expired')
    const session = await loadSession(this.prisma, payload.sid, payload.userId)
    if (!session) throw new Error('Session expired')
    return {
      ...checkWorkspace(session, client.handshake.auth?.context),
      context: session.context,
      identityId: session.identityId,
      sid: session.id,
    }
  }
}
