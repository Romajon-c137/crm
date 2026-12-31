// Run with ts-node/register/transpile-only. No network or production config.
const assert = require('node:assert/strict')
for (const path of ['../src/common/config', '../src/routes/chat/chat.service']) {
  require.cache[require.resolve(path)] = { exports: { MESSAGE_CREATED_EVENT: 'test' } }
}
const { WorkspacePushService } = require('../src/routes/workspace-push/workspace-push.service')
const phone = '+15550100100'
const recipient = { userId: 'operator' }
const call = { phone, contactId: 'contact', skipped: ['skipped'] }
let name = 'Тест'
const db = {
  waCall: {
    findMany: async () => [{ operator: 'busy' }],
    findFirst: async ({ where }) => {
      assert.deepEqual(where, { tenantId: 'qa', id: 'call', direction: 'inbound', operator: null, status: 'ringing', endedAt: null })
      return call
    },
  },
  contact: { findFirst: async ({ where }) => {
    assert.deepEqual(where, { tenantId: 'qa', id: 'contact', deletedAt: null })
    return { name }
  } },
  workspacePushSubscription: {
    count: async ({where}) => {
      assert.deepEqual(Object.keys(where).sort(), ['endpoint','tenantId','userId'])
      return Number(where.tenantId === 'qa' && where.userId === 'operator' && where.endpoint === 'demo')
    },
    findMany: async ({ where }) => {
    assert.equal(where.tenantId, 'qa')
    assert.equal(where.user.identity.disabledAt, null)
    return [recipient, { userId: 'busy' }, { userId: 'skipped' }].filter(r => !where.userId.notIn.includes(r.userId))
  } },
}
const push = new WorkspacePushService(db)
push.vapid = () => true
const sent = []
push.deliver = async (users, notice) => sent.push({ users, notice })
;(async () => {
  assert.equal(await push.hasSubscription({tenantId:'qa', userId:'operator'}, 'demo'), true)
  assert.equal(await push.hasSubscription({tenantId:'other', userId:'operator'}, 'demo'), false)
  assert.equal(await push.hasSubscription({tenantId:'qa', userId:'other'}, 'demo'), false)
  const until = Date.now() + 35000
  await push.call('qa', 'call', Date.now() - 1, false)
  assert.equal(sent.length, 0)
  await push.call('qa', 'call', until, false)
  assert.deepEqual(sent.pop(), { users: [recipient], notice: { kind: 'wa-call', id: 'call', until, caller: 'Тест · ' + phone } })
  name = phone
  await push.call('qa', 'call', until, false)
  assert.equal(sent.pop().notice.caller, phone)
  call.contactId = null
  await push.call('qa', 'call', until, false)
  assert.equal(sent.pop().notice.caller, phone)
  await push.call('qa', 'call', until, true)
  assert.deepEqual(sent[0].notice, { kind: 'wa-stop', id: 'call', until })
  assert.equal(sent[0].users.length, 3)
  console.log('PASS caller, unknown number, busy, skipped, expiry, stop')
})().catch(error => { console.error(error); process.exitCode = 1 })
