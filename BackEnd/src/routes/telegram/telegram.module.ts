import {
  BadGatewayException,
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Delete,
  ForbiddenException,
  Get,
  Header,
  Headers,
  HttpCode,
  Module,
  NotFoundException,
  Param,
  Post,
  StreamableFile,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common'
import { FileInterceptor } from '@nestjs/platform-express'
import { Throttle } from '@nestjs/throttler'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import { ROLE } from 'src/common/constants/role.constanst'
import { CurrentUser } from 'src/common/decorators/current-user.decorator'
import { Roles } from 'src/common/decorators/roles.decorator'
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard'
import { RolesGuard } from 'src/common/guards/roles.guard'
import { TenantStatusGuard } from 'src/common/guards/tenant-status.guard'
import { PrismaService } from 'src/common/services/prisma.service'
import { encrypt, decrypt } from 'src/common/crypto/ai-key-cipher'
import { intakeTarget, intakeOwner } from 'src/common/pipeline-stages/intake'
import { autoTasks } from '../tenants/preferences'
import { maxMediaBytes, prepareMedia } from '../wazzup/wazzup-media'
import { normalize } from './message'
import type { TelegramBot, Prisma } from '../../../generated/prisma-client/client'

async function api(token: string, method: string, body: FormData | Record<string, unknown> = {}): Promise<unknown> {
  try {
    const init =
      body instanceof FormData
        ? { body }
        : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }
    const res = await fetch('https://api.telegram.org/bot' + token + '/' + method, {
      method: 'POST',
      ...init,
      redirect: 'error',
      signal: AbortSignal.timeout(body instanceof FormData ? 35000 : 8000),
    })
    const data = z.object({ ok: z.literal(true), result: z.unknown() }).parse(await res.json())
    return data.result
  } catch {
    throw new BadGatewayException('Telegram request failed')
  }
}
function key(bot: Pick<TelegramBot, 'id' | 'tenantId'>) {
  return 'telegram:' + bot.tenantId + ':' + bot.id
}
function credentials(bot: TelegramBot) {
  if (!bot.credential) throw new NotFoundException()
  return z.object({ token: z.string(), secret: z.string() }).parse(JSON.parse(decrypt(bot.credential, key(bot))))
}
type Message = NonNullable<ReturnType<typeof normalize>>
function pack(bot: TelegramBot, m: Message, outgoing: boolean) {
  const { peer, externalId, sentAt, version, ...content } = m
  return {
    botId: bot.id,
    peer,
    externalId,
    sentAt,
    version,
    outgoing,
    payload: encrypt(JSON.stringify(content), key(bot) + ':message'),
  }
}
function unpack(row: { bot: TelegramBot; payload: string }) {
  return JSON.parse(decrypt(row.payload, key(row.bot) + ':message')) as Message
}
async function lead(tx: Prisma.TransactionClient, bot: TelegramBot, m: Message) {
  const { tenantId, id: botId } = bot
  const prior = await tx.telegramMessage.findFirst({
    where: { botId, peer: m.peer, contactId: { not: null } },
    select: { contactId: true },
  })
  if (prior) return prior.contactId
  const target = await intakeTarget(tx, tenantId, 'telegram', botId)
  if (!target) return null
  const { id: ownerId } = await intakeOwner(tx, tenantId, 'telegram')
  const name = m.name || 'Telegram ' + m.peer
  const contact = await tx.contact.create({ data: { tenantId, ownerId, name } })
  const deal = await tx.deal.create({
    data: { tenantId, ownerId, contactId: contact.id, title: 'Telegram · ' + name, ...target },
  })
  await autoTasks(tx, { id: deal.id, tenantId, ownerId, stageId: target.stageId }, 'new')
  return contact.id
}
@Controller('telegram/webhook')
export class TelegramWebhook {
  constructor(private db: PrismaService) {}
  @Post(':id')
  @HttpCode(200)
  async receive(
    @Param('id') id: string,
    @Headers('x-telegram-bot-api-secret-token') header: string,
    @Body() body: unknown,
  ) {
    if (!header) throw new ForbiddenException()
    const bot = await this.db.telegramBot.findUnique({ where: { id } })
    if (!bot?.credential) throw new ForbiddenException()
    const { secret } = credentials(bot)
    if (
      Buffer.byteLength(header) !== Buffer.byteLength(secret) ||
      !timingSafeEqual(Buffer.from(header), Buffer.from(secret))
    )
      throw new ForbiddenException()
    const update = z
      .object({ message: z.unknown().optional(), edited_message: z.unknown().optional() })
      .safeParse(body).data
    const m = normalize(update?.message ?? update?.edited_message)
    if (!m) return
    await this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id=${bot.tenantId} FOR UPDATE`
      const data = pack(bot, m, false)
      const old = await tx.telegramMessage.findUnique({
        where: { botId_peer_externalId: { botId: id, peer: m.peer, externalId: m.externalId } },
      })
      if (old) {
        if (!old.outgoing && old.version < m.version) await tx.telegramMessage.update({ where: { id: old.id }, data })
        return
      }
      const contactId = await lead(tx, bot, m)
      await tx.telegramMessage.create({ data: { ...data, contactId } })
    })
  }
}
@Controller('telegram')
@UseGuards(JwtAuthGuard, TenantStatusGuard, RolesGuard)
@Roles(ROLE.ADMIN)
export class TelegramController {
  constructor(private db: PrismaService) {}
  @Get('settings')
  @Header('Cache-Control', 'no-store')
  settings(@CurrentUser('tenantId') tenantId: string) {
    return this.db.telegramBot.findMany({
      where: { tenantId, credential: { not: null } },
      select: { id: true, username: true },
    })
  }
  @Post('connect')
  @Throttle({ default: { limit: 5, ttl: 60000 } })
  async connect(@CurrentUser('tenantId') tenantId: string, @Body() body: unknown) {
    const input = z
      .object({
        token: z
          .string()
          .trim()
          .regex(/^\d{5,16}:[\w-]{30,100}$/),
      })
      .safeParse(body)
    if (!input.success) throw new BadRequestException()
    const { token } = input.data
    const me = z.object({ id: z.int(), username: z.string(), is_bot: z.literal(true) }).parse(await api(token, 'getMe'))
    const id = String(me.id)
    const url = new URL('/api/telegram/webhook/' + id, process.env.CRM_ORIGIN)
    if (url.protocol !== 'https:') throw new BadRequestException()
    return this.db.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id=${tenantId} FOR UPDATE`
        const bot = await tx.telegramBot.findUnique({ where: { id } })
        if (bot && bot.tenantId !== tenantId) throw new ConflictException()
        const secret = bot?.credential ? credentials(bot).secret : randomBytes(32).toString('hex')
        const data = {
          username: me.username,
          credential: encrypt(JSON.stringify({ token, secret }), key({ tenantId, id })),
        }
        if (bot) await tx.telegramBot.update({ where: { id }, data })
        else await tx.telegramBot.create({ data: { id, tenantId, ...data } })
        await api(token, 'setWebhook', {
          url: url.href,
          secret_token: secret,
          allowed_updates: ['message', 'edited_message'],
          max_connections: 4,
          drop_pending_updates: false,
        })
        return { id, username: me.username }
      },
      { timeout: 12000 },
    )
  }
  @Delete(':id')
  async disconnect(@CurrentUser('tenantId') tenantId: string, @Param('id') id: string) {
    const bot = await this.db.telegramBot.findFirst({ where: { tenantId, id, credential: { not: null } } })
    if (!bot) throw new NotFoundException()
    await api(credentials(bot).token, 'deleteWebhook', { drop_pending_updates: false })
    await this.db.telegramBot.updateMany({
      where: { tenantId, id, credential: bot.credential },
      data: { credential: null },
    })
  }
  @Get('inbox')
  @Header('Cache-Control', 'no-store')
  async inbox(@CurrentUser('tenantId') tenantId: string) {
    const rows = await this.db.telegramMessage.findMany({
      where: { bot: { tenantId, credential: { not: null } } },
      include: { bot: true },
      orderBy: [{ sentAt: 'desc' }, { externalId: 'desc' }],
      take: 501,
    })
    return {
      limited: rows.length > 500,
      messages: rows
        .slice(0, 500)
        .reverse()
        .map((row) => {
          const { name, text, kind, filename, quote } = unpack(row)
          return {
            telegram: true,
            contactId: row.contactId,
            id: row.id,
            connectionId: row.botId,
            peer: row.peer,
            line: '@' + row.bot.username,
            name: row.outgoing ? undefined : name,
            text: quote ? '↪ ' + quote + '\n' + text : text,
            kind,
            filename,
            at: row.sentAt.getTime(),
            outgoing: row.outgoing,
            status: row.outgoing ? 'sent' : undefined,
          }
        }),
    }
  }
  private async find(tenantId: string, id: string) {
    const row = await this.db.telegramMessage.findFirst({
      where: { id, bot: { tenantId, credential: { not: null } } },
      include: { bot: true },
    })
    if (!row) throw new NotFoundException()
    return row
  }
  @Post('inbox/:id/reply')
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: maxMediaBytes, files: 1, fields: 2 } }))
  async reply(
    @CurrentUser('tenantId') tenantId: string,
    @Param('id') id: string,
    @Body() body: unknown,
    @UploadedFile() file?: Express.Multer.File,
  ) {
    const { bot, peer } = await this.find(tenantId, id)
    const parsed = z
      .object({
        text: z
          .string()
          .trim()
          .max(file ? 1024 : 4096)
          .default(''),
        voice: z.literal('true').optional(),
      })
      .safeParse(body)
    if (!parsed.success || (!file && !parsed.data.text)) throw new BadRequestException()
    const form = new FormData()
    form.set('chat_id', peer)
    let method = 'sendMessage'
    if (file) {
      const media = await prepareMedia(file, !!parsed.data.voice)
      const type = media.type === 'image' ? 'photo' : media.type
      method = 'send' + type[0].toUpperCase() + type.slice(1)
      form.set(type, new Blob([new Uint8Array(media.buffer)], { type: media.mimetype }), media.name)
      if (parsed.data.text) form.set('caption', parsed.data.text)
    } else form.set('text', parsed.data.text)
    const m = normalize(await api(credentials(bot).token, method, form))
    if (!m || m.peer !== peer) throw new BadGatewayException()
    return this.db.telegramMessage.create({ data: pack(bot, m, true), select: { id: true } })
  }
  @Get('inbox/:id/media')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  async media(@CurrentUser('tenantId') tenantId: string, @Param('id') id: string) {
    const row = await this.find(tenantId, id)
    const { fileId, mime } = unpack(row)
    if (!fileId) throw new NotFoundException()
    const { token } = credentials(row.bot)
    const file = z
      .object({ file_path: z.string().regex(/^[\w/-]+\.\w+$/), file_size: z.int().max(20 * 1024 * 1024) })
      .safeParse(await api(token, 'getFile', { file_id: fileId }))
    if (!file.success) throw new BadGatewayException()
    try {
      const res = await fetch('https://api.telegram.org/file/bot' + token + '/' + file.data.file_path, {
        redirect: 'error',
        signal: AbortSignal.timeout(25000),
      })
      if (!res.ok || Number(res.headers.get('content-length')) !== file.data.file_size) throw new Error()
      const type =
        mime && /^(image\/(jpeg|png|webp)|audio\/(ogg|mpeg|mp4)|video\/mp4)$/.test(mime)
          ? mime
          : 'application/octet-stream'
      return new StreamableFile(Buffer.from(await res.arrayBuffer()), { type, disposition: 'attachment' })
    } catch {
      throw new BadGatewayException()
    }
  }
}
@Module({ controllers: [TelegramController, TelegramWebhook] })
export class TelegramModule {}
