import { BadGatewayException, BadRequestException, Injectable } from '@nestjs/common'
import { createHash, randomBytes } from 'crypto'
import { z } from 'zod'
import env from 'src/common/config'
import { decrypt, encrypt } from 'src/common/crypto/ai-key-cipher'
import { PrismaService } from 'src/common/services/prisma.service'
import { RedisService } from 'src/common/services/redis.service'
import { AccessTokenPayload } from 'src/common/types/jwt.type'

const base = 'https://tech.wazzup24.com/v2/'
const tokenResponse = z.object({
  data: z.object({
    access_token: z.string().min(1),
    refresh_token: z.string().min(1),
    expires_in: z.number().positive(),
  }),
})
const stateSchema = z.object({ verifier: z.string(), locale: z.enum(['ru', 'en']) })
type User = Pick<AccessTokenPayload, 'tenantId' | 'userId'>
type Grant = { encryptedKey: string; oauthRefresh: string; oauthExpiresAt: Date }

export async function partnerRequest<T>(
  token: string,
  path: string,
  schema: z.ZodType<T>,
  method = 'GET',
  body?: object,
) {
  try {
    const response = await fetch(new URL(path, base), {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
    if (response.ok) return schema.parse(await response.json())
  } catch {
    // Keep credentials and upstream payloads out of error responses.
  }
  throw new BadGatewayException('Wazzup Partner API request failed')
}

@Injectable()
export class WazzupOAuthService {
  constructor(
    private readonly redis: RedisService,
    private readonly prisma: PrismaService,
  ) {}

  get enabled() {
    return Boolean(env.WAZZUP_CLIENT_ID && env.WAZZUP_PARTNER_EMAIL && env.WAZZUP_PARTNER_PASSWORD)
  }

  private get redirectUri() {
    return new URL('/api/wazzup/oauth/callback', env.FRONTEND_URL).href
  }

  private pendingKey(user: User) {
    return `wazzup:pending:${user.tenantId}:${user.userId}`
  }

  async start(user: User, locale: 'ru' | 'en') {
    if (!this.enabled) throw new BadRequestException('Wazzup OAuth is not configured')
    const state = randomBytes(32).toString('base64url')
    const verifier = randomBytes(32).toString('base64url')
    await this.redis.set(
      `wazzup:state:${user.tenantId}:${user.userId}:${state}`,
      { verifier, locale },
      600,
    )
    const url = new URL('oauth/authorize', base)
    url.search = new URLSearchParams({
      response_type: 'code',
      client_id: env.WAZZUP_CLIENT_ID,
      redirect_uri: this.redirectUri,
      scope: 'transport,crm',
      state,
      code_challenge: createHash('sha256').update(verifier).digest('base64url'),
      code_challenge_method: 'S256',
    }).toString()
    return { url: url.href }
  }

  async complete(user: User, state: unknown, code: unknown) {
    let locale: 'ru' | 'en' = 'ru'
    let status = 'error'
    try {
      if (typeof state !== 'string' || !/^[\w-]{43}$/.test(state)) throw new Error()
      const key = `wazzup:state:${user.tenantId}:${user.userId}:${state}`
      const raw = await this.redis.getClient().call('GETDEL', key)
      if (typeof raw !== 'string') throw new Error()
      const session = stateSchema.parse(JSON.parse(raw))
      locale = session.locale
      if (typeof code !== 'string' || !code || code.length > 4096) throw new Error()
      const grant = await this.exchange(user.tenantId, {
        grant_type: 'authorization_code',
        authorize_code_data: {
          code,
          redirect_uri: this.redirectUri,
          client_id: env.WAZZUP_CLIENT_ID,
          code_verifier: session.verifier,
        },
      })
      await this.redis.set(this.pendingKey(user), grant, 900)
      status = 'connected'
    } catch {
      // Redirect with a fixed result and omit OAuth parameters.
    }
    return new URL(`/${locale}/settings?tab=channels&wazzup=${status}`, env.FRONTEND_URL).href
  }

  async pending(user: User) {
    const value = await this.redis.get(this.pendingKey(user))
    const grant = z
      .object({
        encryptedKey: z.string(),
        oauthRefresh: z.string(),
        oauthExpiresAt: z.coerce.date(),
      })
      .safeParse(value)
    if (!grant.success || grant.data.oauthExpiresAt.getTime() <= Date.now()) {
      throw new BadRequestException('Wazzup authorization expired')
    }
    return grant.data
  }

  async clearPending(user: User) {
    await this.redis.delete(this.pendingKey(user))
  }

  async channels(token: string) {
    const { data } = await partnerRequest(
      token,
      'channels',
      z.object({
        data: z.array(
          z.object({
            channel_id: z.string().uuid(),
            transport: z.string(),
            state: z.string(),
            phone: z.string().nullish(),
          }),
        ),
      }),
    )
    return data
      .filter(({ transport, state }) => ['whatsapp', 'wapi'].includes(transport) && state === 'active')
      .map(({ channel_id, phone }) => ({ channelId: channel_id, plainId: phone }))
  }

  async accessToken(tenantId: string, connection: { encryptedKey: string; oauthExpiresAt?: Date | null }) {
    if (!connection.oauthExpiresAt || connection.oauthExpiresAt.getTime() > Date.now() + 60_000) {
      return decrypt(connection.encryptedKey, `wazzup:${tenantId}`)
    }
    return this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT "tenantId" FROM "TenantWazzupConnection" WHERE "tenantId" = ${tenantId} FOR UPDATE`
        const current = await tx.tenantWazzupConnection.findUnique({ where: { tenantId } })
        if (!current?.oauthRefresh || !current.oauthExpiresAt)
          throw new BadRequestException('Wazzup connection changed')
        if (current.oauthExpiresAt.getTime() > Date.now() + 60_000) {
          return decrypt(current.encryptedKey, `wazzup:${tenantId}`)
        }
        const grant = await this.exchange(tenantId, {
          grant_type: 'refresh_token',
          refresh_token_data: {
            refresh_token: decrypt(current.oauthRefresh, `wazzup-refresh:${tenantId}`),
            client_id: env.WAZZUP_CLIENT_ID,
          },
        })
        await tx.tenantWazzupConnection.update({ where: { tenantId }, data: grant })
        return decrypt(grant.encryptedKey, `wazzup:${tenantId}`)
      },
      { timeout: 12000 },
    )
  }

  private async exchange(tenantId: string, body: object): Promise<Grant> {
    if (!this.enabled) throw new BadRequestException('Wazzup OAuth is not configured')
    try {
      const basic = Buffer.from(`${env.WAZZUP_PARTNER_EMAIL}:${env.WAZZUP_PARTNER_PASSWORD}`).toString('base64')
      const response = await fetch(new URL('oauth/token', base), {
        method: 'POST',
        headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(5000),
      })
      if (response.ok) {
        const { data } = tokenResponse.parse(await response.json())
        return {
          encryptedKey: encrypt(data.access_token, `wazzup:${tenantId}`),
          oauthRefresh: encrypt(data.refresh_token, `wazzup-refresh:${tenantId}`),
          oauthExpiresAt: new Date(Date.now() + data.expires_in * 1000),
        }
      }
    } catch {
      // Keep the exchange failure independent of credentials and provider responses.
    }
    throw new BadGatewayException('Unable to authorize Wazzup')
  }
}
