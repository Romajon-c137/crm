// Disposable PostgreSQL only. No external traffic.
const assert = require('node:assert/strict')
const { randomUUID, randomBytes } = require('node:crypto')
const host = process.env.INBOX_QA
assert.match(host, /^\/tmp\/inbox-qa\.\w+$/)
for (const name of [
  'DATABASE_URL',
  'ACCESS_TOKEN_SECRET',
  'REFRESH_TOKEN_SECRET',
  'ACCESS_TOKEN_EXPIRES_IN',
  'REFRESH_TOKEN_EXPIRES_IN',
  'PLATFORM_ADMIN_JWT_SECRET',
  'REDIS_HOST',
  'GOOGLE_CLIENT_ID',
  'GOOGLE_CLIENT_SECRET',
  'GOOGLE_CALLBACK_URL',
  'INTERNAL_ADMIN_TOKEN',
  'WACALLS_API_KEY',
])
  process.env[name] = 'test'
Object.assign(process.env, {
  NODE_ENV: 'test',
  META_APP_SECRET: 'test-meta',
  FRONTEND_URL: 'https://example.invalid',
  REDIS_PORT: '6379',
  PORT: '3001',
  AI_KEY_ENCRYPTION_SECRET: randomBytes(32).toString('base64'),
})
const { PrismaClient } = require('../generated/prisma-client/client')
const { PrismaPg } = require('@prisma/adapter-pg')
const db = new PrismaClient({ adapter: new PrismaPg({ host, user: 'postgres', database: 'postgres', port: 54894 }) })
const { ChatImport } = require('../src/routes/inbox/import')
const service = new ChatImport(db)
const ids = [randomUUID(), randomUUID()]
const sid = randomUUID()
const generation = randomUUID()
const channelId = 'astra:' + generation
const sender = '1555' + require('node:crypto').randomInt(1000000, 9999999)
const chat = '15550222222@s.whatsapp.net'
let offline = false
let photos = 0
const avatarUrl = 'https://pps.whatsapp.net/demo.jpg'
global.fetch = async (url) => {
  if (url.endsWith('/sessions'))
    return Response.json({
      sessions: [{ id: sid, jid: sender + '@s.whatsapp.net', state: 'open', paired: true, recording: false }],
    })
  if (url.endsWith('/contacts/15550222222/picture?preview=true')) {
    photos++
    return offline ? new Response('', {status:503}) : Response.json({url:avatarUrl})
  }
  if (url.includes('/chats?')) return Response.json([{ chat, lid: '123456789012345@lid' }, { chat: '12345@g.us' }])
  assert.ok(url.includes(encodeURIComponent(chat)))
  if (offline && url.endsWith('offset=100')) return new Response('', { status: 503 })
  const start = +new URL(url).searchParams.get('offset')
  return Response.json(
    Array.from({ length: start ? 2 : 100 }, (_, i) => ({
      chat: i < 2 ? chat : '123456789012345@lid',
      id: 'msg' + (start + i),
      fromMe: i % 2 === 0,
      timestamp: 1000000000000 - i,
      text: 'test',
    })).concat(start ? [
      { chat: '999999999@lid', id: 'wrong', fromMe: false, timestamp: 1000000000000 },
      { chat, chatPhone: '15550333333', id: 'foreign', fromMe: false, timestamp: 1000000000000 },
    ] : []),
  )
}
async function run() {
  for (const tenantId of ids) {
    await db.tenant.create({ data: { id: tenantId, name: 'QA', slug: tenantId, status: 'ACTIVE' } })
    await db.role.create({ data: { id: tenantId, tenantId, name: 'ADMIN' } })
    const email = tenantId + '@example.invalid'
    await db.identity.create({ data: { id: tenantId, email, name: 'Test' } })
    await db.user.create({
      data: { tenantId, id: tenantId, name: 'Test', identityId: tenantId, email, roleId: tenantId },
    })
  }
  const [tenantId, other] = ids
  await db.waLine.create({ data: { tenantId, sid, generation, state: 'ready', phone: '+' + sender } })
  await db.workspaceSetting.create({
    data: {
      tenantId,
      section: 'inbox:primary',
      value: { provider: 'astra', channelId, since: Date.now(), cursor: Date.now() },
    },
  })
  await assert.rejects(service.start(other, channelId))
  const target = { scope: 'contact:demo', phone: chat.split('@')[0] }
  await db.contact.create({ data: { tenantId, ownerId: tenantId, phone: '+' + target.phone, name: 'Test' } })
  async function execute(selected) {
    const { job } = await service.start(tenantId, channelId, selected)
    assert.equal((await service.start(tenantId, channelId, selected)).job.id, job.id)
    for (let i = 0; i < 200; i++) {
      await new Promise((r) => setTimeout(r, 25))
      const { job: p } = await service.status(tenantId)
      if (['failed', 'done'].includes(p.phase)) return p
    }
    throw Error('timeout')
  }
  assert.equal((await execute()).added, 0)
  const first = await execute(target)
  assert.equal(first.phase, 'done')
  assert.equal(first.added, 102)
  assert.equal(first.total, 1)
  assert.equal(first.skipped, 2)
  assert.equal(photos, 1)
  const photo = async () => (await db.wazzupInboundDialog.findFirstOrThrow({where:{tenantId,channelId,phone:target.phone}})).avatarUrl
  assert.equal(await photo(),avatarUrl)
  assert.equal((await execute()).added, 0)
  offline = true
  assert.equal((await execute()).phase, 'failed')
  assert.equal(photos, 3)
  assert.equal(await photo(),avatarUrl)
  assert.equal(await db.contact.count({ where: { tenantId } }), 1)
  assert.equal(await db.deal.count({ where: { tenantId } }), 0)
  assert.equal(await db.wazzupMessage.count({ where: { tenantId, receivedAt: new Date(0) } }), 102)
  assert.equal(await db.wazzupMessage.count({ where: { tenantId: other } }), 0)
  assert.equal(await db.workspaceSetting.count({ where: { tenantId, section: { startsWith: 'inbox:import:' } } }), 0)
  offline = false
  await db.wazzupInboundDialog.deleteMany({ where: { tenantId, channelId } })
  const { AstraTransport } = require('../src/routes/inbox/astra')
  await new AstraTransport(db, null).refreshAvatars(tenantId, channelId, sid)
  assert.equal(await photo(), avatarUrl)
  const { withChatPhotos } = require('../src/routes/inbox/avatars')
  const contacts = [{ phone: '+' + target.phone }]
  const channel = { tenantId, channelId }
  assert.equal((await withChatPhotos(db, channel, contacts))[0].avatarUrl, avatarUrl)
  assert.equal((await withChatPhotos(db, { ...channel, tenantId: other }, contacts))[0].avatarUrl, null)
  assert.equal((await withChatPhotos(db, { ...channel, channelId: 'previous' }, contacts))[0].avatarUrl, null)
  console.log('PASS import, pagination, duplicate start, deduplication, isolation, provider failure and cleanup')
}
run()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
