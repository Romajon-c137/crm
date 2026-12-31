import { BadRequestException } from '@nestjs/common'
import { z } from 'zod'
import { createZodDto } from 'nestjs-zod'
import type { Prisma } from '../../../generated/prisma-client/client'
import { branch } from '../contacts/folders'
import { phoneSchema, type ExtraRecipient } from './rules'
const ids = z.array(z.string().min(1).max(120)).max(10000)
export class FolderSelection extends createZodDto(
  z.strictObject({ all: z.boolean(), folderIds: ids, excludeFolderIds: ids }),
) {}
export async function contactSelection(db: Prisma.TransactionClient, tenantId: string, input: FolderSelection) {
  const folders = await db.contactFolder.findMany({ where: { tenantId } })
  const expand = (keys: string[]) =>
    new Set([
      ...branch(
        folders,
        keys.filter((id) => id !== 'none'),
      ),
      ...(keys.includes('none') ? ['none'] : []),
    ])
  const included = expand(input.folderIds),
    excluded = expand(input.excludeFolderIds)
  const union = new Set([...included, ...excluded])
  const extra = new Map<string, ExtraRecipient>(),
    blocked = new Set<string>()
  let after: string | undefined,
    invalid = 0
  for (;;) {
    const rows = await db.contact.findMany({
      where: {
        tenantId,
        deletedAt: null,
        ...(after ? { id: { gt: after } } : {}),
        ...(!input.all
          ? { OR: [{ folderId: { in: [...union] } }, ...(union.has('none') ? [{ folderId: null }] : [])] }
          : {}),
      },
      select: { id: true, name: true, phone: true, folderId: true },
      orderBy: { id: 'asc' },
      take: 1000,
    })
    for (const c of rows) {
      const phone = c.phone?.trim().replace(/[+\s().-]/g, '') ?? ''
      if (!phoneSchema.safeParse(phone).success) {
        invalid++
        continue
      }
      if (excluded.has(c.folderId ?? 'none')) {
        blocked.add(phone)
        extra.delete(phone)
      } else if (!blocked.has(phone) && !extra.has(phone))
        extra.set(phone, { id: c.id, name: c.name.trim().slice(0, 160) || phone, phone })
      if (extra.size > 10000 || blocked.size > 10000) throw new BadRequestException('Maximum 10000 contacts')
    }
    if (rows.length < 1000) break
    after = rows[rows.length - 1].id
  }
  return { extra: [...extra.values()], excludedPhones: [...blocked], invalid }
}
