import { z } from 'zod'
import { AppException, AuthErrorCode } from 'src/common/errors'
import type { PrismaService } from 'src/common/services/prisma.service'

export const workspaceInput = z.object({ name: z.string().trim().min(1).max(100), requestId: z.uuid() }).strict()
export const selectInput = z.object({ tenantId: z.string().min(1).max(128) }).strict()
export const multiEnabled = () => process.env.WORKSPACE_MULTI_ENABLED === 'true'
export const conflict = () => AppException.conflict(AuthErrorCode.WORKSPACE_CONTEXT, 'Choose an available workspace')
export type AccountSession = { sid: string; identityId: string; context: string }

export function loadSession(prisma: PrismaService, sid: string, identityId: string) {
  return prisma.workspaceSession.findUnique({
    where: { id: sid, identityId, expiresAt: { gt: new Date() }, identity: { disabledAt: null } },
    select: {
      id: true,
      identityId: true,
      context: true,
      member: {
        select: {
          id: true,
          identityId: true,
          tenantId: true,
          deletedAt: true,
          tenant: { select: { status: true } },
          role: { select: { name: true, tenantId: true } },
        },
      },
    },
  })
}
export type Session = NonNullable<Awaited<ReturnType<typeof loadSession>>>

export function checkWorkspace(
  session: {
    context: string
    identityId: string
    member: null | {
      id: string
      identityId: string
      deletedAt: Date | null
      tenantId: string
      tenant: { status: string }
      role: { name: string; tenantId: string }
    }
  },
  context: unknown,
) {
  const m = session.member
  if (
    !context ||
    session.context !== context ||
    !m ||
    m.deletedAt ||
    m.identityId !== session.identityId ||
    m.tenant.status !== 'ACTIVE' ||
    m.role.tenantId !== m.tenantId
  )
    throw conflict()
  return { userId: m.id, tenantId: m.tenantId, role: m.role.name }
}
