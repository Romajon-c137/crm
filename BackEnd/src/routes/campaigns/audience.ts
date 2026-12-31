import {current} from '../inbox/channel'
import { BadRequestException, ForbiddenException } from '@nestjs/common'
import type { Prisma } from '../../../generated/prisma-client/client'
import { fieldInput } from '../deal-fields/deal-fields.model'
import { type ExtraRecipient, eligibility, day, phoneSchema, render, optOut } from './rules'
type Db = Prisma.TransactionClient
const catalog = {
  contact: {
    name: 'Имя',
    phone: 'Телефон',
    email: 'Email',
    company: 'Компания',
    position: 'Должность',
    city: 'Город',
    address: 'Адрес',
    owner: 'Ответственный',
    createdAt: 'Дата создания контакта',
  },
  deal: {
    title: 'Название сделки',
    number: 'Номер сделки',
    value: 'Сумма сделки',
    stage: 'Стадия',
    pipeline: 'Воронка',
    owner: 'Менеджер',
    deadline: 'Срок',
    createdAt: 'Дата создания сделки',
    closeDate: 'Дата закрытия',
  },
}
const date = (d: Date | null) => d?.toLocaleDateString('ru-RU', { timeZone: 'Asia/Bishkek' }) ?? ''
export async function metadata(db: Db, tenantId: string, userId: string) {
  const member = await db.user.findFirst({
    where: { tenantId, id: userId, deletedAt: null, role: { tenantId, name: 'ADMIN' }, tenant: { status: 'ACTIVE' } },
    select: { roleId: true },
  })
  if (!member) throw new ForbiddenException()
  const fields = Object.entries(catalog).flatMap(([group, items]) =>
    Object.entries(items).map(([k, label]) => ({ group, key: group + '.' + k, label })),
  )
  const custom = (await db.dealField.findMany({ where: { tenantId } })).flatMap((row) => {
    const c = fieldInput.safeParse(row.config).data
    if (!c || c.archived || c.type === 'FILE' || (c.roles.length && !c.roles.includes(member.roleId))) return []
    const key = 'deal.custom.' + row.id
    fields.push({ group: 'deal', key, label: c.name })
    return [{ id: row.id, key, c }]
  })
  return { fields, custom }
}
export async function audience(
  db: Db,
  tenantId: string,
  userId: string,
  stageIds: string[],
  text: string,
  dealId?: string | string[],
  extra: ExtraRecipient[] = [],
) {
  const { custom } = await metadata(db, tenantId, userId)
  const deals = await db.deal.findMany({
    where: {
      tenantId,
      id: Array.isArray(dealId) ? { in: dealId } : dealId,
      deletedAt: null,
      archivedAt: null,
      stageId: { in: stageIds },
      pipelineStage: { tenantId },
      contact: { tenantId, deletedAt: null, phone: { not: null } },
    },
    orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
    take: 10001,
    include: {
      contact: { include: { owner: { select: { name: true, tenantId: true } } } },
      pipelineStage: { include: { pipeline: true } },
      owner: { select: { name: true, tenantId: true } },
      fieldValues: {
        where: { tenantId, fieldId: { in: custom.map((f) => f.id) } },
        select: { fieldId: true, value: true },
      },
    },
  })
  if (deals.length > 10000) throw new BadRequestException('Выберите меньше стадий (до 10 000 сделок)')
  const seen = new Set<string>()
  const rows = deals.flatMap((d) => {
    const c = d.contact,
      s = d.pipelineStage
    const phone = c.phone?.trim().replace(/[+\s().-]/g, '')
    if (!phoneSchema.safeParse(phone).success || seen.has(phone)) return []
    seen.add(phone)
    const values: Record<string, string> = {
      'contact.name': c.name,
      'contact.phone': phone,
      'contact.email': c.email ?? '',
      'contact.company': c.company ?? '',
      'contact.position': c.position ?? '',
      'contact.city': c.city ?? '',
      'contact.address': c.address ?? '',
      'contact.owner': c.owner.tenantId === tenantId ? c.owner.name : '',
      'contact.createdAt': date(c.createdAt),
      'deal.title': d.title,
      'deal.number': String(d.number),
      'deal.value': String(d.value),
      'deal.stage': s.name,
      'deal.pipeline': s.pipeline.name,
      'deal.owner': d.owner.tenantId === tenantId ? d.owner.name : '',
      'deal.deadline': date(d.deadline),
      'deal.createdAt': date(d.createdAt),
      'deal.closeDate': date(d.closeDate),
    }
    for (const { id, key, c: config } of custom) {
      if (config.pipelines.length && !config.pipelines.includes(s.pipelineId)) continue
      const v = d.fieldValues.find((x) => x.fieldId === id)?.value
      if (v == null) continue
      values[key] =
        config.type === 'LIST'
          ? (Array.isArray(v) ? v : [v])
              .map((x) => config.options.find((o) => o.id === x)?.label)
              .filter(Boolean)
              .join(', ')
          : typeof v === 'boolean'
            ? v
              ? 'Да'
              : 'Нет'
            : typeof v === 'number' || typeof v === 'string'
              ? String(v)
              : ''
    }
    return [
      {
        phone,
        name: c.name,
        dealId: d.id,
        contactId: c.id,
        deal: d.title,
        stage: s.name,
        values,
      },
    ]
  })
  // Prefer a matching deal so its variables remain available in a mixed audience.
  const ids = extra.flatMap((r) => (r.id ? [r.id] : []))
  const contacts = ids.length
    ? await db.contact.findMany({
        where: { tenantId, id: { in: ids }, deletedAt: null },
        select: {
          id: true,
          name: true,
          phone: true,
          email: true,
          company: true,
          position: true,
          city: true,
          address: true,
          createdAt: true,
          owner: { select: { name: true, tenantId: true } },
        },
      })
    : []
  const byId = new Map(contacts.map((c) => [c.id, c]))
  for (const entry of extra) {
    const c = entry.id ? byId.get(entry.id) : undefined
    const phone = entry.phone
    if (entry.id && (!c || c.phone?.trim().replace(/[+\s().-]/g, '') !== phone)) {
      if (dealId === undefined) throw new BadRequestException('Контакт изменён или недоступен. Выберите его заново.')
      continue
    }
    if (seen.has(phone)) continue
    seen.add(phone)
    const name = c?.name ?? entry.name
    const values: Record<string, string> = { 'contact.name': name, 'contact.phone': phone }
    if (c)
      Object.assign(values, {
        'contact.email': c.email ?? '',
        'contact.company': c.company ?? '',
        'contact.position': c.position ?? '',
        'contact.city': c.city ?? '',
        'contact.address': c.address ?? '',
        'contact.owner': c.owner.tenantId === tenantId ? c.owner.name : '',
        'contact.createdAt': date(c.createdAt),
      })
    rows.push({
      name,
      phone,
      dealId: '',
      contactId: c?.id ?? '',
      deal: c ? 'Из контактов' : 'Добавлен вручную',
      stage: '',
      values,
    })
  }
  if (rows.length > 10000) throw new BadRequestException('Максимум 10 000 получателей')
  if (!rows.length) return []
  const phones = [...seen],
    now = Date.now()
  const channel = await current(db,tenantId)
  const excluded = new Set(
    (await db.campaignExclusion.findMany({ where: { tenantId, phone: { in: phones } } })).map((r) => r.phone),
  )
  const history = await db.campaignRecipient.findMany({
    where: { tenantId, status: { not: 'error' }, phone: { in: phones }, attemptedAt: { gte: new Date(now - 7 * day) } },
    select: { phone: true, attemptedAt: true },
  })
  const attempts = new Map<string, Date[]>()
  for (const h of history) attempts.set(h.phone, [...(attempts.get(h.phone) ?? []), h.attemptedAt])
  const inbound = channel
    ? await db.wazzupMessage.findMany({
        where: {
          tenantId,
          channelId: channel.channelId,
          phone: { in: phones },
          direction: 'inbound',
          deleted: false,
          sentAt: { gt: new Date(now - day), lte: new Date(now) },
        },
        select: { phone: true, text: true, receivedAt: true },
      })
    : []
  const recent=new Set(inbound.filter(m=>m.receivedAt.getTime()>0).map(m=>m.phone))
  for (const r of inbound) if (optOut(r.text ?? '')) excluded.add(r.phone)
  return rows.map((r) => {
    const reason = !recent.has(r.phone) ? "Нет входящих за 24 часа" : eligibility(excluded.has(r.phone), attempts.get(r.phone) ?? [], !!render(text, r.values))
    return { ...r, status: reason ? 'skipped' : 'queued', reason }
  })
}
