import { ChatImport } from './import'
import { matchingLine } from './hybrid'
import { avatarPhone, chatPhotos, withChatPhotos, saveChatPhoto } from './avatars'
import { conversationKey, delta } from '../inbox/delta'

import {
  BadRequestException,
  Body,
  Controller,
  ConflictException,
  Delete,
  Get,
  Header,
  NotFoundException,
  Param,
  StreamableFile,
  Patch,
  Post,
  Query,
  Optional,
  Put,
  UseGuards,
  UseInterceptors,
  UploadedFile,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { InboxSummary } from '../inbox/summary'
import { assetUrl } from '../wazzup/wazzup-asset'
import { CloudinaryService } from 'src/common/services/cloudinary.service'
import { maxMediaBytes, prepareMedia } from '../inbox/media'
import { Throttle } from '@nestjs/throttler'
import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'
import { ROLE } from 'src/common/constants/role.constanst'

import { CurrentUser } from 'src/common/decorators/current-user.decorator'
import { Roles } from 'src/common/decorators/roles.decorator'
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard'
import { RolesGuard } from 'src/common/guards/roles.guard'
import { TenantStatusGuard } from 'src/common/guards/tenant-status.guard'
import { PrismaService } from 'src/common/services/prisma.service'
import { AccessTokenPayload } from 'src/common/types/jwt.type'
import { ContactsService } from '../contacts/contacts.service'
import { DealService } from '../deal/deal.service'

import { toChatMessage } from '../inbox/events'

import { EventEmitter2 } from '@nestjs/event-emitter'
import { InboxRouter } from './router'

import { rememberSender, senderNumbers, current, section, sources, selection, availableChannels } from './channel'
import { CHAT_READ_EVENT } from './events'
class OpenChatDto extends createZodDto(
  z.object({ kind: z.enum(['contact', 'deal']), id: z.string().min(1).max(64) }),
) {}
const MESSAGE_PAGE = 50
class ListMessagesDto extends createZodDto(
  OpenChatDto.schema.extend({
    search: z.string().trim().min(1).max(200).optional(),
    beforeId: z.string().min(1).max(64).optional(),
    limit: z.coerce.number().int().min(1).max(100).default(MESSAGE_PAGE),
  }),
) {}
const knownVersions = z.array(z.string().regex(/^[a-zA-Z0-9_-]{22}$/)).max(3000)
class ClientSyncDto extends createZodDto(z.object({ known: knownVersions })) {}
class MessageSyncDto extends createZodDto(ListMessagesDto.schema.extend({ known: knownVersions })) {}
const target = OpenChatDto.schema.extend({
  conversation: z.string().max(64).optional(),
  replyToMessageId: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,128}$/)
    .optional(),
})
class SendMessageDto extends createZodDto(target.extend({ text: z.string().trim().max(4096) })) {}
class SendFileDto extends createZodDto(
  target.extend({ voice: z.enum(['1', '0']).optional(), name: z.string().max(255).optional() }),
) {}
class ReadMessagesDto extends createZodDto(OpenChatDto.schema.extend({ throughId: z.string().min(1).max(64) })) {}
class ForwardDto extends createZodDto(
  OpenChatDto.schema.extend({
    messageId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
    dealId: z.string().min(1).max(64),
  }),
) {}
class ChangeMessageDto extends createZodDto(
  OpenChatDto.schema.extend({
    messageId: z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/),
    text: z.string().trim().min(1).max(4096).optional(),
  }),
) {}

@Controller(['inbox', 'wazzup'])
@UseGuards(JwtAuthGuard, TenantStatusGuard)
export class InboxController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contacts: ContactsService,
    private readonly deals: DealService,
    private readonly intake: InboxRouter,
    private readonly events: EventEmitter2,

    @Optional() private readonly storage?: CloudinaryService,
    @Optional() private readonly summary?: InboxSummary,
    @Optional() private readonly imports?: ChatImport,
  ) {}

  @Get('status')
  @Header('Cache-Control', 'no-store')
  async status(@CurrentUser() { tenantId }: AccessTokenPayload) {
    const c = await current(this.prisma, tenantId)
    const hasHistory = !!c || !!await this.prisma.wazzupMessage.findFirst({ where: { tenantId }, select: { id: true } })
    return { hasHistory, connected: !!c, ready: c?.ready ?? false, provider: c?.provider, channelId: c?.channelId }
  }
  @Get('import')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  @Header('Cache-Control', 'no-store')
  importStatus(@CurrentUser() { tenantId }: AccessTokenPayload) {
    return this.imports.status(tenantId)
  }

  @Post('import')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  async startImport(@CurrentUser() user: AccessTokenPayload, @Body() body: unknown) {
    const input = z.object({ channelId: z.string().min(1), target: OpenChatDto.schema.optional() }).strict().safeParse(body)
    if (!input.success) throw new BadRequestException()
    const { channelId, target } = input.data
    if (!target) return this.imports.start(user.tenantId, channelId)
    const { phone } = await this.chatTarget(user, target.kind, target.id)
    return this.imports.start(user.tenantId, channelId, { scope: target.kind + ':' + target.id, phone })
  }

  @Put('primary')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  async primary(@CurrentUser() { tenantId }: AccessTokenPayload, @Body() body: unknown) {
    const input = z
      .object({
        provider: z.string().refine((v) => Object.prototype.hasOwnProperty.call(sources, v)),
        channelId: z.string(),
      })
      .safeParse(body)
    if (!input.success) throw new BadRequestException()
    const { provider, channelId } = input.data
    const channel = await sources[provider](this.prisma, tenantId)
    if (!channel?.ready || channel.channelId !== channelId) throw new ConflictException()
    const now = Date.now()
    const selected = await selection(this.prisma, tenantId)
    if (selected?.channelId !== channelId) await this.intake.transport(channel).subscribe?.(channel)
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id=${tenantId} FOR NO KEY UPDATE`
      const latest = await sources[provider](tx, tenantId)
      if (!latest?.ready || latest.channelId !== channelId) throw new ConflictException()
      await rememberSender(tx, tenantId, channelId, latest.phone)
      const previous = await selection(tx, tenantId)
      const value = previous?.channelId === channelId ? previous : { provider, channelId, since: now, cursor: now }
      await tx.workspaceSetting.upsert({
        where: { tenantId_section: { tenantId, section } },
        create: { tenantId, section, value },
        update: { value },
      })
      await tx.campaign.updateMany({
        where: { tenantId, status: 'running', channelId: { not: channelId } },
        data: { status: 'paused', reason: 'Канал изменён' },
      })
    })
    return { ok: true }
  }
  @Put('hybrid')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  async hybrid(@CurrentUser() { tenantId }: AccessTokenPayload, @Body() body: unknown) {
    const input = z.object({ channelId: z.string(), connectionId: z.string().min(1).nullable() }).strict().safeParse(body)
    if (!input.success) throw new BadRequestException()
    return this.intake.hybrid.configure(tenantId, input.data.channelId, input.data.connectionId)
  }
  @Get('routing')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  async routing(@CurrentUser() { tenantId }: AccessTokenPayload) {
    return { connection: await current(this.prisma, tenantId) }
  }
  @Header('Cache-Control', 'no-store')
  @Get('channels')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  async channels(@CurrentUser() { tenantId }: AccessTokenPayload) {
    const c = await current(this.prisma, tenantId)
    const channels = await availableChannels(this.prisma, tenantId)
    const astra = channels.find((line) => line.provider === 'astra')
    const match = astra && await matchingLine(this.prisma, astra)
    return {
      channels,
      hybrid: c?.hybrid,
      match,
      active: c?.channelId,
    }
  }
  private async requireConnection(tenantId: string) {
    const line = await current(this.prisma, tenantId)
    if (!line?.ready) throw new ConflictException({ code: 'WHATSAPP_OFFLINE', message: 'WhatsApp offline' })
    return line
  }
  @Post('clients/sync')
  @Header('Cache-Control', 'no-store')
  async syncClients(@CurrentUser() user: AccessTokenPayload, @Body() body: ClientSyncDto) {
    return delta(await this.clients(user), body.known)
  }

  // Read positions for secondary channel feeds are private to each operator.
  @Get('read-positions')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  @Header('Cache-Control', 'no-store')
  async positions(@CurrentUser() { tenantId, userId }: AccessTokenPayload) {
    const rows = await this.prisma.wazzupRead.findMany({
      where: { tenantId, userId, channelId: 'inbox:feeds' },
      select: { phone: true, readAt: true },
    })
    return Object.fromEntries(rows.map(r => [r.phone, r.readAt.getTime()]))
  }

  @Post('read-positions')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  async readPosition(@CurrentUser() { tenantId, userId }: AccessTokenPayload, @Body() body: unknown) {
    const input = z.object({
      key: z.string().max(256).regex(/^(Meta|Telegram):[^:]+:[^:]+$/),
      at: z.number().int().positive().max(Date.now() + 60000),
    }).safeParse(body)
    if (!input.success) throw new BadRequestException()
    await this.summary.readFeed(tenantId, userId, input.data.key, new Date(input.data.at))
    return { ok: true }
  }

  private async matchingContacts(user: AccessTokenPayload, term: string, exact = false) {
    const digits = term.replace(/[^0-9]/g, '')
    const numeric = /^[+0-9 ().-]+$/.test(term) && !!digits
    const comparable = /^0?[1-9]\d{8}$/.test(digits) ? '996'+digits.slice(-9) : digits
    const { filters } = await this.contacts.contactReadScope(user)
    const owner = user.role === ROLE.ADMIN ? filters.ownerId ?? null : user.userId
    const rows = await this.prisma.$queryRaw<Array<{id:string;name:string;phone:string;ownerId:string}>>`
      WITH candidates AS (
        SELECT id, name, phone, "ownerId", regexp_replace(phone,'[+ .()-]','','g') AS digits
        FROM "Contact" WHERE "tenantId"=${user.tenantId} AND "deletedAt" IS NULL
        AND phone IS NOT NULL AND (${owner}::text IS NULL OR "ownerId"=${owner})
      ), normalized AS (
        SELECT *, CASE WHEN digits ~ '^0?[1-9][0-9]{8}$' THEN '996' || right(digits,9) ELSE digits END AS canonical
        FROM candidates
      )
      SELECT id,name,phone,"ownerId" FROM normalized
      WHERE CASE WHEN ${exact} THEN canonical=${comparable}
        WHEN ${numeric} THEN canonical LIKE ${'%' + comparable + '%'} OR digits LIKE ${'%' + digits + '%'}
        ELSE position(lower(${term}) in lower(name)) > 0 END
      ORDER BY (canonical=${comparable}) DESC,name,id LIMIT 20`
    return withChatPhotos(this.prisma, await current(this.prisma, user.tenantId), rows.map(row => ({...row,dealId:''})))
  }

  private async numberTaken(tenantId:string, phone:string, db:Pick<PrismaService,'$queryRaw'>=this.prisma) {
    const rows = await db.$queryRaw<Array<{used:boolean}>>`
      SELECT EXISTS(SELECT 1 FROM "Contact" WHERE "tenantId"=${tenantId} AND "deletedAt" IS NULL
        AND regexp_replace(regexp_replace(phone,'[+ .()-]','','g'), '^0?([1-9][0-9]{8})$', '996' || chr(92) || '1')=${phone}) AS used`
    return rows[0].used
  }

  @Post('contacts/search')
  @Throttle({default:{limit:120,ttl:60000}})
  @Header('Cache-Control','no-store')
  async searchContacts(@CurrentUser() user: AccessTokenPayload, @Body() body: unknown) {
    const term = z.object({query:z.string().trim().min(1).max(100)}).safeParse(body)
    if (!term.success) throw new BadRequestException()
    return this.matchingContacts(user,term.data.query)
  }

  @Post('contacts/check')
  @Throttle({default:{limit:30,ttl:60000}})
  @Header('Cache-Control','no-store')
  async checkContact(@CurrentUser() user: AccessTokenPayload, @Body() body: unknown) {
    const input=z.object({phone:z.string().regex(/^[1-9]\d{7,14}$/),create:z.boolean().optional()}).safeParse(body)
    if (!input.success) throw new BadRequestException()
    const {phone,create}=input.data
    const c=await this.requireConnection(user.tenantId)
    const adapter=this.intake.transport(c)
    const [found]=await this.matchingContacts(user,phone,true)
    if(found) return {contact:found}
    if (await this.numberTaken(user.tenantId,phone)) return {blocked:true}
    if(!adapter.lookup) return {available:null}
    const result = await adapter.lookup(c,phone,true)
    if (!result.exists) return {available:false}
    if (!create) return {available:true,avatarUrl:result.avatarUrl}
    const latest=await this.requireConnection(user.tenantId)
    if(latest.channelId!==c.channelId) throw new ConflictException()
    const [existing]=await this.matchingContacts(user,phone,true)
    if(existing) return {contact:existing}
    const saved = await this.contacts.createContact(user.tenantId, user, { name: '+' + phone, phone: '+' + phone }, async tx => {
      await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id=${user.tenantId} FOR NO KEY UPDATE`
      if (await this.numberTaken(user.tenantId, phone, tx)) throw new ConflictException()
    })
    if (result.avatarUrl) await saveChatPhoto(this.prisma, user.tenantId, c.channelId, phone, result.avatarUrl)
    return {contact:{avatarUrl:result.avatarUrl,id:saved.id,phone:saved.phone,name:saved.name,ownerId:saved.ownerId,dealId:''}}
  }

  @Get('clients')
  @Header('Cache-Control', 'no-store')
  async clients(@CurrentUser() user: AccessTokenPayload) {
    const { tenantId } = user
    const clients = await this.deals.getActiveChatClients(user)
    const connection = await current(this.prisma, tenantId)
    const number = avatarPhone
    // Keep conversations when a deal is closed. Non-admins keep the existing deal policy.
    if (user.role === ROLE.ADMIN) {
      const extra = await this.prisma.$queryRaw<Array<{id:string;name:string;phone:string;ownerId:string}>>`
        SELECT c.id,c.name,c.phone,c."ownerId" FROM "Contact" c
        JOIN (SELECT DISTINCT phone FROM "WazzupMessage" WHERE "tenantId"=${tenantId}
        ) m ON m.phone=regexp_replace(regexp_replace(c.phone,'[+ .()-]','','g'), '^0?([1-9][0-9]{8})$', '996' || chr(92) || '1')
        WHERE c."tenantId"=${tenantId} AND c."deletedAt" IS NULL ORDER BY c.id`
      const included = new Set(clients.map(c=>number(c.phone)))
      for (const c of extra) {
        if (included.has(number(c.phone))) continue
        clients.push({...c,dealId:''})
        included.add(number(c.phone))
      }
    }
    if (!clients.length) return clients
    const [avatarByPhone, summaries] = await Promise.all([
      chatPhotos(this.prisma, connection, clients.map(c => c.phone)),
      this.summary.list(
        tenantId,
        user.userId,
        clients.map((c) => number(c.phone)),
      ),
    ])
    const byPhone = new Map(summaries.map((s) => [s.phone, s]))
    return clients
      .map((client) => {
        const summary = byPhone.get(number(client.phone))
        return {
          ...client,
          avatarUrl: avatarByPhone.get(number(client.phone)) ?? null,
          unreadCount: summary?.unread ?? 0,
          lastMessage: summary
            ? {
                text: summary.text,
                type: summary.type,
                deleted: summary.deleted,
                status: summary.status,
                direction: summary.direction,
                sentAt: summary.sentAt,
              }
            : null,
        }
      })
      .sort((a, b) => new Date(b.lastMessage?.sentAt ?? 0).getTime() - new Date(a.lastMessage?.sentAt ?? 0).getTime())
  }

  @Post('messages/sync')
  @Header('Cache-Control', 'no-store')
  async syncMessages(@CurrentUser() user: AccessTokenPayload, @Body() query: MessageSyncDto) {
    const page = await this.messagePage(user, query)
    return { key: page.key, hybrid: page.hybrid, hasMore: page.hasMore, rows: delta(page.messages, query.known) }
  }

  @Get('attachments/:messageId')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Security-Policy', "default-src 'none'; sandbox")
  async attachment(
    @CurrentUser() user: AccessTokenPayload,
    @Param('messageId') messageId: string,
    @Query('kind') kind: string,
    @Query('id') id: string,
  ) {
    if (!id || (kind !== 'deal' && kind !== 'contact')) throw new NotFoundException()
    const { phone } = await this.chatTarget(user, kind, id)
    const row = await this.prisma.wazzupMessage.findFirst({
      where: {
        id: messageId,
        tenantId: user.tenantId,
        phone,
        deleted: false,
        asset: { tenantId: user.tenantId },
      },
      select: { mediaName: true, asset: { select: { data: true, mime: true } } },
    })
    if (!row?.asset) throw new NotFoundException()
    const mode = row.asset.mime === 'application/pdf' ? 'attachment' : 'inline'
    return new StreamableFile(Buffer.from(row.asset.data), {
      type: row.asset.mime,
      disposition: mode + "; filename*=UTF-8''" + encodeURIComponent(row.mediaName ?? 'file'),
    })
  }

  @Get('messages')
  @Header('Cache-Control', 'no-store')
  async messages(@CurrentUser() user: AccessTokenPayload, @Query() query: ListMessagesDto) {
    const { messages, hasMore } = await this.messagePage(user, query)
    return { messages, hasMore }
  }

  private async messagePage(user: AccessTokenPayload, query: ListMessagesDto) {
    const { tenantId } = user
    const { phone } = await this.chatTarget(user, query.kind, query.id)
    const channel = await current(this.prisma, tenantId)
    const channelId = channel?.channelId ?? "offline"
    const key = conversationKey(tenantId, channelId, phone)
    const limit = query.limit ?? MESSAGE_PAGE
    const where = {
      tenantId,
      phone,
      ...(query.search && { text: { contains: query.search, mode: 'insensitive' as const } }),
    }
    const boundary = query.beforeId
      ? await this.prisma.wazzupMessage.findFirst({
          where: { ...where, id: query.beforeId },
          select: { id: true, sentAt: true },
        })
      : null
    if (query.beforeId && !boundary) return { key, messages: [], hasMore: false }
    const rows = await this.prisma.wazzupMessage.findMany({
      where: {
        ...where,
        ...(boundary
          ? {
              OR: [{ sentAt: { lt: boundary.sentAt } }, { sentAt: boundary.sentAt, id: { lt: boundary.id } }],
            }
          : {}),
      },
      orderBy: [{ sentAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    })
    const page = rows.slice(0, limit)
    const oldest = page.at(-1)
    // Look beyond the page when inbound messages precede the first reply.
    const prior = oldest && rows.length > limit && !query.search
      ? await this.prisma.wazzupMessage.findFirst({
          where: { tenantId, phone, direction: 'outbound', OR: [
            { sentAt: { lt: oldest.sentAt } }, { sentAt: oldest.sentAt, id: { lt: oldest.id } },
          ] },
          orderBy: [{ sentAt: 'desc' }, { id: 'desc' }], select: { channelId: true },
        }) : null
    const previous = prior ?? rows[limit]
    const numbers = await senderNumbers(this.prisma, tenantId, rows.map(r => r.channelId).concat(previous?.channelId ?? []), channel)
    const changes = new Map<string, string>()
    let last = previous?.channelId
    for (const row of [...page].reverse()) {
      if (row.direction === 'outbound') {
        const number = numbers.get(row.channelId)
        if (!query.search && last && last !== row.channelId && number && number !== numbers.get(last))
          changes.set(row.id, '+' + number)
        last = row.channelId
      } else last ??= row.channelId
    }
    const ids = [...new Set(page.flatMap((row) => (row.authorId ? [row.authorId] : [])))]
    const authors = ids.length
      ? await this.prisma.user.findMany({
          where: { tenantId, id: { in: ids } },
          select: { id: true, name: true },
        })
      : []
    const names = new Map(authors.map(({ id, name }) => [id, name]))
    return {
      key,
      hybrid: channel?.hybrid && !query.beforeId ? await this.intake.hybrid.route(channel, phone) : undefined,
      messages: page.map((row) => ({
        ...toChatMessage(row),
        senderChange: changes.get(row.id),
        ...(row.authorId && { authorName: names.get(row.authorId) }),
      })),
      hasMore: rows.length > limit,
    }
  }

  // No @Throttle here on purpose: an explicit override is tracked by client IP
  // (ClientIpThrottlerGuard), so 5/min would cut off the sixth message in a
  // conversation — and colleagues behind one office NAT would share the bucket.
  // The global per-user limit (300/min, see app.module.ts) still yields 429 for
  // runaway clients.
  @Post('messages')
  @Header('Cache-Control', 'no-store')
  async send(@CurrentUser() user: AccessTokenPayload, @Body() body: SendMessageDto) {
    const { tenantId } = user
    const text = body.text.trim()
    if (!text) throw new BadRequestException('Message text is required')
    const { phone } = await this.chatTarget(user, body.kind, body.id)
    const connection = await this.requireConnection(tenantId)
    if (body.conversation && body.conversation !== conversationKey(tenantId, connection.channelId, phone))
      throw new ConflictException('Refresh conversation')
    await this.checkQuote(tenantId, connection.channelId, phone, body.replyToMessageId)
    return this.intake.send(tenantId, connection, phone, text, {
      authorId: user.userId,
      replyToMessageId: body.replyToMessageId,
    })
  }

  private async checkQuote(tenantId: string, channelId: string, phone: string, messageId?: string) {
    if (!messageId) return
    const row = await this.prisma.wazzupMessage.findFirst({
      where: { tenantId, channelId, phone, messageId, deleted: false },
      select: { id: true },
    })
    if (!row) throw new NotFoundException()
  }

  @Post('messages/read')
  @Header('Cache-Control', 'no-store')
  async markRead(@CurrentUser() user: AccessTokenPayload, @Body() body: ReadMessagesDto) {
    const { phone } = await this.chatTarget(user, body.kind, body.id)
    const message = await this.prisma.wazzupMessage.findFirst({
      where: { tenantId: user.tenantId, phone, id: body.throughId },
      select: { channelId: true, receivedAt: true, messageId: true, direction: true },
    })
    if (!message) throw new NotFoundException()
    await this.summary.read(user.tenantId, user.userId, phone, message.receivedAt)
    this.events.emit(CHAT_READ_EVENT, { tenantId: user.tenantId, userId: user.userId })
    if (message.direction === 'inbound' && message.receivedAt.getTime() > 0) {
      const c = await current(this.prisma, user.tenantId)
      if (c?.ready && c.channelId === message.channelId)
        void this.intake
          .transport(c)
          .read?.(c, phone, message.messageId)
          .catch(() => undefined)
    }
    return { ok: true }
  }

  @Post('messages/media')
  @Header('Cache-Control', 'no-store')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: maxMediaBytes, files: 1, fields: 5, fieldSize: 1024 } }),
  )
  async sendMedia(
    @CurrentUser() user: AccessTokenPayload,
    @Body() body: SendFileDto,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    const { tenantId } = user
    const { phone } = await this.chatTarget(user, body.kind, body.id)
    const connection = await this.requireConnection(tenantId)
    if (body.conversation && body.conversation !== conversationKey(tenantId, connection.channelId, phone))
      throw new ConflictException('Refresh conversation')
    await this.checkQuote(tenantId, connection.channelId, phone, body.replyToMessageId)
    if (!file) throw new BadRequestException('File required')
    const { buffer, ...meta } = await prepareMedia(
      { ...file, originalname: body.name ?? file.originalname },
      body.voice === '1',
    )
    let assetId: string | undefined
    let url: string
    if (this.storage?.isConfigured && !this.intake.transport(connection).localMedia)
      url = await this.storage.uploadWhatsApp(buffer, meta.name)
    else {
      // Keep bytes separate from message history. Expire unreferenced uploads after one day.
      await this.prisma.wazzupAsset.deleteMany({
        where: { tenantId, createdAt: { lt: new Date(Date.now() - 86400000) }, messages: { none: {} } },
      })
      const asset = await this.prisma.wazzupAsset.create({
        data: { tenantId, mime: meta.mimetype, data: new Uint8Array(buffer) },
        select: { id: true },
      })
      assetId = asset.id
      url = assetUrl(asset.id, meta.name)
    }
    return this.intake.send(tenantId, connection, phone, '', {
      authorId: user.userId,
      replyToMessageId: body.replyToMessageId,
      media: { ...meta, assetId, url, size: buffer.length },
    })
  }

  @Post('messages/forward')
  @Header('Cache-Control', 'no-store')
  async forward(@CurrentUser() user: AccessTokenPayload, @Body() body: ForwardDto) {
    const { tenantId } = user
    const { phone } = await this.chatTarget(user, body.kind, body.id)
    const dest = await this.chatTarget(user, 'deal', body.dealId)
    const connection = await this.requireConnection(tenantId)
    const row = await this.prisma.wazzupMessage.findFirst({
      where: { tenantId, channelId: connection.channelId, phone, messageId: body.messageId, deleted: false },
    })
    if (!row) throw new NotFoundException()
    return this.sendStored(user, connection, dest.phone, row)
  }

  @Post('messages/retry')
  @Header('Cache-Control', 'no-store')
  async retryMessage(@CurrentUser() user: AccessTokenPayload, @Body() body: ChangeMessageDto) {
    const { phone } = await this.chatTarget(user, body.kind, body.id)
    const connection = await this.requireConnection(user.tenantId)
    const row = await this.prisma.wazzupMessage.findFirst({
      where: {
        tenantId: user.tenantId,
        channelId: connection.channelId,
        phone,
        messageId: body.messageId,
        authorId: user.userId,
        direction: 'outbound',
        deleted: false,
        status: { in: ['error', 'failed'] },
      },
    })
    if (!row) throw new NotFoundException()
    return this.sendStored(user, connection, phone, row)
  }

  private async sendStored(
    user: AccessTokenPayload,
    connection: Awaited<ReturnType<InboxController['requireConnection']>>,
    phone: string,
    row: Awaited<ReturnType<PrismaService['wazzupMessage']['findFirst']>>,
  ) {
    if (!row) throw new NotFoundException()
    const tenantId = user.tenantId
    const authorId = user.userId
    if (row.mediaUrl) {
      if (!row.assetId && !row.mediaUrl.startsWith('https://'))
        throw new BadRequestException('Attachment details unavailable')
      return this.intake.send(tenantId, connection, phone, '', {
        authorId,
        media: {
          type: row.type,
          ...(row.assetId && { assetId: row.assetId }),
          url: row.assetId ? assetUrl(row.assetId, row.mediaName ?? 'file') : row.mediaUrl,
          name: row.mediaName ?? 'file',
          size: row.mediaBytes ?? 0,
          mimetype: row.mediaMime ?? 'application/octet-stream',
        },
      })
    }
    if (!row.text) throw new BadRequestException('No message content')
    return this.intake.send(tenantId, connection, phone, row.text, { authorId })
  }

  @Patch('messages')
  changeText(@CurrentUser() user: AccessTokenPayload, @Body() body: ChangeMessageDto) {
    if (!body.text) throw new BadRequestException('Message text required')
    return this.changeOutgoing(user, body, body.text)
  }

  @Delete('messages')
  removeMessage(@CurrentUser() user: AccessTokenPayload, @Query() query: ChangeMessageDto) {
    return this.changeOutgoing(user, query)
  }

  private async changeOutgoing(user: AccessTokenPayload, body: ChangeMessageDto, text?: string) {
    const { tenantId } = user
    const { phone } = await this.chatTarget(user, body.kind, body.id)
    const connection = await this.requireConnection(tenantId)
    const row = await this.prisma.wazzupMessage.findFirst({
      where: {
        tenantId,
        channelId: connection.channelId,
        phone,
        messageId: body.messageId,
        deleted: false,
        direction: 'outbound',
        authorId: user.userId,
        OR: [{ sentVia: null }, { sentVia: { not: 'meta' } }],
        ...(text && { type: 'text', sentAt: { gte: new Date(Date.now() - 15 * 60 * 1000) } }),
      },
      select: { id: true },
    })
    if (!row) throw new NotFoundException()
    return this.intake.transport(connection).change(connection, phone, body.messageId, text)
  }

  private async chatTarget(user: AccessTokenPayload, kind: 'contact' | 'deal', id: string) {
    const target =
      kind === 'contact'
        ? await this.contacts.getContactById(id, user.tenantId, user)
        : await this.deals.getDealById(id, user.tenantId, user)
    if (user.role !== ROLE.ADMIN && target.ownerId !== user.userId) throw new NotFoundException()
    const contact = 'contact' in target ? target.contact : target
    const digits = contact?.phone?.trim().replace(/[+\s().-]/g, '')
    const phone = digits && /^0?[1-9]\d{8}$/.test(digits) ? '996'+digits.slice(-9) : digits
    if (!phone || !/^[1-9]\d{7,14}$/.test(phone)) throw new BadRequestException('Invalid contact phone')
    return { phone, contact }
  }
}
