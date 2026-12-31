// Disposable PostgreSQL only. No external traffic.
const assert = require('node:assert/strict')
const { randomUUID, randomBytes, createHmac } = require('node:crypto')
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
const queue = require.resolve('../src/routes/ai/ai.queue')
require.cache[queue] = { exports: { aiQueue: {} } }
const { AstraTransport, normalize } = require('../src/routes/inbox/astra')
const { InboxStore } = require('../src/routes/inbox/store')
const { InboxController } = require('../src/routes/inbox/controller')
const { InboxRouter } = require('../src/routes/inbox/router')
const { current } = require('../src/routes/inbox/channel')
const { EventEmitter2 } = require('@nestjs/event-emitter')
const { WazzupIntakeService } = require('../src/routes/wazzup/wazzup-intake.service')
const events = new EventEmitter2(),
  store = new InboxStore(db, events),
  adapter = new AstraTransport(db, store)
const wz = new WazzupIntakeService(db, events)
const { HybridInbox } = require('../src/routes/inbox/hybrid')
const { MetaInbox } = require('../src/routes/meta-whatsapp/inbox')
const { MetaWebhook } = require('../src/routes/meta-whatsapp/webhook')
const { encrypt } = require('../src/common/crypto/ai-key-cipher')
const meta = new MetaInbox(db)
const webhook = new MetaWebhook(db, store, events)
const hybrid = new HybridInbox(db, meta, store)
const router = new InboxRouter(db, {}, adapter, hybrid)
const ui = new InboxController(db, null, null, router, events)
const ids = ['company1', 'company2'],
  sid = 'demo',
  generation = randomUUID(),
  channelId = 'astra:' + generation
let hook,
  offline = false,
  history = [],
  request
let graphBody,
  graphDown = false,
  coexist = true,
  astraCount = 0
function wamid(id) {
  return (
    'wamid.' +
    Buffer.concat([
      Buffer.from([28, 24, phone.length]),
      Buffer.from(phone),
      Buffer.from([21, 2, 0, 18, 24, id.length]),
      Buffer.from(id),
      Buffer.from([0]),
    ]).toString('base64')
  )
}
global.fetch = async (url, init) => {
  if (url.startsWith('https://graph.facebook.com/')) {
    if (graphDown === 'denied') return Response.json({ error: { code: 131005 } }, { status: 403 })
    if (graphDown) throw new Error('offline')
    if (url.includes('/123?'))
      return Response.json({
        status: 'CONNECTED',
        display_phone_number: '+1 555 011 1111',
        is_on_biz_app: coexist,
        platform_type: 'CLOUD_API',
      })
    if (url.endsWith('/media')) return Response.json({ id: '111' })
    assert.ok(url.endsWith('/messages'))
    graphBody = JSON.parse(init.body)
    return Response.json({ messages: [{ id: wamid(graphBody.type === 'text' ? 'HYBRID' : 'MEDIA') }] })
  }
  assert.ok(url.startsWith('http://127.0.0.1:18080/'))
  if (url.endsWith('/sessions'))
    return Response.json({
      sessions: [
        {
          id: sid,
          jid: '15550111111@s.whatsapp.net',
          state: offline ? 'closed' : 'open',
          paired: true,
          recording: false,
        },
      ],
    })
  if (url.endsWith('/webhooks')) {
    if (init.method === 'GET') return Response.json({ webhooks: [] })
    hook = JSON.parse(init.body)
    return Response.json({})
  }
  if (url.includes('/messages/text?')) {
    astraCount++
    request = JSON.parse(init.body)
    return Response.json({ id: 'OUT_' + astraCount })
  }
  if (url.includes('/chats?')) return Response.json(history)
  if (url.includes('/messages?raw')) return Response.json(history)
  if (url.endsWith('/media')) return new Response(Buffer.from('audio'), { headers: { 'content-type': 'audio/ogg' } })
  if (url.endsWith('/messages/edit')) return Response.json({})
  throw Error('Unexpected request')
}
const phone = '15550100001',
  chat = phone + '@s.whatsapp.net'
const payload = (id) => ({ chat, id, timestamp: Date.now(), type: 'text', text: 'Hello', fromMe: false })
async function deliver(data, event = 'message', bad = false) {
  const body = { session: sid, event, data, timestamp: Date.now() },
    raw = Buffer.from(JSON.stringify(body))
  const sig = 'sha256=' + createHmac('sha256', hook.secret).update(raw).digest('hex')
  return adapter.receive(raw, bad ? 'invalid' : sig, body)
}
async function metaEvent(value, field = 'messages') {
  const raw = Buffer.from(
    JSON.stringify({
      object: 'whatsapp_business_account',
      entry: [{ id: '456', changes: [{ field, value: { metadata: { phone_number_id: '123' }, ...value } }] }],
    }),
  )
  return webhook.receive(raw, 'sha256=' + createHmac('sha256', 'test-meta').update(raw).digest('hex'))
}
async function testHybrid(user, media) {
  const { tenantId } = user
  const connectionId = 'link'
  const config = { channelId, connectionId }
  const data = {
    id: connectionId,
    tenantId,
    wabaId: '456',
    phoneNumberId: '123',
    displayPhone: '+15550111112',
    encryptedToken: encrypt('fake', 'meta:' + tenantId + ':123'),
  }
  await db.metaWhatsappConnection.create({ data })
  await assert.rejects(ui.hybrid(user, config))
  await db.metaWhatsappConnection.update({ where: { id: connectionId }, data: { displayPhone: '+1 555 011 1111' } })
  assert.equal((await ui.channels(user)).match, connectionId)
  await assert.rejects(ui.hybrid({ tenantId: ids[1] }, config))
  coexist = false
  await assert.rejects(ui.hybrid(user, config))
  coexist = true
  const prior = {
    id: wamid('OLD'),
    type: 'text',
    from: '15550100003',
    timestamp: String(Math.floor(Date.now() / 1000) - 300),
  }
  await db.metaWhatsappEvent.create({
    data: {
      tenantId,
      connectionId,
      eventKey: 'message:' + prior.id,
      encryptedPayload: encrypt(JSON.stringify(prior), 'meta-event:' + tenantId + ':' + connectionId),
    },
  })
  await ui.hybrid(user, config)
  const c = await current(db, tenantId)
  assert.equal(c.hybrid, connectionId)
  assert.ok((await hybrid.route(c, prior.from)).until > Date.now())
  await ui.primary(user, { provider: 'astra', channelId, importHistory: false })
  assert.equal((await current(db, tenantId)).hybrid, connectionId)
  const msg = {
    id: wamid('M2'),
    from: phone,
    type: 'text',
    timestamp: String(Math.floor(Date.now() / 1000)),
    text: { body: 'Test' },
  }
  await metaEvent({ message_echoes: [{ ...msg, to: phone }] }, 'smb_message_echoes')
  await metaEvent({
    messages: [{ ...msg, id: wamid('expired'), timestamp: String(Math.floor(Date.now() / 1000) - 86400) }],
  })
  assert.equal((await hybrid.route(c, phone)).until, 0)
  await router.send(tenantId, c, phone, 'first')
  const n = astraCount
  const packet = { messages: [msg], contacts: [{ wa_id: phone, profile: {} }] }
  let refresh = 0
  events.on('inbox.window', () => refresh++)
  await metaEvent(packet)
  await metaEvent(packet)
  assert.equal(refresh, 1)
  assert.ok((await hybrid.route(c, phone)).until > Date.now())
  assert.equal((await hybrid.route(c, '15550100002')).until, 0)
  const archive = (await meta.list(tenantId)).messages
  assert.ok(archive.length && archive.every((m) => m.hybrid))
  await assert.rejects(meta.reply(tenantId, archive.find((m) => !m.outgoing).id, { text: 'bypass' }))
  await metaEvent({ statuses: [{ id: wamid('HYBRID'), status: 'delivered' }] })
  await router.send(tenantId, c, phone, 'reply', { replyToMessageId: 'M2', authorId: tenantId })
  assert.equal((await db.wazzupMessage.findFirst({ where: { tenantId, messageId: 'HYBRID' } })).status, 'delivered')
  assert.equal(graphBody.to, phone)
  assert.equal(graphBody.context.message_id, msg.id)
  assert.equal(graphBody.text.body, 'reply')
  await deliver({ ...payload('HYBRID'), fromMe: true, text: 'reply' })
  await metaEvent({
    statuses: [
      { id: wamid('HYBRID'), status: 'read' },
      { id: wamid('HYBRID'), status: 'sent' },
    ],
  })
  const sent = await db.wazzupMessage.findMany({ where: { tenantId, messageId: 'HYBRID' } })
  assert.equal(sent.length, 1)
  assert.equal(sent[0].status, 'read')
  assert.equal(sent[0].sentVia, 'meta')
  await router.send(tenantId, c, phone, '', {
    media: {
      assetId: media.assetId,
      type: 'document',
      mimetype: 'application/pdf',
      name: 'doc.pdf',
      size: 5,
      url: 'local',
    },
  })
  assert.equal(graphBody.type, 'document')
  graphDown = true
  await assert.rejects(router.send(tenantId, c, phone, 'do not retry'))
  graphDown = 'denied'
  await assert.rejects(router.send(tenantId, c, phone, 'denied'), (e) => e.response.code === 'META_SEND_DENIED')
  graphDown = false
  assert.equal(astraCount, n)
  await router.send(tenantId, c, phone, 'campaign', { crmMessageId: randomUUID() })
  assert.equal(astraCount, n + 1)
  await db.metaWhatsappConnection.delete({ where: { id: connectionId } })
  await assert.rejects(router.send(tenantId, c, phone, 'disconnected'))
  assert.equal((await hybrid.route(c, phone)).blocked, true)
  await ui.hybrid(user, { channelId, connectionId: null })
  assert.equal((await current(db, tenantId)).hybrid, undefined)
  console.log(
    'PASS hybrid: number, coexistence, tenant, expiry, echoes, quotes, dedup, status, media, outage, disconnect',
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
    await db.pipeline.create({ data: { tenantId, id: tenantId, name: 'Default', isDefault: true } })
    await db.pipelineStage.create({ data: { tenantId, pipelineId: tenantId, name: 'New', order: 0, probability: 0 } })
    await db.tenantWazzupConnection.create({ data: { tenantId, phone, channelId: randomUUID(), encryptedKey: 'fake' } })
  }
  const tenantId = ids[0],
    user = { tenantId }
  const initial = await current(db, tenantId)
  assert.equal(initial.provider, 'wazzup')
  await db.waLine.create({ data: { tenantId, sid, generation, state: 'ready', phone: '+15550111111' } })
  await assert.rejects(ui.primary({ tenantId: ids[1] }, { provider: 'astra', channelId }))
  await db.systemSender.create({ data: { id: 1, tenantId, channelId: initial.channelId } })
  await ui.primary(user, { provider: 'astra', channelId })
  assert.equal((await db.systemSender.findUnique({ where: { id: 1 } })).channelId, initial.channelId)
  const c = await current(db, tenantId)
  assert.equal(c.provider, 'astra')
  await assert.rejects(router.send(tenantId, initial, phone, 'stale'))
  await assert.rejects(deliver(payload('bad'), 'message', true))
  await deliver({ ...payload('old'), timestamp: 1 })
  await deliver({ ...payload('group'), chat: '123@g.us' })
  await deliver({ ...payload('system'), fromMe: true, text: '[Asoir ID] code' })
  await deliver({ ...payload('lid'), chat: '2345@lid' })
  assert.equal(await db.wazzupMessage.count(), 0)
  // An imported photo must not consume the first live inbound event.
  await db.wazzupInboundDialog.create({ data: { tenantId, channelId, phone, avatarUrl: 'https://pps.whatsapp.net/demo.jpg' } })
  await Promise.all([deliver(payload('M1')), deliver(payload('M1'))])
  assert.equal(await db.wazzupMessage.count(), 1)
  assert.equal(await db.deal.count(), 1)
  assert.equal(await db.contact.count({ where: { tenantId: ids[1] } }), 0)
  await deliver({ ...payload('M2'), type: 'audio', raw: { audioMessage: { PTT: true } }, quotedMessageId: 'M1' })
  const media = await db.wazzupMessage.findFirstOrThrow({ where: { messageId: 'M2' } })
  assert.ok(media.assetId)
  assert.equal(media.type, 'voice')
  assert.equal(media.replyToMessageId, 'M1')
  await router.send(tenantId, c, phone, 'answer', { replyToMessageId: 'M1', authorId: tenantId })
  assert.equal(request.quotedMessageId, 'M1')
  for (const type of ['read', '']) await deliver({ ids: ['OUT_1'], type }, 'receipt')
  const out = await db.wazzupMessage.findFirstOrThrow({ where: { messageId: 'OUT_1' } })
  assert.equal(out.status, 'read')
  await adapter.change(c, phone, out.messageId, 'update')
  assert.equal((await db.wazzupMessage.findFirst({ where: { id: out.id } })).text, 'update')
  await deliver({ ...payload('edit-id'), editedId: 'M1', text: 'edited' })
  assert.equal((await db.wazzupMessage.findFirst({ where: { messageId: 'M1' } })).text, 'edited')
  await deliver(payload('M1'), 'deleted')
  assert.equal((await db.wazzupMessage.findFirst({ where: { messageId: 'M1' } })).deleted, true)
  history = [payload('missed')]
  await adapter.reconcile(tenantId, sid, generation)
  await adapter.reconcile(tenantId, sid, generation)
  assert.equal(await db.wazzupMessage.count({ where: { messageId: 'missed' } }), 1)
  const pdf = await db.wazzupAsset.create({
    data: { tenantId, mime: 'application/pdf', data: Buffer.from('%PDF-test') },
  })
  await testHybrid(user, { assetId: pdf.id })
  offline = true
  await assert.rejects(router.send(tenantId, c, phone, 'offline'))
  await ui.primary(user, { provider: 'wazzup', channelId: initial.channelId })
  await deliver(payload('inactive'))
  assert.equal(await db.wazzupMessage.count({ where: { messageId: 'inactive' } }), 0)
  await wz.processMessages(tenantId, initial.channelId, {
    messages: [
      {
        messageId: randomUUID(),
        channelId: initial.channelId,
        chatId: phone,
        chatType: 'whatsapp',
        isEcho: false,
        text: 'test',
        dateTime: new Date().toISOString(),
      },
    ],
  })
  assert.equal(await db.wazzupMessage.count({ where: { channelId: initial.channelId } }), 1)
  assert.equal(await db.deal.count(), 1)
  console.log(
    'PASS inbox: selection, tenant isolation, signature, deduplication, media, replies, receipts, edits, reconciliation, offline, switch, Wazzup',
  )
}
run()
  .catch((e) => {
    console.error(e)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
