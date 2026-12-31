const assert = require('node:assert/strict')
const { randomBytes } = require('node:crypto')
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
const queue = require.resolve('../src/routes/ai/ai.queue')
require.cache[queue] = { exports: { aiQueue: {} } }
const { InboxController } = require('../src/routes/inbox/controller')
const user = { tenantId: 'demo', userId: 'owner', role: 'ADMIN' }
const target = { kind: 'contact', id: 'c' }
const phone = '15550001111'
let line = null
const rows = []
const db = {
  workspaceSetting: {
    findUnique: async () => null,
    findMany: async () => [{ section: 'inbox:sender:a', value: '15550002222' }],
  },
  tenantWazzupConnection: { findUnique: async () => line },
  wazzupMessage: {
    findFirst: async () => rows[0],
    findMany: async ({ where }) => {
      assert.deepEqual(where, { tenantId: 'demo', phone })
      return rows
    },
  },
}
const ui = new InboxController(db, { getContactById: async () => ({ phone, ownerId: 'owner' }) })
function add(channelId, direction = 'outbound') {
  rows.unshift({ id: String(rows.length), channelId, direction, sentAt: new Date() })
}
async function run() {
  const { Reflector } = require('@nestjs/core')
  const { RolesGuard } = require('../src/common/guards/roles.guard')
  const guard = new RolesGuard(new Reflector())
  for (const method of ['importStatus', 'startImport']) {
    for (const role of ['ADMIN', 'MANAGER', 'SALES_REP', undefined]) {
      assert.equal(guard.canActivate({
        getHandler: () => InboxController.prototype[method],
        getClass: () => InboxController,
        switchToHttp: () => ({ getRequest: () => ({ user: { role } }) }),
      }), role === 'ADMIN')
    }
  }
  await assert.rejects(ui.startImport(user, { channelId: 'demo', phone }))
  const importer = { start: (...args) => args }
  const scoped = new InboxController(db, ui.contacts, null, null, null, null, null, importer)
  assert.deepEqual(await scoped.startImport(user, { channelId: 'demo', target }),
    ['demo', 'demo', { scope: 'contact:c', phone }])

  add('a')
  assert.equal((await ui.status(user)).hasHistory, true)
  assert.equal((await ui.messages(user, target)).messages.length, 1)
  await assert.rejects(ui.send(user, { ...target, text: 'demo' }), e => e.response.code === 'WHATSAPP_OFFLINE')
  await assert.rejects(ui.messages({ ...user, userId: 'other', role: 'MANAGER' }, target))
  line = { channelId: 'b', phone: '15550003333' }
  add('b', 'inbound')
  add('b')
  add('b')
  const changes = async () => (await ui.messages(user, target)).messages.map(m => m.senderChange)
  assert.deepEqual(await changes(), [undefined, '+15550003333', undefined, undefined])
  line.phone = '+1 555 000 2222'
  assert.ok((await changes()).every(x => !x))
  console.log('history ok')
}
run().catch(e => { console.error(e); process.exitCode = 1 })
