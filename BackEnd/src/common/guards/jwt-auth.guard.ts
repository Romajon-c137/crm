import { ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common'
import { AuthGuard } from '@nestjs/passport'
import { checkWorkspace, Session } from 'src/routes/auth/workspaces'

// Both guards authenticate the same cookie. Account-only routes never set a tenant in CLS.
@Injectable()
export class AccountGuard extends AuthGuard('jwt') {
  handleRequest<T>(err: unknown, session: Session | null): T {
    if (err || !session) throw err || new UnauthorizedException()
    return { sid: session.id, identityId: session.identityId, context: session.context } as T
  }
}

@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  handleRequest<T>(err: unknown, session: Session | null, _info: unknown, ctx: ExecutionContext): T {
    if (err || !session) throw err || new UnauthorizedException()
    const req = ctx.switchToHttp().getRequest<import('express').Request>()
    const resource =
      req.method === 'GET' &&
      /\/(users\/[^/]+\/avatar|deals\/[^/]+\/ai-stream|(?:wazzup|inbox)\/attachments\/[^/]+)$/.test(req.path)
    const context = req.headers['x-workspace-context'] ?? (resource ? req.query.workspaceContext : undefined)
    return {
      ...checkWorkspace(session, context),
      sid: session.id,
      identityId: session.identityId,
      context: session.context,
    } as T
  }
}
