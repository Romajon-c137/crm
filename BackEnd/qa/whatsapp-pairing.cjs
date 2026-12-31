const assert = require('node:assert/strict')
const { Astra } = require('../src/routes/whatsapp-calls/astra')
const { Calls } = require('../src/routes/whatsapp-calls/state')

;(async () => {
  const entries = new Map()
  const cache = {
    acquireLock: async () => true,
    releaseLock: async () => {},
    get: async (key) => entries.get(key),
    set: async (key, value) => entries.set(key, value),
    delete: async (key) => entries.delete(key),
  }
  let line
  const db = {
    $transaction: (fn) => fn(db),
    $queryRaw: async () => [],
    waLine: {
      findUnique: async () => line,
      findFirst: async ({ where }) => (Object.keys(where).every((k) => line[k] === where[k]) ? line : null),
      create: async ({ data }) => {
        line = { phone: null, ...data }
      },
      update: async ({ data }) => Object.assign(line, data),
    },
  }
  const api = new Astra()
  api.create = async () => 'demo'
  process.env.WACALLS_API_KEY = 'fixture'
  let response = 'ABCD-1234'
  const requests = []
  global.fetch = async (url, options) => {
    requests.push([new URL(url).pathname, options.method, JSON.parse(options.body)])
    return Response.json({ code: response })
  }
  const calls = new Calls(db, api, cache, 90)
  await assert.rejects(calls.pair('a', '123', 'phone'))
  await calls.pair('a', '0700 000 001', 'phone')
  assert.deepEqual(requests, [['/api/sessions/demo/pair-code', 'POST', { phone: '996700000001' }]])
  const generation = line.generation
  assert.equal(entries.get('wa:code:' + generation).code, 'ABCD1234')
  await calls.event({ type: 'session-qr', sessionId: 'demo', qr: 'unused' })
  assert(!entries.has('wa:qr:' + generation))
  await assert.rejects(calls.disconnect('b', generation), /Conflict/)
  api.line = async () => ({ number: '+996700000001' })
  await calls.refresh(line)
  assert.equal(line.state, 'verifying')
  assert(!entries.has('wa:code:' + generation))
  await assert.rejects(calls.disconnect('a', generation), /Conflict/)
  line = null
  response = 'bad'
  await assert.rejects(calls.pair('a', '+15550100000', 'phone'), /Invalid pairing response/)
  assert(entries.get('wa:code:' + line.generation).failed)
  line = null
  await calls.pair('a', '+15550100000')
  assert.deepEqual(requests.at(-1), ['/api/sessions/demo/pair', 'POST', {}])
  console.log('PASS pairing API, normalization, isolation, cleanup, stale cancellation, invalid response, QR')
})()
