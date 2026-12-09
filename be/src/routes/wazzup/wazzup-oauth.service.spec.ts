import { createHash } from 'crypto'
import env from 'src/common/config'
import { decrypt } from 'src/common/crypto/ai-key-cipher'
import { WazzupOAuthService } from './wazzup-oauth.service'

describe('Wazzup OAuth', () => {
  const user = { tenantId: 'workspace', userId: 'admin' }
  const values = new Map<string, string>()
  const redis = {
    set: jest.fn((key: string, value: unknown) => {
      values.set(key, JSON.stringify(value))
      return Promise.resolve()
    }),
    get: jest.fn((key: string) => Promise.resolve(JSON.parse(values.get(key) ?? 'null'))),
    getClient: () => ({
      call: (_command: string, key: string) => {
        const value = values.get(key)
        values.delete(key)
        return Promise.resolve(value)
      },
    }),
  }
  const original = {
    WAZZUP_CLIENT_ID: env.WAZZUP_CLIENT_ID,
    WAZZUP_PARTNER_EMAIL: env.WAZZUP_PARTNER_EMAIL,
    WAZZUP_PARTNER_PASSWORD: env.WAZZUP_PARTNER_PASSWORD,
  }
  const service = new WazzupOAuthService(redis as never, {} as never)
  let fetchMock: jest.SpyInstance<ReturnType<typeof fetch>, Parameters<typeof fetch>>

  beforeEach(() => {
    values.clear()
    Object.assign(env, {
      WAZZUP_CLIENT_ID: 'partner-id',
      WAZZUP_PARTNER_EMAIL: 'partner@example.com',
      WAZZUP_PARTNER_PASSWORD: 'test-password',
    })
    fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue(
      Response.json({
        data: { access_token: 'access', refresh_token: 'refresh', expires_in: 3600 },
      }),
    )
  })

  afterEach(() => {
    Object.assign(env, original)
    fetchMock.mockRestore()
  })

  it('binds a one-use OAuth state to the initiating administrator and workspace', async () => {
    const { url } = await service.start(user, 'en')
    const authorize = new URL(url)
    const state = authorize.searchParams.get('state')
    expect(authorize.pathname).toBe('/v2/oauth/authorize')
    expect(await service.complete({ ...user, tenantId: 'other' }, state, 'code')).toContain('wazzup=error')
    expect(await service.complete({ ...user, userId: 'other' }, state, 'code')).toContain('wazzup=error')
    expect(fetchMock).not.toHaveBeenCalled()
    expect(await service.complete(user, state, 'code')).toContain('/en/settings?tab=channels&wazzup=connected')
    expect(await service.complete(user, state, 'code')).toContain('wazzup=error')
    expect(fetchMock).toHaveBeenCalledTimes(1)

    const body = fetchMock.mock.calls[0][1]?.body
    if (typeof body !== 'string') throw new Error('Expected a JSON token request')
    const { authorize_code_data: grant } = JSON.parse(body) as {
      authorize_code_data: { redirect_uri: string; code_verifier: string }
    }
    expect(grant.redirect_uri).toBe(authorize.searchParams.get('redirect_uri'))
    expect(createHash('sha256').update(grant.code_verifier).digest('base64url')).toBe(
      authorize.searchParams.get('code_challenge'),
    )
    const pending = await service.pending(user)
    expect(pending.encryptedKey).not.toContain('access')
    expect(decrypt(pending.encryptedKey, 'wazzup:workspace')).toBe('access')
    expect(decrypt(pending.oauthRefresh, 'wazzup-refresh:workspace')).toBe('refresh')
  })
})
