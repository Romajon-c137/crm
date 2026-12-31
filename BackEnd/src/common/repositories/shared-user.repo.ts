import { Injectable } from '@nestjs/common'
import { PrismaService } from 'src/common/services/prisma.service'
import {conflict,multiEnabled} from 'src/routes/auth/workspaces'
import { rootLogger } from 'src/common/logger/root-logger'
import { EXPECTED_DOMAIN_PERMISSION_COUNT, PERMISSION_CATALOG_NOT_SEEDED } from '../casl/permission-catalog'
import { createDefaultStages } from '../pipeline-stages/default-pipeline-stages'

const log = rootLogger.child({ context: 'SharedUserRepository' })

@Injectable()
export class SharedUserRepository {
  constructor(private readonly prismaService: PrismaService) {}

  async findUniqueEmail(email:string,tenantId:string) {
    return this.prismaService.user.findFirst({where:{email,tenantId,deletedAt:null}})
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

  async createTenantIncludeUser(payload:{identityId:string;name:string;creationKey:string;slug:string;allowAdditional:boolean}) {
    return this.prismaService.$transaction(async tx=>{
      const [identity]=await tx.$queryRaw<{email:string;name:string}[]>`
        SELECT email,name FROM "Identity" WHERE id=${payload.identityId} AND "disabledAt" IS NULL FOR UPDATE`
      if(!identity) throw conflict()
      if(await tx.tenant.findUnique({where:{creationKey:payload.creationKey}})) return
      if(!payload.allowAdditional && await tx.user.count({where:{identityId:payload.identityId,deletedAt:null}})) throw conflict()
      // 1. Create new Tenant
      const tenant = await tx.tenant.create({
        data: {
          name: payload.name,creationKey:payload.creationKey,
          slug: payload.slug,
          // Explicit for clarity even though PENDING is the schema default:
          // a fresh self-service workspace stays gated until an operator
          // approves it via PATCH /internal/tenants/:id/status.
          status: 'PENDING',
        },
      })

      // Provision only ADMIN. Other roles are created explicitly by the workspace.
      const adminRole = await tx.role.create({
        data: { tenantId: tenant.id, name: 'ADMIN' },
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

      // 4. Default pipeline stages (tenantId explicit: no tenant in CLS at sign-up)
      await createDefaultStages(tx, tenant.id)

      // 5. Create first ADMIN user
      await tx.user.create({
        data:{email:identity.email,name:identity.name,identityId:payload.identityId,roleId:adminRole.id,tenantId:tenant.id}
      })
    })
  }

  async createUserAndAcceptInvitation(payload: {token:string;name:string;hashedPassword:string} | {token:string;identityId:string}) {
    return this.prismaService.$transaction(async tx=>{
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

      let identity:{id:string;name:string}
      if ('identityId' in payload) {
        const [found]=await tx.$queryRaw<{id:string;name:string}[]>`
          SELECT id,name FROM "Identity" WHERE id=${payload.identityId} AND email=${invitation.email} AND "disabledAt" IS NULL FOR UPDATE`
        if(!found || (!multiEnabled() && await tx.user.count({where:{identityId:found.id,deletedAt:null}}))) return null
        identity=found
      } else {
        identity=await tx.identity.create({data:{name:payload.name,email:invitation.email,password:payload.hashedPassword}})
      }
      const prior=await tx.user.findUnique({where:{tenantId_identityId:{tenantId:invitation.tenantId,identityId:identity.id}}})
      if(prior && !prior.deletedAt) return null
      const data={email:invitation.email,name:identity.name,roleId:invitation.roleId,deletedAt:null}
      const user=prior ? await tx.user.update({where:{id:prior.id},data}) :
        await tx.user.create({data:{...data,tenantId:invitation.tenantId,identityId:identity.id}})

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
