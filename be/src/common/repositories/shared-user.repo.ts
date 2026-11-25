import { Injectable } from '@nestjs/common'
import { PrismaService } from 'src/common/services/prisma.service'
import { UserType } from 'src/routes/auth/auth.model'
import { RoleType } from '../constants/role.constanst'
import { rootLogger } from 'src/common/logger/root-logger'
import { EXPECTED_DOMAIN_PERMISSION_COUNT, PERMISSION_CATALOG_NOT_SEEDED } from '../casl/permission-catalog'
import { createDefaultStages } from '../pipeline-stages/default-pipeline-stages'

const log = rootLogger.child({ context: 'SharedUserRepository' })

@Injectable()
export class SharedUserRepository {
  constructor(private readonly prismaService: PrismaService) {}

  async findUniqueEmail(email: string) {
    return this.prismaService.user.findUnique({
      where: { email },
      include: { role: true },
    })
  }

  async findTenantUnique(tenantId: string) {
    return this.prismaService.tenant.findUnique({
      where: { id: tenantId },
      select: { name: true, defaultLocale: true },
    })
  }

  async findSlug(slug: string) {
    return this.prismaService.tenant.findUnique({
      where: { slug },
    })
  }

  // Automatically create Tenant with 3 default Roles + Permissions
  async createTenantIncludeUser(payload: {
    companyName: string
    slug: string
    email: string
    name: string
    hashedPassword: string
    role: RoleType
  }): Promise<UserType> {
    return this.prismaService.$transaction(async (tx) => {
      // 1. Create new Tenant
      const tenant = await tx.tenant.create({
        data: {
          name: payload.companyName,
          slug: payload.slug,
          // Explicit for clarity even though PENDING is the schema default:
          // a fresh self-service workspace stays gated until an operator
          // approves it via PATCH /internal/tenants/:id/status.
          status: 'PENDING',
        },
      })

      // 2. Create 3 default Roles.
      // No `description`: for these built-in roles it is non-editable and the
      // UI renders a localized label from `common.systemRoleDescription.<name>`
      // (see fe `lib/roles.ts`). Storing prose here would only ever be one
      // language and would shadow that translation.
      const adminRole = await tx.role.create({
        data: { tenantId: tenant.id, name: 'ADMIN' },
      })
      const managerRole = await tx.role.create({
        data: { tenantId: tenant.id, name: 'MANAGER' },
      })
      const salesRepRole = await tx.role.create({
        data: { tenantId: tenant.id, name: 'SALES_REP' },
      })

      // 3. Load the seeded permission catalog — fail loudly if it is absent.
      // A tenant whose ADMIN role has zero permissions is unusable and the
      // failure only surfaces later as a 403 for the end user, so never let
      // provisioning proceed silently past an empty catalog.
      const systemManageAll = await tx.permission.findFirst({
        where: { action: 'manage', subject: 'all' },
      })
      const allDomainPerms = await tx.permission.findMany({
        where: { subject: { in: ['Contact', 'Deal', 'Task', 'Activity'] } },
      })

      if (!systemManageAll || allDomainPerms.length < EXPECTED_DOMAIN_PERMISSION_COUNT) {
        log.error({
          event: 'register.permission_catalog_not_seeded',
          slug: payload.slug,
          hasManageAll: Boolean(systemManageAll),
          domainPermCount: allDomainPerms.length,
        })
        throw new Error(PERMISSION_CATALOG_NOT_SEEDED)
      }

      // 3a. Assign manage:all permission to ADMIN
      await tx.rolePermission.create({
        data: { roleId: adminRole.id, permissionId: systemManageAll.id },
      })

      // 4. Assign permissions for MANAGER & SALES_REP
      for (const perm of allDomainPerms) {
        // MANAGER
        await tx.rolePermission.create({
          data: { roleId: managerRole.id, permissionId: perm.id },
        })
        // SALES_REP (ABAC)
        const isSubjectRestricted = ['Contact', 'Deal', 'Activity'].includes(perm.subject)
        await tx.rolePermission.create({
          data: {
            roleId: salesRepRole.id,
            permissionId: perm.id,
            conditions: isSubjectRestricted
              ? perm.subject === 'Activity'
                ? { userId: '${user.id}' }
                : { ownerId: '${user.id}' }
              : undefined,
          },
        })
      }

      // 5. Default pipeline stages (tenantId explicit: no tenant in CLS at sign-up)
      await createDefaultStages(tx, tenant.id)

      // 6. Create first ADMIN user
      const user = await tx.user.create({
        data: {
          email: payload.email,
          name: payload.name,
          password: payload.hashedPassword,
          roleId: adminRole.id,
          tenantId: tenant.id,
        },
        include: { role: true },
      })

      return {
        ...user,
        role: user.role.name as RoleType, // Return as backward-compatible string type
      }
    })
  }

  async createUserAndAcceptInvitation(payload: { token: string; name: string; hashedPassword: string }) {
    return this.prismaService.$transaction(async (tx) => {
      const invitations = await tx.$queryRaw<
        Array<{ id: string; email: string; roleId: string; tenantId: string; roleName: string }>
      >`
        SELECT i.id, i.email, i."roleId", i."tenantId", r.name AS "roleName"
        FROM "Invitation" AS i
        JOIN "Role" AS r ON r.id = i."roleId" AND r."tenantId" = i."tenantId"
        WHERE i.token = ${payload.token}
          AND i.status = 'PENDING'::"InvitationStatus"
          AND i."expiresAt" > CURRENT_TIMESTAMP
        FOR UPDATE OF i
      `
      const invitation = invitations[0]
      if (!invitation) return null

      const user = await tx.user.create({
        data: {
          email: invitation.email,
          name: payload.name,
          password: payload.hashedPassword,
          roleId: invitation.roleId,
          tenantId: invitation.tenantId,
        },
      })

      await tx.invitation.update({
        where: { id: invitation.id },
        data: { status: 'ACCEPTED' },
      })

      return {
        ...user,
        role: invitation.roleName,
        invitationId: invitation.id,
      }
    })
  }
}
