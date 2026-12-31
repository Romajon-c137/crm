import { BadRequestException, Body, Controller, ForbiddenException, Get, Header, Post, UseGuards } from '@nestjs/common'
import { subject } from '@casl/ability'
import { z } from 'zod'
import { createZodDto } from 'nestjs-zod'
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard'
import { TenantStatusGuard } from 'src/common/guards/tenant-status.guard'
import { CurrentUser } from 'src/common/decorators/current-user.decorator'
import { PrismaService } from 'src/common/services/prisma.service'
import { CaslAbilityFactory } from 'src/common/casl/casl-ability.factory'
import type { AccessTokenPayload } from 'src/common/types/jwt.type'
import { checkSibling, folderCounts, folderName, lockFolders } from './folders'
const id = z.string().min(1).max(120)
const schema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('create'), name: folderName, parentId: id.nullable() }),
  z.strictObject({ action: z.literal('rename'), name: folderName, id }),
  z.strictObject({ action: z.literal('delete'), id }),
  z.strictObject({ action: z.literal('move'), ids: z.array(id).min(1).max(10000), folderId: id.nullable() }),
])
class Command extends createZodDto(z.looseObject({ action: z.string() })) {}
@Controller('contact-folders')
@UseGuards(JwtAuthGuard, TenantStatusGuard)
export class FoldersController {
  constructor(
    private db: PrismaService,
    private casl: CaslAbilityFactory,
  ) {}
  @Get()
  @Header('Cache-Control', 'no-store')
  async list(@CurrentUser() user: AccessTokenPayload) {
    const { tenantId, userId } = user
    const ability = await this.casl.createForUser(user)
    if (ability.cannot('read', 'Contact')) throw new ForbiddenException()
    const own = ability.cannot('read', subject('Contact', { ownerId: 'other' } as any))
    const [folders, groups] = await Promise.all([
      this.db.contactFolder.findMany({
        where: { tenantId },
        select: { id: true, name: true, parentId: true },
        orderBy: { name: 'asc' },
      }),
      (async () =>
        await this.db.contact.groupBy({
          by: ['folderId'],
          where: { tenantId, deletedAt: null, ...(own ? { ownerId: userId } : {}) },
          _count: true,
        }))(),
    ])
    return folderCounts(folders, groups)
  }
  @Post()
  async edit(@CurrentUser() user: AccessTokenPayload, @Body() body: Command) {
    const parsed = schema.safeParse(body)
    if (!parsed.success) throw new BadRequestException()
    const input = parsed.data
    const { tenantId } = user
    const ability = await this.casl.createForUser(user)
    if (
      ability.cannot('read', 'Contact') ||
      (input.action !== 'move' && ability.cannot('create', 'Contact') && ability.cannot('import', 'Contact'))
    )
      throw new ForbiddenException()
    return this.db.$transaction(async (tx) => {
      const folders = await lockFolders(tx, tenantId)
      const get = (id: string) => {
        const f = folders.find((x) => x.id === id)
        if (!f) throw new BadRequestException('Unknown folder')
        return f
      }
      if (input.action === 'create') {
        let parent = input.parentId
        for (let i = 1; parent; i++) {
          if (i >= 8) throw new BadRequestException('Maximum depth')
          parent = get(parent).parentId
        }
        checkSibling(folders, input.parentId, input.name)
        return tx.contactFolder.create({ data: { tenantId, name: input.name, parentId: input.parentId } })
      }
      if (input.action === 'move' || input.action === 'delete') {
        if (input.action === 'move' && input.folderId) get(input.folderId)
        const where =
          input.action === 'move'
            ? { tenantId, id: { in: input.ids }, deletedAt: null }
            : { tenantId, folderId: get(input.id).id }
        const rows = await tx.contact.findMany({ where })
        if (
          (input.action === 'move' && rows.length !== new Set(input.ids).size) ||
          rows.some(
            (c) => ability.cannot('read', subject('Contact', c)) || ability.cannot('update', subject('Contact', c)),
          )
        )
          throw new ForbiddenException()
        const ids = rows.map((c) => c.id)
        if (ids.length) {
          const changed = await tx.contact.updateMany({
            where: {
              ...where,
              id: { in: ids },
              ...(ability.cannot('update', subject('Contact', { ownerId: 'other' } as any)) ||
              ability.cannot('read', subject('Contact', { ownerId: 'other' } as any))
                ? { ownerId: user.userId }
                : {}),
            },
            data: { folderId: input.action === 'move' ? input.folderId : null },
          })
          if (changed.count !== ids.length) throw new ForbiddenException()
        }
        if (input.action === 'move') return { count: ids.length }
      }
      const folder = get(input.id)
      if (input.action === 'rename') {
        checkSibling(folders, folder.parentId, input.name, input.id)
        return tx.contactFolder.update({ where: { id: input.id, tenantId }, data: { name: input.name } })
      }
      for (const child of folders.filter((f) => f.parentId === input.id))
        checkSibling(folders, folder.parentId, child.name, input.id)
      await tx.contactFolder.deleteMany({ where: { tenantId, id: input.id } })
      await tx.contactFolder.updateMany({
        where: { tenantId, parentId: input.id },
        data: { parentId: folder.parentId },
      })
      return { ok: true }
    })
  }
}
