import { builtins, creationForm, creationKeys, creationSection, creationSelection } from './creation'
import { Injectable } from '@nestjs/common'
import { extname } from 'node:path'
import { Prisma } from '../../../generated/prisma-client/client'
import { AppException, DealErrorCode } from 'src/common/errors'
import { PrismaService } from 'src/common/services/prisma.service'
import { AccessTokenPayload } from 'src/common/types/jwt.type'
import { defaultPipelineId } from 'src/common/pipeline-stages/default-pipeline-stages'
import { DealService } from '../deal/deal.service'
import { FieldInput, fieldInput, validFieldValue } from './deal-fields.model'

type DealAccessPolicy = Awaited<ReturnType<DealService['getDealAccessPolicy']>>

@Injectable()
export class DealFieldsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly deals: DealService,
  ) {}

  private async role(tx: Prisma.TransactionClient, user: AccessTokenPayload) {
    const member = await tx.user.findFirst({
      where: { id: user.userId, tenantId: user.tenantId, deletedAt: null },
      select: { role: { select: { id: true, name: true } } },
    })
    if (!member) throw AppException.forbidden(DealErrorCode.FIELD_FORBIDDEN, 'Deal field access denied')
    return member.role
  }

  private async requireAdmin(tx: Prisma.TransactionClient, user: AccessTokenPayload) {
    if ((await this.role(tx, user)).name !== 'ADMIN') {
      throw AppException.forbidden(DealErrorCode.FIELD_FORBIDDEN, 'Deal field access denied')
    }
  }

  private async lockWorkspace(tx: Prisma.TransactionClient, tenantId: string) {
    await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${tenantId} FOR NO KEY UPDATE`
  }

  private missing(): never {
    throw AppException.notFound(DealErrorCode.FIELD_NOT_FOUND, 'Deal field not found')
  }

  private invalid(): never {
    throw AppException.badRequest(DealErrorCode.FIELD_INVALID, 'Invalid deal field settings or value')
  }

  async creation(user: AccessTokenPayload, stageId?: string) {
    if (stageId) {
      const { standard, fields } = await creationForm(this.prisma, user, stageId)
      return { standard, fields: fields.map(({ roles, pipelines, ...field }) => field) }
    }
    await this.requireAdmin(this.prisma,user)
    return creationSelection(this.prisma,user.tenantId)
  }

  async saveCreation(user: AccessTokenPayload, body: unknown) {
    const parsed = creationKeys.safeParse(body)
    if (!parsed.success) this.invalid()
    const keys = parsed.data
    const tenantId = user.tenantId, section = creationSection
    return this.prisma.$transaction(async tx=>{
      await this.requireAdmin(tx,user)
      await this.lockWorkspace(tx,tenantId)
      const ids = keys.filter(key=>!builtins.includes(key))
      const fields = await tx.dealField.findMany({where:{tenantId,id:{in:ids}}})
      if (fields.length!==ids.length || fields.some(f=>fieldInput.parse(f.config).archived)) this.invalid()
      await tx.workspaceSetting.upsert({where:{tenantId_section:{tenantId,section}},
        create:{tenantId,section,value:keys},update:{value:keys,version:{increment:1}}})
      return keys
    })
  }

  async settings(user: AccessTokenPayload) {
    await this.requireAdmin(this.prisma, user)
    const rows = await this.prisma.dealField.findMany({ where: { tenantId: user.tenantId }, orderBy: { id: 'asc' } })
    return rows.map((row) => ({ id: row.id, ...fieldInput.parse(row.config) })).sort((a, b) => a.order - b.order)
  }

  async saveSettings(user: AccessTokenPayload, body: unknown, fieldId?: string) {
    return this.prisma.$transaction(async (tx) => {
      const { tenantId } = user
      await this.requireAdmin(tx, user)
      await this.lockWorkspace(tx, tenantId)
      const parsed = fieldInput.safeParse(body)
      if (!parsed.success) this.invalid()
      const config = parsed.data
      const [pipelines, roles] = await Promise.all([
        tx.pipeline.count({ where: { tenantId, id: { in: config.pipelines } } }),
        tx.role.count({ where: { tenantId, id: { in: config.roles } } }),
      ])
      if (pipelines !== config.pipelines.length || roles !== config.roles.length) this.invalid()
      if (!fieldId) {
        const row = await tx.dealField.create({ data: { tenantId, config } })
        return { id: row.id, ...config }
      }
      const where = { tenantId_id: { tenantId, id: fieldId } }
      const row = await tx.dealField.findUnique({ where })
      if (!row) this.missing()
      const old = fieldInput.parse(row.config)
      if (config.type !== old.type) this.invalid()
      if (
        config.type === 'LIST' &&
        old.type === 'LIST' &&
        (config.multiple !== old.multiple ||
          old.options.some((option) => !config.options.some((item) => item.id === option.id)))
      ) {
        this.invalid()
      }
      await tx.dealField.update({ where, data: { config } })
      return { id: fieldId, ...config }
    })
  }

  private async visibleFields(
    tx: Prisma.TransactionClient,
    user: AccessTokenPayload,
    dealId: string,
    accessFor: DealAccessPolicy,
    write = false,
  ) {
    const { tenantId } = user
    if (write) {
      await this.lockWorkspace(tx, tenantId)
      await tx.$queryRaw`SELECT id FROM "Deal" WHERE "tenantId" = ${tenantId} AND id = ${dealId} FOR NO KEY UPDATE`
    }
    const deal = await tx.deal.findFirst({
      where: { tenantId, id: dealId, deletedAt: null },
      include: { pipelineStage: { select: { pipelineId: true } } },
    })
    if (!deal) throw AppException.notFound(DealErrorCode.NOT_FOUND, 'Deal not found')
    const role = await this.role(tx, user)
    const access = accessFor(deal)
    if (role.name !== user.role || (write && !access.canEdit)) {
      throw AppException.forbidden(DealErrorCode.FIELD_FORBIDDEN, 'Deal field access denied')
    }
    const pipelineId = deal.pipelineStage?.pipelineId ?? defaultPipelineId(tenantId)
    const rows = await tx.dealField.findMany({ where: { tenantId }, orderBy: { id: 'asc' } })
    return rows
      .map((row) => ({ id: row.id, ...fieldInput.parse(row.config) }))
      .filter(
        (field) =>
          !field.archived &&
          (!field.pipelines.length || field.pipelines.includes(pipelineId)) &&
          (!field.roles.length || field.roles.includes(role.id)),
      )
      .sort((a, b) => a.order - b.order)
  }

  async list(user: AccessTokenPayload, dealId: string) {
    const accessFor = await this.deals.getDealAccessPolicy(user)
    return this.prisma.$transaction(
      async (tx) => {
        const fields = await this.visibleFields(tx, user, dealId, accessFor)
        const values = await tx.dealFieldValue.findMany({
          where: { tenantId: user.tenantId, dealId, fieldId: { in: fields.map((field) => field.id) } },
          select: { fieldId: true, value: true, fileName: true },
        })
        const byId = new Map(values.map((value) => [value.fieldId, value]))
        return fields.map((field) => ({
          ...field,
          value: byId.get(field.id)?.value ?? null,
          fileName: byId.get(field.id)?.fileName ?? null,
        }))
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    )
  }

  async saveValue(
    user: AccessTokenPayload,
    dealId: string,
    fieldId: string,
    value: unknown,
    file?: Express.Multer.File,
  ) {
    const accessFor = await this.deals.getDealAccessPolicy(user)
    return this.prisma.$transaction(async (tx) => {
      const field = (await this.visibleFields(tx, user, dealId, accessFor, true)).find((item) => item.id === fieldId)
      if (!field) this.missing()
      const key = { tenantId: user.tenantId, dealId, fieldId }
      const where = { tenantId_dealId_fieldId: key }
      if (value === null && !file) {
        await tx.dealFieldValue.deleteMany({ where: key })
        return { saved: true }
      }
      const data = file ? this.fileValue(field, file) : await this.scalarValue(tx, field, where, value)
      await tx.dealFieldValue.upsert({ where, create: { ...key, ...data }, update: data })
      return { saved: true }
    })
  }

  private fileValue(field: FieldInput, file: Express.Multer.File) {
    const fileName = Array.from(file.originalname, (char) =>
      char === '/' || char === '\\' || char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127 ? '_' : char,
    )
      .join('')
      .trim()
    const extension = extname(fileName).slice(1).toLowerCase()
    if (
      field.type !== 'FILE' ||
      !fileName ||
      fileName.length > 255 ||
      !file.size ||
      file.size > field.maxBytes ||
      (field.extensions.length && !field.extensions.includes(extension))
    ) {
      this.invalid()
    }
    return { fileName, fileData: new Uint8Array(file.buffer) }
  }

  private async scalarValue(
    tx: Prisma.TransactionClient,
    field: FieldInput,
    where: Prisma.DealFieldValueWhereUniqueInput,
    value: unknown,
  ) {
    const previous =
      field.type === 'LIST' ? await tx.dealFieldValue.findUnique({ where, select: { value: true } }) : null
    if (!validFieldValue(field, value, previous?.value)) this.invalid()
    return { value: field.type === 'DATETIME' ? new Date(value as string).toISOString() : value }
  }

  async download(user: AccessTokenPayload, dealId: string, fieldId: string) {
    const accessFor = await this.deals.getDealAccessPolicy(user)
    return this.prisma.$transaction(
      async (tx) => {
        const fields = await this.visibleFields(tx, user, dealId, accessFor)
        if (!fields.some((field) => field.id === fieldId && field.type === 'FILE')) this.missing()
        const file = await tx.dealFieldValue.findUnique({
          where: { tenantId_dealId_fieldId: { tenantId: user.tenantId, dealId, fieldId } },
          select: { fileName: true, fileData: true },
        })
        if (!file?.fileName || !file.fileData) this.missing()
        return { name: file.fileName, data: file.fileData }
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    )
  }
}
