import { recordLiveCall } from './record-live-call'
import {
  Body,
  StreamableFile,
  NotFoundException,
  ServiceUnavailableException,
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Query,
  Headers,
  UseGuards,
  Module,
  UnauthorizedException,
  HttpCode,
  Header,
  ConflictException,
  BadRequestException,
} from '@nestjs/common'
import { RedisService } from 'src/common/services/redis.service'
import { probeKey, isLive } from './health'
import { randomUUID, randomBytes } from 'node:crypto'
import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'
import { PrismaService } from 'src/common/services/prisma.service'
import { CommonModule } from 'src/common/common.module'
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard'
import { RolesGuard } from 'src/common/guards/roles.guard'
import { Roles } from 'src/common/decorators/roles.decorator'
import { CurrentUser } from 'src/common/decorators/current-user.decorator'
import { ROLE } from 'src/common/constants/role.constanst'
import { encrypt, decrypt } from 'src/common/crypto/ai-key-cipher'
import { verifyEvent, verifyPayload } from './protocol'

// The webhook and admin requests share the single API process. No audio is persisted.
type AudioJob = {
  tenantId: string
  id: string
  callId: string
  sent: boolean
  parts: Buffer[]
  finish: (data: Buffer | null) => void
}
const recordings = new Map<string, AudioJob>()
class DialInput extends createZodDto(
  z.object({ requestId: z.uuid(), contactId: z.string().min(1), extension: z.string().regex(/^\d{2,6}$/) }).strict(),
) {}
class ConnectionInput extends createZodDto(z.object({ name: z.string().trim().min(1).max(80) }).strict()) {}
const binding = (tenantId: string, id: string) => 'telephony:' + tenantId + ':' + id

@Controller('telephony')
@UseGuards(JwtAuthGuard, RolesGuard)
class TelephonyAdmin {
  constructor(
    private readonly db: PrismaService,
    private readonly redis: RedisService,
  ) {}
  @Roles(ROLE.ADMIN)
  @Post('connections')
  @Header('Cache-Control', 'no-store')
  async create(@CurrentUser('tenantId') tenantId: string, @Body() body: ConnectionInput) {
    const id = randomUUID()
    const secret = randomBytes(32).toString('hex')
    await this.db.telephonyConnection.create({
      data: { id, tenantId, name: body.name, encryptedKey: encrypt(secret, binding(tenantId, id)) },
    })
    return { id, secret, path: '/telephony/webhook/' + id }
  }
  private async access(tenantId: string, userId: string) {
    if (!userId || !tenantId) throw new UnauthorizedException()
    const [member] = await this.db.$queryRaw<Array<{ full: boolean }>>`
      SELECT (r.name='ADMIN' OR EXISTS (
        SELECT 1 FROM "RolePermission" rp JOIN "Permission" p ON p.id=rp."permissionId"
        WHERE rp."roleId"=r.id AND p.subject='Call' AND p.action='read' AND rp.conditions IS NULL
      )) AS full
      FROM "User" u JOIN "Role" r ON r.id=u."roleId" AND r."tenantId"=u."tenantId"
      WHERE u.id=${userId} AND u."tenantId"=${tenantId} AND u."deletedAt" IS NULL`
    if (!member) throw new UnauthorizedException()
    return member.full
  }

  @Get('connections')
  @Header('Cache-Control', 'no-store')
  async list(@CurrentUser('tenantId') tenantId: string, @CurrentUser('userId') userId: string) {
    const full = await this.access(tenantId, userId)
    const owned = full
      ? null
      : await this.db.$queryRaw<Array<{ connectionId: string }>>`
      SELECT DISTINCT "connectionId" FROM "TelephonyExtension" WHERE "tenantId"=${tenantId} AND "userId"=${userId}`
    const lines = await this.db.telephonyConnection.findMany({
      where: { tenantId, ...(owned ? { enabled: true, id: { in: owned.map((x) => x.connectionId) } } : {}) },
      select: { id: true, name: true, enabled: true },
    })
    return Promise.all(
      lines.map(async (line) => {
        const key = probeKey(tenantId, line.id)
        const seen = Number(await this.redis.get(key + ':seen')) || null
        const verified = Number(await this.redis.get(key + ':verified')) || null
        return {
          ...line,
          seen,
          verified,
          receiving: line.enabled && isLive(seen),
          online: line.enabled && isLive(seen) && isLive(verified),
        }
      }),
    )
  }
  @Get('connections/:id/recording')
  @Header('Cache-Control', 'private, no-store')
  async recording(
    @CurrentUser('tenantId') tenantId: string,
    @Param('id') id: string,
    @Query('callId') callId: string,
    @CurrentUser('userId') userId: string,
  ) {
    if (typeof callId !== 'string' || !/^\d{10}\.\d{1,16}$/.test(callId)) throw new NotFoundException()
    const line = await this.db.telephonyConnection.findUnique({ where: { tenantId, id, enabled: true } })
    const full = await this.access(tenantId, userId)
    const [event] = line
      ? await this.db.$queryRaw<Array<{ ok: number }>>`
      SELECT 1 AS ok FROM "TelephonyEvent" e
      WHERE e."tenantId"=${tenantId} AND e."connectionId"=${id} AND e."callId"=${callId}
      HAVING bool_or(e.phase='ended') AND (${full} OR
        (array_agg(e.extension ORDER BY e.at DESC,e."eventId" DESC))[1] IN (
          SELECT extension FROM "TelephonyExtension" WHERE "tenantId"=${tenantId} AND "connectionId"=${id} AND "userId"=${userId}
        ))`
      : []
    if (!event) throw new NotFoundException()
    if (recordings.size >= 12 || [...recordings.values()].filter((j) => j.id === id).length >= 4)
      throw new ServiceUnavailableException()
    const token = randomUUID()
    const data = await new Promise<Buffer | null>((resolve) => {
      const timer = setTimeout(() => {
        recordings.delete(token)
        resolve(null)
      }, 28000)
      recordings.set(token, {
        tenantId,
        id,
        callId,
        sent: false,
        parts: [],
        finish: (buf) => {
          clearTimeout(timer)
          recordings.delete(token)
          resolve(buf)
        },
      })
    })
    if (!data) throw new NotFoundException()
    return new StreamableFile(data, {
      type: 'audio/mpeg',
      length: data.length,
      disposition: 'inline; filename="call-' + callId + '.mp3"',
    })
  }
  @Roles(ROLE.ADMIN)
  @Get('connections/:id/extensions')
  @Header('Cache-Control', 'no-store')
  async extensions(@CurrentUser('tenantId') tenantId: string, @Param('id') id: string) {
    const line = await this.db.telephonyConnection.findUnique({ where: { tenantId, id, enabled: true } })
    if (!line) throw new BadRequestException()
    const members = await this.db.user.findMany({
      where: { tenantId, deletedAt: null },
      select: { id: true, name: true },
      orderBy: { name: 'asc' },
    })
    const channels = await this.db.$queryRaw<Array<{ extension: string; userId: string | null }>>`
      SELECT x.extension,u.id AS "userId" FROM "TelephonyExtension" x
      LEFT JOIN "User" u ON u."tenantId"=x."tenantId" AND u.id=x."userId" AND u."deletedAt" IS NULL
      WHERE x."tenantId"=${tenantId} AND x."connectionId"=${id} ORDER BY length(x.extension),x.extension`
    return { members, channels }
  }
  @Roles(ROLE.ADMIN)
  @Post('connections/:id/extensions')
  async assign(@CurrentUser('tenantId') tenantId: string, @Param('id') id: string, @Body() body: unknown) {
    const parsed = z
      .object({ extension: z.string().regex(/^[0-9]{2,6}$/), userId: z.string().min(1).nullable() })
      .strict()
      .safeParse(body)
    if (!parsed.success) throw new BadRequestException()
    const { extension, userId } = parsed.data
    const changed = await this.db.$executeRaw`
      UPDATE "TelephonyExtension" SET "userId"=${userId}
      WHERE "tenantId"=${tenantId} AND "connectionId"=${id} AND extension=${extension}
      AND EXISTS (SELECT 1 FROM "TelephonyConnection" WHERE "tenantId"=${tenantId} AND id=${id} AND enabled)
      AND (${userId}::text IS NULL OR EXISTS (SELECT 1 FROM "User" WHERE id=${userId} AND "tenantId"=${tenantId} AND "deletedAt" IS NULL))`
    if (!changed) throw new BadRequestException()
    return { ok: true }
  }
  @Roles(ROLE.ADMIN)
  @Post('connections/:id/check')
  async check(@CurrentUser('tenantId') tenantId: string, @Param('id') id: string) {
    const line = await this.db.telephonyConnection.findUnique({ where: { tenantId, id, enabled: true } })
    if (!line) throw new BadRequestException()
    const key = probeKey(tenantId, id)
    const started = Date.now()
    await this.redis.set(key + ':challenge', randomUUID(), 15)
    return { started }
  }
  @Get('journal')
  @Header('Cache-Control', 'no-store')
  async journal(
    @CurrentUser('tenantId') tenantId: string,
    @Query('from') from: string,
    @Query('until') until: string,
    @Query('page') page: string | undefined,
    @Query('filter') filter = 'all',
    @Query('search') search = '',
    @Query('contactId') contactId = '',
    @CurrentUser('userId') userId: string,
  ) {
    const full = await this.access(tenantId, userId)
    const paged = page !== undefined
    const offset = (Number(page ?? 1) - 1) * 25
    if (
      !Number.isSafeInteger(offset) ||
      offset < 0 ||
      offset > 100000000 ||
      typeof contactId !== 'string' ||
      contactId.length > 128 ||
      typeof search !== 'string' ||
      search.length > 200 ||
      ![
        'all',
        'missed',
        'returned',
        'answered',
        'inbound',
        'outbound',
        'pending',
        'outside',
        'outsidePending',
      ].includes(filter)
    )
      throw new BadRequestException()
    const hours: Record<string, unknown> = {}
    for (const line of await this.db.telephonyConnection.findMany({
      where: { tenantId, enabled: true },
      select: { id: true },
    })) {
      const h = await this.redis.get(probeKey(tenantId, line.id) + ':hours')
      if (h) hours[line.id] = h
    }
    const needle = search.replace(/[+() -]/g, '')
    const start = new Date(from),
      end = new Date(until)
    if (!(start < end)) throw new BadRequestException()
    const rows = await this.db.$queryRaw<
      Array<{
        counts: Record<string, number>
        total: number
        pending: number
        outsidePending: number
        connectionId: string
        started: Date
        callback: null | { connectionId: string; started: string }
      }>
    >`
      WITH raw AS (
        SELECT e."connectionId",e."callId",min(e.at) AS started,
          min(e.at) FILTER(WHERE phase='answered') AS answered,
          max(e.at) FILTER(WHERE phase='ended') AS ended,
          max(e.phone) AS phone,max(direction) AS direction,
          (array_agg(extension ORDER BY e.at DESC,e."eventId" DESC))[1] AS extension,
          max(e."contactId") AS original
        FROM "TelephonyEvent" e WHERE e."tenantId"=${tenantId}
        GROUP BY e."connectionId",e."callId"
        HAVING min(e.at)>=${start}
      ), phones AS (
        SELECT id,regexp_replace(phone,'[^0-9]','','g') AS digits FROM "Contact"
        WHERE "tenantId"=${tenantId} AND "deletedAt" IS NULL AND phone IS NOT NULL
      ), contacts AS (
        SELECT regexp_replace(digits,'^(996|0)([0-9]{9})$',E'\\\\2') AS num,min(id) AS cid FROM phones
        GROUP BY 1 HAVING count(*)=1
      ), calls AS (
        SELECT r."connectionId",r."callId",r.started,r.answered,r.ended,r.phone,r.direction,r.extension,
        c.id AS "contactId",c.name AS client,l.name AS line,u.name AS employee, (${full} OR x."userId"=${userId}) AS visible, n.num,d.id AS "dealId",d.number AS "dealNumber"
        FROM raw r JOIN "TelephonyConnection" l ON l.id=r."connectionId" AND l."tenantId"=${tenantId} AND l.enabled
        CROSS JOIN LATERAL (SELECT regexp_replace(ltrim(r.phone,'+'),'^(996|0)([0-9]{9})$',E'\\\\2') AS num) n
        LEFT JOIN contacts ON contacts.num=n.num
        LEFT JOIN "Contact" c ON c.id=coalesce(r.original,contacts.cid) AND c."tenantId"=${tenantId} AND c."deletedAt" IS NULL
        LEFT JOIN "TelephonyExtension" x ON x."tenantId"=l."tenantId" AND x."connectionId"=l.id AND x.extension=r.extension
        LEFT JOIN "User" u ON u."tenantId"=l."tenantId" AND u.id=x."userId" AND u."deletedAt" IS NULL
        LEFT JOIN LATERAL (SELECT id,number FROM "Deal" WHERE "tenantId"=${tenantId} AND "contactId"=c.id AND "deletedAt" IS NULL
          ORDER BY ("archivedAt" IS NULL) DESC,"updatedAt" DESC,id LIMIT 1) d ON true
      ), successful AS (
        SELECT * FROM calls WHERE direction='outbound' AND answered IS NOT NULL
      ), identified AS (
        SELECT a.*,b.handled,b.callback,
          CASE WHEN h IS NULL THEN NULL
               WHEN exception='false'::jsonb THEN true
               WHEN exception IS NULL AND h ? 'days' AND NOT (h->'days' @> to_jsonb(extract(isodow FROM local_ts)::int)) THEN true
               ELSE extract(hour FROM local_ts) < coalesce(exception->>'start',h->>'start')::int
                 OR extract(hour FROM local_ts) >= coalesce(exception->>'end',h->>'end')::int END AS outside
        FROM calls a
        LEFT JOIN LATERAL (
          SELECT true AS handled, CASE WHEN o.visible THEN (to_jsonb(o)-'num'-'visible') || jsonb_build_object('started',o.started AT TIME ZONE 'UTC','answered',o.answered AT TIME ZONE 'UTC','ended',o.ended AT TIME ZONE 'UTC') END AS callback
          FROM successful o WHERE a.direction='inbound' AND a.answered IS NULL AND a.ended IS NOT NULL
            AND o.num=a.num AND o.started>=a.ended AND o.started>a.started
          ORDER BY o.started,o."connectionId",o."callId" LIMIT 1
        ) b ON true
        CROSS JOIN LATERAL (SELECT ${JSON.stringify(hours)}::jsonb->a."connectionId" AS h) sh
        CROSS JOIN LATERAL (SELECT (a.started AT TIME ZONE 'UTC') AT TIME ZONE (h->>'zone') AS local_ts) localtime_
        CROSS JOIN LATERAL (SELECT h->'exceptions'->to_char(local_ts,'YYYY-MM-DD') AS exception) ex
        WHERE a.visible AND a.started<${end} AND (${contactId}::text='' OR a."contactId"=${contactId})
        AND strpos(lower(regexp_replace(concat_ws('|',a.employee,a.client,a.phone,a.extension,a.line),'[+() -]','','g')),lower(${needle}::text))>0
      ), classified AS (
        SELECT *,CASE WHEN direction='outbound' THEN 'outbound'
          WHEN answered IS NOT NULL OR ended IS NULL THEN 'inbound'
          WHEN handled THEN 'returned'
          WHEN outside THEN 'outside' ELSE 'missed' END AS category
        FROM identified
      ), filtered AS (
        SELECT * FROM classified WHERE CASE ${filter}::text
          WHEN 'answered' THEN answered IS NOT NULL AND ended IS NOT NULL
          WHEN 'pending' THEN category='missed' WHEN 'outsidePending' THEN category='outside'
          WHEN 'all' THEN true ELSE category=${filter} END
      ), totals AS (
        SELECT count(*)::int AS n,
          count(*) FILTER(WHERE category='missed')::int pending,
          count(*) FILTER(WHERE category='outside')::int "outsidePending",
          count(*) FILTER(WHERE category='returned')::int returned,
          count(*) FILTER(WHERE category='inbound')::int inbound,
          count(*) FILTER(WHERE category='outbound')::int outbound,
          count(*) FILTER(WHERE answered IS NOT NULL AND ended IS NOT NULL)::int answered
        FROM classified
      ), stats AS (
        SELECT (SELECT count(*)::int FROM filtered) total, pending,"outsidePending",
          jsonb_build_object('all',n,'missed',pending,'outside',"outsidePending",'returned',returned,
            'inbound',inbound,'outbound',outbound,'answered',answered) counts FROM totals
      )
      SELECT p.*,stats.* FROM stats LEFT JOIN (
        SELECT * FROM filtered ORDER BY started DESC,"connectionId","callId" LIMIT ${paged ? 25 : 2001} OFFSET ${offset}
      ) p ON true ORDER BY started DESC,"connectionId","callId"`
    const items = rows.filter((r) => r.connectionId)
    return paged
      ? {
          items,
          counts: rows[0]?.counts,
          total: rows[0]?.total ?? 0,
          pending: rows[0]?.pending ?? 0,
          outsidePending: rows[0]?.outsidePending ?? 0,
        }
      : items
  }
  @Roles(ROLE.ADMIN)
  @Delete('connections/:id')
  disable(@CurrentUser('tenantId') tenantId: string, @Param('id') id: string) {
    return this.db.telephonyConnection.updateMany({
      where: { tenantId, id },
      data: { enabled: false, name: 'disabled-' + id },
    })
  }
  @Roles(ROLE.ADMIN)
  @Post('connections/:id/calls')
  async dial(
    @CurrentUser('tenantId') tenantId: string,
    @CurrentUser('userId') userId: string,
    @Param('id') connectionId: string,
    @Body() body: DialInput,
  ) {
    const contact = await this.db.contact.findFirst({
      where: { tenantId, id: body.contactId, deletedAt: null },
      select: { phone: true },
    })
    const phone = contact?.phone?.replace(/[ ()+-]/g, '')
    if (
      !phone ||
      !/^\d{7,15}$/.test(phone) ||
      !(await this.db.telephonyConnection.findFirst({ where: { tenantId, id: connectionId, enabled: true } }))
    )
      throw new BadRequestException()
    const identity = { tenantId, connectionId, id: body.requestId }
    const command = await this.db.telephonyCommand.upsert({
      where: { tenantId_connectionId_id: identity },
      update: {},
      create: { ...identity, phone, userId, contactId: body.contactId, extension: body.extension },
    })
    if (command.userId !== userId || command.contactId !== body.contactId || command.extension !== body.extension)
      throw new ConflictException()
    return { id: command.id, status: command.status }
  }
  @Roles(ROLE.ADMIN)
  @Get('connections/:id/calls')
  calls(@CurrentUser('tenantId') tenantId: string, @Param('id') connectionId: string) {
    return this.db.telephonyCommand.findMany({
      where: { tenantId, connectionId },
      orderBy: { createdAt: 'desc' },
      take: 100,
    })
  }
  @Roles(ROLE.ADMIN)
  @Get('events')
  events(@CurrentUser('tenantId') tenantId: string) {
    return this.db.telephonyEvent.findMany({ where: { tenantId }, orderBy: { at: 'desc' }, take: 100 })
  }
}

@Controller('telephony/webhook')
export class TelephonyWebhook {
  constructor(
    private readonly db: PrismaService,
    private readonly redis: RedisService,
  ) {}
  @Post(':id/history')
  @HttpCode(200)
  async history(
    @Param('id') id: string,
    @Headers('x-pbx-time') time: string,
    @Headers('x-pbx-signature') signature: string,
    @Body('payload') raw: unknown,
  ) {
    const line = await this.db.telephonyConnection.findUnique({
      where: { id, enabled: true, tenant: { status: 'ACTIVE' } },
    })
    if (!line) throw new UnauthorizedException()
    const { tenantId } = line
    const data = verifyPayload(
      id,
      decrypt(line.encryptedKey, binding(tenantId, id)),
      time,
      signature,
      raw,
      undefined,
      48000,
    )
    const stamp = z
      .number()
      .int()
      .min(0)
      .max(Math.floor(Date.now() / 1000) + 300)
    const batch = z
      .array(
        z
          .object({
            callId: z.string().regex(/^[0-9]{10}\.[0-9]{1,16}$/),
            direction: z.enum(['inbound', 'outbound']),
            phone: z.string().regex(/^\+?[0-9]{7,15}$/),
            extension: z
              .string()
              .regex(/^\d{2,6}$/)
              .nullable(),
            started: stamp,
            answered: stamp.nullable(),
            ended: stamp,
          })
          .strict()
          .refine(
            (c) => c.started <= c.ended && (c.answered === null || (c.started <= c.answered && c.answered <= c.ended)),
          ),
      )
      .min(1)
      .max(100)
      .safeParse(data)
    if (!batch.success) throw new BadRequestException()
    const events = batch.data.flatMap(({ started, answered, ended, ...call }) =>
      Object.entries({ ringing: started, answered, ended }).flatMap(([phase, at]) =>
        at === null
          ? []
          : [
              {
                ...call,
                tenantId,
                connectionId: id,
                eventId: call.callId + ':' + phase,
                phase,
                at: new Date(at * 1000),
              },
            ],
      ),
    )
    const result = await this.db.telephonyEvent.createMany({ data: events, skipDuplicates: true })
    if (result.count) await this.redis.publish('telephony:changed', tenantId).catch(() => undefined)
    return { received: batch.data.length, inserted: result.count }
  }
  @Post(':id/commands')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async poll(
    @Param('id') id: string,
    @Headers('x-pbx-time') time: string,
    @Headers('x-pbx-signature') signature: string,
    @Body('payload') raw: unknown,
  ) {
    const line = await this.db.telephonyConnection.findUnique({
      where: { id, enabled: true, tenant: { status: 'ACTIVE' } },
    })
    if (!line) throw new UnauthorizedException()
    const { tenantId } = line
    const payload = verifyPayload(
      id,
      decrypt(line.encryptedKey, binding(tenantId, id)),
      time,
      signature,
      raw,
      undefined,
      16384,
    )
    const input = z
      .object({
        nonce: z.uuid(),
        hours: z
          .object({
            zone: z.string().refine((v) => {
              try {
                new Intl.DateTimeFormat('en', { timeZone: v })
                return true
              } catch {
                return false
              }
            }),
            days: z.array(z.number().int().min(1).max(7)).max(7).optional(),
            exceptions: z
              .record(
                z.iso.date(),
                z.union([
                  z.boolean(),
                  z
                    .object({
                      start: z.number().int().min(0).max(23),
                      end: z.number().int().min(1).max(24),
                    })
                    .refine((h) => h.start < h.end),
                ]),
              )
              .optional(),
            start: z.number().int().min(0).max(23),
            end: z.number().int().min(1).max(24),
          })
          .refine((h) => h.start < h.end)
          .nullable()
          .optional(),
        extensions: z
          .array(z.string().regex(/^[0-9]{2,6}$/))
          .max(200)
          .optional(),
        ack: z.object({ id: z.uuid(), status: z.enum(['submitted', 'failed']) }).optional(),
      })
      .strict()
      .safeParse(payload)
    if (!input.success) throw new BadRequestException()
    const { ack, nonce } = input.data
    if (input.data.hours !== undefined) await this.redis.set(probeKey(tenantId, id) + ':hours', input.data.hours)
    if (input.data.extensions) {
      const list = JSON.stringify(input.data.extensions)
      await this.db.$transaction([
        this.db.$executeRaw`DELETE FROM "TelephonyExtension" WHERE "tenantId"=${tenantId} AND "connectionId"=${id}
          AND extension NOT IN (SELECT jsonb_array_elements_text(${list}::jsonb))`,
        this.db.$executeRaw`INSERT INTO "TelephonyExtension" ("tenantId","connectionId",extension)
          SELECT ${tenantId},${id},jsonb_array_elements_text(${list}::jsonb) ON CONFLICT DO NOTHING`,
      ])
    }
    if (ack)
      await this.db.telephonyCommand.updateMany({
        where: { tenantId, connectionId: id, id: ack.id, status: 'queued' },
        data: { status: ack.status },
      })
    await this.db.telephonyCommand.updateMany({
      where: { tenantId, connectionId: id, status: 'queued', createdAt: { lt: new Date(Date.now() - 60000) } },
      data: { status: 'expired' },
    })
    const command = await this.db.telephonyCommand.findFirst({
      where: {
        tenantId,
        connectionId: id,
        status: 'queued',
        user: { deletedAt: null, role: { name: ROLE.ADMIN } },
        contact: { deletedAt: null },
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true, extension: true, phone: true },
    })
    const key = probeKey(tenantId, id)
    await this.redis.set(key + ':seen', Date.now(), 86400)
    const challengeKey = key + ':challenge'
    const verified = Number(await this.redis.get(key + ':verified'))
    if (!verified || Date.now() - verified >= 10000)
      await this.redis.getClient().set(challengeKey, JSON.stringify(randomUUID()), 'EX', 15, 'NX')
    const challenge: unknown = await this.redis.get(challengeKey)
    const next = [...recordings].find(([, j]) => j.id === id && j.tenantId === tenantId && !j.sent)
    if (next) next[1].sent = true
    return { nonce, command, challenge, recording: next ? { token: next[0], callId: next[1].callId } : null }
  }
  @Post(':id/recording')
  @HttpCode(200)
  async audio(
    @Param('id') id: string,
    @Headers('x-pbx-time') time: string,
    @Headers('x-pbx-signature') signature: string,
    @Body('payload') raw: unknown,
  ) {
    const line = await this.db.telephonyConnection.findUnique({
      where: { id, enabled: true, tenant: { status: 'ACTIVE' } },
    })
    if (!line) throw new UnauthorizedException()
    const payload = verifyPayload(
      id,
      decrypt(line.encryptedKey, binding(line.tenantId, id)),
      time,
      signature,
      raw,
      undefined,
      530000,
    )
    const result = z
      .object({
        token: z.uuid(),
        part: z.number().int().min(0).max(31),
        last: z.boolean(),
        audio: z
          .string()
          .max(524288)
          .regex(/^[A-Za-z0-9+/]*={0,2}$/),
      })
      .strict()
      .safeParse(payload)
    if (!result.success) throw new BadRequestException()
    const { token, part, last, audio } = result.data
    const job = recordings.get(token)
    if (!job || job.id !== id || job.tenantId !== line.tenantId || !job.sent || part !== job.parts.length)
      throw new NotFoundException()
    if (!audio) job.finish(null)
    else {
      job.parts.push(Buffer.from(audio, 'base64'))
      if (last) job.finish(Buffer.concat(job.parts))
    }
    return { ok: true }
  }
  @Post(':id/probe')
  @HttpCode(200)
  async proof(
    @Param('id') id: string,
    @Headers('x-pbx-time') time: string,
    @Headers('x-pbx-signature') signature: string,
    @Body('payload') raw: unknown,
  ) {
    const line = await this.db.telephonyConnection.findUnique({
      where: { id, enabled: true, tenant: { status: 'ACTIVE' } },
    })
    if (!line) throw new UnauthorizedException()
    const payload = verifyPayload(id, decrypt(line.encryptedKey, binding(line.tenantId, id)), time, signature, raw)
    const result = z
      .object({ challenge: z.uuid(), ami: z.literal(true) })
      .strict()
      .safeParse(payload)
    if (!result.success) throw new BadRequestException()
    const key = probeKey(line.tenantId, id)
    const ok = await this.redis
      .getClient()
      .eval(
        "if redis.call('get',KEYS[1])==ARGV[1] then redis.call('del',KEYS[1]);redis.call('set',KEYS[2],ARGV[2],'EX',86400);return 1 end return 0",
        2,
        key + ':challenge',
        key + ':verified',
        JSON.stringify(result.data.challenge),
        Date.now(),
      )
    if (!ok) throw new ConflictException()
    return { ok: true }
  }
  @Post(':id')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async receive(
    @Param('id') id: string,
    @Headers('x-pbx-time') time: string,
    @Headers('x-pbx-signature') signature: string,
    @Body('payload') raw: unknown,
  ) {
    const line = await this.db.telephonyConnection.findUnique({
      where: { id, enabled: true, tenant: { status: 'ACTIVE' } },
    })
    if (!line) throw new UnauthorizedException()
    const { tenantId } = line
    const event = verifyEvent(id, decrypt(line.encryptedKey, binding(tenantId, id)), time, signature, raw)
    const contact = await this.db.$transaction(tx=>recordLiveCall(tx, tenantId, id, event))
    await this.redis.publish('telephony:changed', tenantId).catch(() => undefined)
    return { eventId: event.eventId, contact }
  }
}
@Module({ imports: [CommonModule], controllers: [TelephonyAdmin, TelephonyWebhook] })
export class TelephonyModule {}
