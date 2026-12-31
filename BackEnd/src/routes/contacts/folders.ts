import { BadRequestException, ConflictException } from '@nestjs/common'
import type { Prisma } from '../../../generated/prisma-client/client'
import { z } from 'zod'
type Tx = Prisma.TransactionClient
type Folder = { id: string; parentId: string | null; name: string }
export const folderName = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[^/\x00-\x1f]+$/)
export const category = z
  .string()
  .trim()
  .max(800)
  .refine((v) => !v || (v.split('/').length <= 8 && v.split('/').every((part) => folderName.safeParse(part).success)))
export function branch(folders: Folder[], roots: string[]) {
  const ids = new Set(roots)
  if (roots.some((id) => !folders.some((f) => f.id === id))) throw new BadRequestException('Unknown folder')
  let n
  do {
    n = ids.size
    for (const f of folders) if (f.parentId && ids.has(f.parentId)) ids.add(f.id)
  } while (n !== ids.size)
  return [...ids]
}
export function folderCounts(folders: Folder[], groups: { folderId: string | null; _count: number }[]) {
  const counts = new Map(groups.map((g) => [g.folderId, g._count]))
  const byId = new Map(folders.map((f) => [f.id, f]))
  for (const g of groups) {
    let parent = g.folderId && byId.get(g.folderId)?.parentId
    const seen = new Set<string>()
    while (parent && !seen.has(parent)) {
      seen.add(parent)
      counts.set(parent, (counts.get(parent) ?? 0) + g._count)
      parent = byId.get(parent)?.parentId
    }
  }
  return {
    folders: folders.map((f) => ({ ...f, count: counts.get(f.id) ?? 0 })),
    total: groups.reduce((s, g) => s + g._count, 0),
    unfiled: counts.get(null) ?? 0,
  }
}
export async function lockFolders(tx: Tx, tenantId: string) {
  await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id=${tenantId} FOR UPDATE`
  return tx.contactFolder.findMany({ where: { tenantId }, select: { id: true, name: true, parentId: true } })
}
export async function importFolders(tx: Tx, tenantId: string, paths: string[]) {
  const folders = await lockFolders(tx, tenantId)
  const result = new Map<string, string>()
  for (const path of new Set(paths)) {
    let parentId: string | null = null
    for (const part of path.split('/')) {
      const name = folderName.parse(part)
      let found: Folder | undefined = folders.find(
        (f) => f.parentId === parentId && f.name.toLowerCase() === name.toLowerCase(),
      )
      if (!found) {
        found = await tx.contactFolder.create({ data: { tenantId, parentId, name } })
        folders.push(found)
      }
      parentId = found.id
    }
    if (parentId) result.set(path, parentId)
  }
  return result
}
export function checkSibling(folders: Folder[], parentId: string | null, name: string, id?: string) {
  if (folders.some((f) => f.id !== id && f.parentId === parentId && f.name.toLowerCase() === name.toLowerCase()))
    throw new ConflictException('Duplicate folder')
}
