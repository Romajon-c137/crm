import {importFolders} from './folders'
import { Injectable } from '@nestjs/common'
import { AppException, ContactErrorCode } from 'src/common/errors'
import { ContactsRepository } from './contacts.repo'
import {
  CreateContactBodyType,
  ContactTagType,
  ContactChannelConst,
  ContactChannelType,
  GetContactsQueryType,
  UpdateContactBodyType,
} from './contacts.model'
import { RedisService } from 'src/common/services/redis.service'
import { AuditLogsService } from '../audit-logs/audit-logs.service'
import { AuditLogChanges } from '../audit-logs/audit-logs.model'
import { getChangesDiff } from '../deal/deal.service'
import { CaslAbilityFactory } from 'src/common/casl/casl-ability.factory'
import { subject } from '@casl/ability'
import { DealRepository } from '../deal/deal.repo'
import { AiService } from '../ai/ai.service'
import { DealStageType } from '../deal/deal.model'
import { BulkImportContactsBodyDto } from './contacts.dto'
import { PipelineStagesRepository } from '../pipeline-stages/pipeline-stages.repo'
import { legacyDealStageFor } from 'src/common/pipeline-stages/default-pipeline-stages'
import { createHash } from 'node:crypto'
import { Prisma } from '../../../generated/prisma-client/client'

type ImportStage = { id: string; name: string; kind: string; legacyKey: string | null }

// Old English import words, kept so earlier client files still land in the same
// stages.
function legacyStageFromImportWords(rawStage: string): DealStageType | null {
  if (rawStage.includes('prospect')) return 'PROSPECT'
  if (rawStage.includes('qualified')) return 'QUALIFIED'
  if (rawStage.includes('proposal')) return 'PROPOSAL'
  if (rawStage.includes('won')) return 'CLOSED_WON'
  if (rawStage.includes('lost')) return 'CLOSED_LOST'
  return null
}

// Deal stage text from an import row -> one of the tenant's stages (ordered as
// in the pipeline): stage name, then legacyKey (both ignoring case), then the
// old words, otherwise the first open stage.
function matchImportStage(raw: string | null | undefined, stages: ImportStage[]): ImportStage {
  const text = (raw || '').trim().toLowerCase()
  const byName = text && stages.find((s) => s.name.trim().toLowerCase() === text)
  if (byName) return byName
  const byLegacyKey = text && stages.find((s) => s.legacyKey?.toLowerCase() === text)
  if (byLegacyKey) return byLegacyKey
  const legacyKey = legacyStageFromImportWords(text)
  const byOldWords = legacyKey && stages.find((s) => s.legacyKey === legacyKey)
  if (byOldWords) return byOldWords
  const firstOpen = stages.find((s) => s.kind === 'OPEN')
  if (!firstOpen) throw new Error('No open PipelineStage found for the import')
  return firstOpen
}

function normalizeChannel(raw: string | null | undefined): ContactChannelType | null {
  if (!raw) return null
  const validValues = Object.values(ContactChannelConst) as string[]
  const trimmed = raw.trim()
  const normalized = trimmed.toUpperCase()
  if (normalized === 'A' || normalized === 'А' || normalized === 'CATEGORY_A' || normalized === 'КАТЕГОРИЯ А')
    return ContactChannelConst.CategoryA
  if (normalized === 'B' || normalized === 'Б' || normalized === 'CATEGORY_B' || normalized === 'КАТЕГОРИЯ Б')
    return ContactChannelConst.CategoryB
  if (
    normalized === 'C' ||
    normalized === 'С' ||
    normalized === 'CATEGORY_C' ||
    normalized === 'КАТЕГОРИЯ С' ||
    normalized === 'КАТЕГОРИЯ C'
  )
    return ContactChannelConst.CategoryC
  if (validValues.includes(normalized)) return normalized as ContactChannelType
  return null
}

type ContactActor = { userId: string; role: string; tenantId: string }

@Injectable()
export class ContactsService {
  constructor(
    private readonly contactRepository: ContactsRepository,
    private readonly redisService: RedisService,
    private readonly auditLogsService: AuditLogsService,
    private readonly caslAbilityFactory: CaslAbilityFactory,
    private readonly dealRepository: DealRepository, // Inject DealRepository
    private readonly aiService: AiService,
    private readonly pipelineStagesRepo: PipelineStagesRepository,
  ) {}

  async contactReadScope(user: ContactActor) {
    const ability = await this.caslAbilityFactory.createForUser(user)

    if (ability.cannot('read', 'Contact')) {
      throw AppException.forbidden(
        ContactErrorCode.FORBIDDEN_LIST,
        'You do not have permission to view the contacts list',
      )
    }

    const filters: { ownerId?: string } = {}
    if (ability.cannot('read', subject('Contact', { ownerId: 'other' } as any))) {
      filters.ownerId = user.userId
    }

    return { ability, filters }
  }

  async getAllContacts(
    tenantId: string,
    query: GetContactsQueryType,
    user: { userId: string; role: string; tenantId: string },
  ) {
    const { limit } = query
    const { ability, filters } = await this.contactReadScope(user)
    const contacts = await this.contactRepository.findAll(query, filters,tenantId)

    const policy = await this.caslAbilityFactory.getPipelineVisibility(user, ability)
    const hasNextPage = contacts.length > limit
    const page = hasNextPage ? contacts.slice(0, -1) : contacts
    const avatars = await this.contactRepository.chatAvatars(tenantId, page.map(({ id }) => id))
    const data = page.map((contact) => ({
      avatarUrl: avatars.get(contact.id) ?? null,
      ...contact,
      deals: contact.deals.filter((deal) =>
        policy ? policy.canRead(deal) : !ability.cannot('read', subject('Deal', deal)),
      ),
      activities: contact.activities.filter((activity) => !ability.cannot('read', subject('Activity', activity))),
    }))
    const nextCursor = hasNextPage ? data[data.length - 1].id : null

    const pagination = { nextCursor, hasNextPage }
    return { data, pagination }
  }

  async getContactById(contactId: string, tenantId: string, user: { userId: string; role: string; tenantId: string }) {
    const contact = await this.contactRepository.findOne(contactId)
    if (!contact || contact.tenantId !== tenantId) {
      throw AppException.notFound(ContactErrorCode.NOT_FOUND, 'Contact not found')
    }

    const ability = await this.caslAbilityFactory.createForUser(user)
    // Use subject() helper to map database model type
    if (ability.cannot('read', subject('Contact', contact))) {
      throw AppException.notFound(ContactErrorCode.NOT_FOUND, 'Contact not found') // Return 404 to prevent ID scanning
    }

    const policy = await this.caslAbilityFactory.getPipelineVisibility(user, ability)
    const avatars = await this.contactRepository.chatAvatars(tenantId, [contact.id])
    return {
      ...contact,
      avatarUrl: avatars.get(contact.id) ?? null,
      canEdit: ability.can('update', subject('Contact', contact)),
      canDelete: ability.can('delete', subject('Contact', contact)),
      deals: contact.deals.filter((deal) =>
        policy ? policy.canRead(deal) : !ability.cannot('read', subject('Deal', deal)),
      ),
      activities: contact.activities.filter((activity) => !ability.cannot('read', subject('Activity', activity))),
    }
  }

  async getHistory(contactId: string, tenantId: string, user: ContactActor, cursor?: string) {
    await this.getContactById(contactId, tenantId, user)
    return this.auditLogsService.getTargetHistory(tenantId, 'CONTACT', contactId, cursor)
  }

  async createContact(tenantId: string, user: ContactActor, body: CreateContactBodyType,
    beforeCreate?: (tx: Prisma.TransactionClient) => Promise<void>) {
    const ownerId = user.userId
    const ability = await this.caslAbilityFactory.createForUser(user)
    if (ability.cannot('create', subject('Contact', { ownerId }))) {
      throw AppException.forbidden(ContactErrorCode.FORBIDDEN_WRITE, 'You cannot create contacts')
    }
    const result = beforeCreate
      ? await this.contactRepository.runTransaction(async tx => {
          await beforeCreate(tx)
          return this.contactRepository.create(ownerId, body, tx, tenantId)
        })
      : await this.contactRepository.create(ownerId, body)
    await this.redisService.invalidateTenantCache(tenantId)

    const changes: AuditLogChanges = {}
    for (const [key, val] of Object.entries(result)) {
      if (['createdAt', 'updatedAt', 'deletedAt', 'id', 'tenantId'].includes(key)) continue
      changes[key] = { old: null, new: val }
    }
    await this.auditLogsService.logAction({
      tenantId,
      userId: ownerId,
      action: 'CREATE',
      targetType: 'CONTACT',
      targetId: result.id,
      targetName: result.name,
      changes,
    })

    return result
  }

  async update(
    contactId: string,
    tenantId: string,
    body: UpdateContactBodyType,
    user: { userId: string; role: string; tenantId: string },
  ) {
    const oldContact = await this.contactRepository.findOne(contactId)
    if (!oldContact) {
      throw AppException.notFound(ContactErrorCode.NOT_FOUND, 'Contact not found')
    }

    const ability = await this.caslAbilityFactory.createForUser(user)
    if (ability.cannot('update', subject('Contact', oldContact))) {
      throw AppException.notFound(ContactErrorCode.NOT_FOUND, 'Contact not found') // Security 404
    }

    if (
      body.ownerId &&
      (ability.cannot('update', subject('Contact', { ...oldContact, ownerId: body.ownerId })) ||
        !(await this.contactRepository.isWorkspaceMember(tenantId, body.ownerId)))
    ) {
      throw AppException.forbidden(ContactErrorCode.FORBIDDEN_WRITE, 'You cannot transfer this contact')
    }
    const result = await this.contactRepository.update(contactId, body)
    await this.redisService.invalidateTenantCache(tenantId)

    const changes = getChangesDiff(oldContact, body)
    if (Object.keys(changes).length > 0) {
      await this.auditLogsService.logAction({
        tenantId,
        userId: user.userId,
        action: 'UPDATE',
        targetType: 'CONTACT',
        targetId: contactId,
        targetName: result.name,
        changes,
      })
    }
    return result
  }

  async delete(contactId: string, tenantId: string, user: { userId: string; role: string; tenantId: string }) {
    const oldContact = await this.contactRepository.findOne(contactId)
    if (!oldContact) {
      throw AppException.notFound(ContactErrorCode.NOT_FOUND, 'Contact not found')
    }

    const ability = await this.caslAbilityFactory.createForUser(user)
    if (ability.cannot('delete', subject('Contact', oldContact))) {
      throw AppException.notFound(ContactErrorCode.NOT_FOUND, 'Contact not found')
    }

    const result = await this.contactRepository.delete(contactId)
    await this.redisService.invalidateTenantCache(tenantId)

    const changes: AuditLogChanges = {}
    for (const [key, val] of Object.entries(oldContact)) {
      if (['createdAt', 'updatedAt', 'deletedAt', 'id', 'tenantId'].includes(key)) continue
      changes[key] = { old: val, new: null }
    }
    await this.auditLogsService.logAction({
      tenantId,
      userId: user.userId,
      action: 'DELETE',
      targetType: 'CONTACT',
      targetId: contactId,
      targetName: oldContact.name,
      changes,
    })
    return result
  }

  async restore(contactId: string, tenantId: string, user: { userId: string; role: string; tenantId: string }) {
    const exits = await this.contactRepository.findDeleted(contactId)
    if (!exits) {
      throw AppException.notFound(ContactErrorCode.NOT_FOUND, 'Contact not found')
    }

    const ability = await this.caslAbilityFactory.createForUser(user)
    if (ability.cannot('update', subject('Contact', exits))) {
      throw AppException.notFound(ContactErrorCode.NOT_FOUND, 'Contact not found')
    }

    const result = await this.contactRepository.restore(contactId)
    await this.redisService.invalidateTenantCache(tenantId)
    return result
  }

  // Logic bulk import Contacts & Deals
  async bulkImport(tenantId: string, user: ContactActor, body: BulkImportContactsBodyDto) {
    const currentUserId = user.userId
    const ability = await this.caslAbilityFactory.createForUser(user)
    const denied = () =>
      AppException.forbidden(ContactErrorCode.FORBIDDEN_IMPORT, 'The import includes records outside your permissions')
    if (ability.cannot('import', 'Contact')) throw denied()
    const importKey = body.importId ?? createHash('sha256').update(JSON.stringify(body.contacts)).digest('hex')
    const completed = await this.contactRepository.findImportBatch(tenantId, importKey)
    if (completed) return { success: true, count: completed.count }

    // Pre-read all Tenant users to find Owner by email as fast as possible
    const allTenantUsers = await this.contactRepository.findActiveWorkspaceUsers(tenantId)
    const userMap = new Map<string, string>(allTenantUsers.map((u) => [u.email.toLowerCase(), u.id]))

    // Pipeline stages are read once for the whole import, not per row.
    const stages = await this.pipelineStagesRepo.findAll(tenantId)
    const policy = await this.caslAbilityFactory.getPipelineVisibility(user, ability)

    // Check the whole batch before the first write. Check again when processing
    // each row because earlier rows in the same import may create a match.
    const assertRowAccess = (ownerId: string, contact: { ownerId: string } | null, createsDeal: boolean) => {
      const record = subject('Contact', { ownerId: contact?.ownerId ?? ownerId })
      if (ability.cannot('import', record) || ability.cannot(contact ? 'update' : 'create', record)) throw denied()
      if (createsDeal && (ability.cannot('read', record) || ability.cannot('create', subject('Deal', { ownerId })))) {
        throw denied()
      }
    }
    const ownerFor = (email?: string | null) => (email && userMap.get(email.toLowerCase())) || currentUserId
    const findContactForRow = async (
      item: BulkImportContactsBodyDto['contacts'][number],
      tx?: Prisma.TransactionClient,
    ) => {
      const matches = await this.contactRepository.findMatchesByEmailOrPhone(item.email, item.phone, tx, tenantId)
      if (matches.length > 1) {
        throw AppException.conflict(
          ContactErrorCode.IMPORT_AMBIGUOUS_MATCH,
          'The import row matches more than one contact',
        )
      }
      return matches[0] ?? null
    }
    for (const item of body.contacts) {
      const contact = await findContactForRow(item)
      assertRowAccess(ownerFor(item.ownerEmail), contact, !!item.dealTitle)
      if (item.dealTitle) {
        const stage = matchImportStage(item.dealStage, stages)
        if (policy && !policy.stageVisible(stage.id)) throw denied()
      }
    }

    let count: number
    try {
      count = await this.contactRepository.runTransaction(async (tx) => {
        const paths=body.contacts.flatMap(item=>item.category?[item.category]:[])
        const folders=paths.length?await importFolders(tx,tenantId,paths):new Map<string,string>()
        const results = []
        for (const item of body.contacts) {
          const ownerId = ownerFor(item.ownerEmail)
          let contact = await findContactForRow(item, tx)
          assertRowAccess(ownerId, contact, !!item.dealTitle)

          if (contact) {
            // Update with new information
            const updateData: Partial<CreateContactBodyType> & {
              tags?: ContactTagType[]
              channel?: ContactChannelType
            } = {}
            if (item.name) updateData.name = item.name
            if (item.company) updateData.company = item.company
            if (item.position) updateData.position = item.position

            // Merge old tags and new tags from Excel
            if (item.tags && item.tags.length > 0) {
              const existingTags = contact.tags || []
              // Tags from BulkImportContactItemSchema are plain strings; cast to ContactTagType[] after Zod validation
              const validNewTags = item.tags as ContactTagType[]
              updateData.tags = Array.from(new Set([...existingTags, ...validNewTags])) as ContactTagType[]
            }

            if (item.channel) {
              const normalizedChannel = normalizeChannel(item.channel)
              if (normalizedChannel) updateData.channel = normalizedChannel
            }

            const oldContact = { ...contact }
            contact = await this.contactRepository.update(contact.id, updateData, tx, tenantId)

            // Write Audit Log for UPDATE action
            const changes = getChangesDiff(oldContact, updateData)
            if (Object.keys(changes).length > 0) {
              await this.auditLogsService.logAction(
                {
                  tenantId,
                  userId: currentUserId,
                  action: 'UPDATE',
                  targetType: 'CONTACT',
                  targetId: contact.id,
                  targetName: contact.name,
                  changes,
                },
                tx,
              )
            }
          } else {
            // Create new Contact
            contact = await this.contactRepository.create(
              ownerId,
              {
                name: item.name,
                email: item.email || null,
                phone: item.phone || null,
                company: item.company || null,
                position: item.position || null,
                // Tags from BulkImportContactItemSchema are plain strings; cast to ContactTagType[] after validation
                tags: (item.tags || []) as ContactTagType[],
                channel: normalizeChannel(item.channel),
              },
              tx,
              tenantId,
            )

            // Write Audit Log for CREATE Contact action
            const changes: AuditLogChanges = {}
            for (const [key, val] of Object.entries(contact)) {
              if (['createdAt', 'updatedAt', 'deletedAt', 'id', 'tenantId'].includes(key)) continue
              changes[key] = { old: null, new: val }
            }
            await this.auditLogsService.logAction(
              {
                tenantId,
                userId: currentUserId,
                action: 'CREATE',
                targetType: 'CONTACT',
                targetId: contact.id,
                targetName: contact.name,
                changes,
              },
              tx,
            )
          }

          // 3. Create accompanying Deal if Deal Title is declared
          if (item.dealTitle) {
            const stage = matchImportStage(item.dealStage, stages)

            const deal = await this.dealRepository.createWithStage(
              {
                tenantId,
                ownerId,
                title: item.dealTitle,
                value: item.dealValue || 0,
                stageId: stage.id,
                stage: legacyDealStageFor(stage),
                contactId: contact.id,
                note: item.dealNote || null,
              },
              tx,
            )

            // Write Audit Log for CREATE Deal action
            const dealChanges: AuditLogChanges = {}
            for (const [key, val] of Object.entries(deal)) {
              if (['createdAt', 'updatedAt', 'deletedAt', 'id', 'tenantId', 'stageId'].includes(key)) continue
              dealChanges[key] = { old: null, new: val }
            }
            await this.auditLogsService.logAction(
              {
                tenantId,
                userId: currentUserId,
                action: 'CREATE',
                targetType: 'DEAL',
                targetId: deal.id,
                targetName: deal.title,
                changes: dealChanges,
              },
              tx,
            )
          }

          if(item.category){
            const folderId=folders.get(item.category)
            if(folderId)await tx.contact.update({where:{tenantId,id:contact.id},data:{folderId}})
          }
          results.push(contact)
        }
        await this.contactRepository.createImportBatch(tenantId, importKey, results.length, tx)
        return results.length
      })
    } catch (error) {
      if ((error as { code?: string }).code !== 'P2002') throw error
      const raced = await this.contactRepository.findImportBatch(tenantId, importKey)
      if (!raced) throw error
      count = raced.count
    }

    // Invalidate tenant Redis cache to update UI immediately
    await this.redisService.invalidateTenantCache(tenantId)
    return { success: true, count }
  }

  async aiMapColumns(tenantId: string, user: ContactActor, headers: string[]) {
    const ability = await this.caslAbilityFactory.createForUser(user)
    if (ability.cannot('import', 'Contact')) {
      throw AppException.forbidden(ContactErrorCode.FORBIDDEN_IMPORT, 'You cannot import contacts')
    }
    const prompt = `You are an expert data mapping assistant for a CRM system.
    We have 12 system fields:
    - name (Full name - Required)
    - email (Email)
    - phone (Phone number)
    - company (Company)
    - position (Job title)
    - tags (Tags)
    - ownerEmail (Owner email)
    - dealTitle (Deal title)
    - dealValue (Deal value)
    - dealStage (Deal stage)
    - dealNote (Deal note)
    - channel (Channel)
    - category (Category / Folder / Категория / Папка)

    Given this list of headers from an uploaded spreadsheet:
    ${JSON.stringify(headers)}

    Map these user headers to our 11 system fields.
    Return ONLY a single valid JSON object (no explanations, no markdown formatting blocks, no triple backticks, no markdown json block) where keys are system fields, and values are the exact matching header from the spreadsheet list, or null if no matching header is found.
    Example Output Format:
    {
      "name": "Full name",
      "email": "Contact email",
      "phone": "Phone",
      "company": null,
      ...
    }`

    try {
      const content = await this.aiService.callModel(tenantId, prompt, { temperature: 0.1 })
      // Clean markdown format if generated by mistake
      const cleanJson = content
        .replace(/```json/g, '')
        .replace(/```/g, '')
        .trim()
      const mappings = JSON.parse(cleanJson)
      return { mappings }
    } catch {
      // Fallback mapping in case of AI API error
      const mappings: Record<string, string | null> = {}
      const fields = [
        'name',
        'email',
        'phone',
        'company',
        'position',
        'tags',
        'ownerEmail',
        'dealTitle',
        'dealValue',
        'dealStage',
        'dealNote',
        'channel','category',
      ]
      fields.forEach((f) => {
        mappings[f] = null
      })
      return { mappings }
    }
  }
}
