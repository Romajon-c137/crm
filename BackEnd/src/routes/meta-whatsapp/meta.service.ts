import { AsyncLocalStorage } from 'node:async_hooks'
import { templates } from './templates'
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common'
import { randomBytes } from 'node:crypto'
import { z } from 'zod'
import env from 'src/common/config'
import { encrypt } from 'src/common/crypto/ai-key-cipher'
import { PrismaService } from 'src/common/services/prisma.service'
import { RedisService } from 'src/common/services/redis.service'
import type { AccessTokenPayload } from 'src/common/types/jwt.type'

type Admin = Pick<AccessTokenPayload, 'tenantId' | 'userId' | 'sid'>
const id = z.string().regex(/^\d{1,32}$/)
export const signup = z
  .object({
    expectedPhone: z
      .string()
      .regex(/^[1-9][0-9]{7,14}$/)
      .optional(),
    coexistence: z.boolean().optional(),
    pin: z
      .string()
      .regex(/^\d{6}$/)
      .optional(),
    state: z.string().regex(/^[a-f0-9]{64}$/),
    code: z.string().trim().min(1).max(8192),
    phoneNumberId: id,
    wabaId: id,
  })
  .strict()
const phone = z.object({
  id,
  display_phone_number: z.string().min(1),
  verified_name: z.string().nullish(),
  is_on_biz_app: z.boolean().optional(),
  platform_type: z.string().optional(),
  status: z.string(),
  code_verification_status: z.string().optional(),
})
const page = z.object({
  data: z.array(phone),
  paging: z
    .object({ next: z.string().optional(), cursors: z.object({ after: z.string().optional() }).optional() })
    .optional(),
})
function config() {
  const appId = env.META_APP_ID,
    configId = env.META_CONFIG_ID
  if (
    !appId ||
    !configId ||
    !id.safeParse(appId).success ||
    !id.safeParse(configId).success ||
    !env.META_APP_SECRET?.trim()
  )
    return null
  return { appId, configId }
}
const deadline = new AsyncLocalStorage<number>()
export async function graph<T extends z.ZodType>(
  path: string,
  schema: T,
  token?: string,
  body?: URLSearchParams | string | FormData,
): Promise<z.output<T>> {
  const stage = { access_token: 'AUTH', phone_numbers: 'PHONE', register: 'REGISTER', subscribed_apps: 'SUBSCRIBE' }[
    path.split('?')[0].split('/').pop()
  ]
  const ms = stage ? Math.max(1, (deadline.getStore() ?? Date.now() + 120000) - Date.now()) : 8000

  function failure(kind, http = 0, code = 0, sub = 0) {
    if (path.endsWith('/messages') && code === 131005)
      return new BadGatewayException({ code: 'META_SEND_DENIED', message: 'Meta denied sending (131005)' })
    const tag = stage ? ['WA', stage, kind, http, code, sub].join('_') : 'META_GRAPH_FAILED'

    return new BadGatewayException(tag)
  }
  try {
    const result = await fetch('https://graph.facebook.com/v25.0/' + path, {
      method: body ? 'POST' : 'GET',
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(ms),
      headers: token
        ? {
            ...(typeof body === 'string' ? { 'Content-Type': 'application/json' } : {}),
            Authorization: 'Bearer ' + token,
          }
        : {},
    })
    const data = await result.json().catch((err) => {
      if ((err as Error).name === 'TimeoutError' || (err as Error).name === 'AbortError') throw err
      return null
    })
    if (!result.ok)
      throw failure('HTTP', result.status, Number(data?.error?.code) || 0, Number(data?.error?.error_subcode) || 0)
    const parsed = schema.safeParse(data)
    if (!parsed.success) throw failure('FORMAT', result.status)
    return parsed.data
  } catch (err: unknown) {
    if (err instanceof BadGatewayException) throw err
    throw failure(['TimeoutError', 'AbortError'].includes((err as Error).name) ? 'TIMEOUT' : 'NETWORK')
  }
}
function key(u: Admin, state: string) {
  return ['meta-signup', u.tenantId, u.userId, u.sid ?? '', state].join(':')
}
@Injectable()
export class MetaService {
  constructor(
    private readonly db: PrismaService,
    private readonly redis: RedisService,
  ) {}
  async settings(u: Admin) {
    const connections = await this.db.metaWhatsappConnection.findMany({
      where: { tenantId: u.tenantId },
      select: { id: true, phoneNumberId: true, wabaId: true, displayPhone: true, verifiedName: true },
      orderBy: { createdAt: 'asc' },
    })
    return { ...(config() ?? { appId: null, configId: null }), connections }
  }
  async session(u: Admin) {
    if (!config()) throw new ServiceUnavailableException()
    const state = randomBytes(32).toString('hex')
    await this.redis.set(key(u, state), true, 2100)
    return { state }
  }
  private async findPhone(token: string, wabaId: string, phoneNumberId: string) {
    const params = new URLSearchParams({
      fields: 'id,display_phone_number,verified_name,status,code_verification_status,is_on_biz_app,platform_type',
      limit: '100',
    })
    for (let i = 0; i < 20; i++) {
      const result = await graph(wabaId + '/phone_numbers?' + params.toString(), page, token)
      const selected = result.data.find((p) => p.id === phoneNumberId)
      if (
        selected?.status === 'CONNECTED' ||
        (selected?.status === 'PENDING' && selected.code_verification_status === 'VERIFIED')
      )
        return selected
      const after = result.paging?.cursors?.after
      if (selected || !result.paging?.next || !after) break
      params.set('after', after)
    }
    throw new BadRequestException('META_NUMBER_UNAVAILABLE')
  }
  templates(u: Admin, data: Parameters<typeof templates>[2]) {
    return templates(this.db, u.tenantId, data)
  }
  async connect(u: Admin, data: z.infer<typeof signup>) {
    return deadline.run(Date.now() + 120000, () => this.connectWithinDeadline(u, data))
  }
  private async connectWithinDeadline(u: Admin, data: z.infer<typeof signup>) {
    const cfg = config()
    if (!cfg) throw new ServiceUnavailableException()
    const { state, code, wabaId, phoneNumberId } = data
    if (!(await this.redis.getClient().call('GETDEL', key(u, state)))) throw new ForbiddenException()
    // A lost response must not cause a second registration of a saved line.
    const linked = () => this.db.metaWhatsappConnection.findFirst({
      where: { tenantId: u.tenantId, phoneNumberId, wabaId },
      select: { id: true },
    })
    const existing = await linked()
    const grant = await graph(
      'oauth/access_token',
      z.object({ access_token: z.string().min(1) }),
      undefined,
      new URLSearchParams({ client_id: cfg.appId, client_secret: env.META_APP_SECRET, code }),
    )
    const token = grant.access_token
    const selected = await this.findPhone(token, wabaId, phoneNumberId)
    if (data.expectedPhone && selected.display_phone_number.replace(/[^0-9]/g, '') !== data.expectedPhone)
      throw new BadRequestException('META_PHONE_MISMATCH')
    if (
      data.coexistence &&
      (!selected.is_on_biz_app || selected.platform_type !== 'CLOUD_API' || selected.status !== 'CONNECTED')
    )
      throw new BadRequestException('META_NUMBER_UNAVAILABLE')
    const tenantId = u.tenantId
    const encryptedToken = encrypt(token, 'meta:' + tenantId + ':' + phoneNumberId)
    try {
      await this.db.$transaction(
        async (tx) => {
          const details = {
            displayPhone: selected.display_phone_number,
            verifiedName: selected.verified_name,
            encryptedToken,
          }
          if (existing) {
            if (selected.status !== 'CONNECTED') throw new BadRequestException('META_NUMBER_UNAVAILABLE')
            await tx.metaWhatsappConnection.update({
              where: { tenantId_id: { tenantId, id: existing.id } },
              data: details,
            })
          } else {
            await tx.metaWhatsappConnection.create({
              data: { tenantId, wabaId, phoneNumberId, ...details },
            })
          }
          if (selected.status === 'PENDING') {
            if (selected.is_on_biz_app) throw new BadRequestException('META_NUMBER_UNAVAILABLE')
            if (!data.pin) throw new BadRequestException('META_PIN_REQUIRED')
            await graph(
              phoneNumberId + '/register',
              z.object({ success: z.literal(true) }),
              token,
              JSON.stringify({ messaging_product: 'whatsapp', pin: data.pin }),
            )
          }
          await graph(wabaId + '/subscribed_apps', z.object({ success: z.literal(true) }), token, new URLSearchParams())
        },
        { timeout: 125000 },
      )
    } catch (error) {
      if ((error as { code?: string })?.code === 'P2028') throw new BadGatewayException('WA_SAVE_TIMEOUT_0_0_0')
      if (error?.code === 'P2002') {
        if (await linked()) return { ok: true }
        throw new ConflictException('META_ALREADY_LINKED')
      }
      throw error
    }
    return { ok: true }
  }
  async disconnect(u: Admin, id: string) {
    const result = await this.db.metaWhatsappConnection.deleteMany({ where: { id, tenantId: u.tenantId } })
    if (!result.count) throw new NotFoundException()
    return { ok: true }
  }
}
