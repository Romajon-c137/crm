const assert = require('node:assert/strict')
const vm = require('node:vm')
const { readFileSync } = require('node:fs')
const handlers = {}, shown = [], opened = [], pending = new Map()
const self = {
  navigator: { language: 'ru' }, location: { origin: 'https://crm.example' },
  addEventListener: (event, fn) => { handlers[event] = fn },
  registration: {
    showNotification(title, options) {
      shown.push({ title, ...options, close() { this.closed = true } })
    },
    getNotifications: ({tag}) => shown.filter(n => !n.closed && n.tag === tag),
  },
  clients: { openWindow: url => opened.push(url) },
}
const cache = {
  keys: () => [...pending.keys()], match: key => pending.get(key)?.clone(),
  put: (key, value) => pending.set(key, value), delete: key => pending.delete(key),
}
const restart = () => vm.runInNewContext(readFileSync(__dirname + '/../public/workspace-push.js', 'utf8'), {
  self, URL, Response, crypto: require('node:crypto'), caches: { open: () => cache },
})
restart()
async function fire(type, event) {
  let wait
  handlers[type]({ ...event, waitUntil(p) { wait = p } })
  await wait
}
const id = require('node:crypto').randomUUID()
const push = (kind, extra = {}) => fire('push', { data: { json: () => ({ id, kind, until: Date.now()+30000, ...extra }) } })
async function test() {
  await push('wa-call', { until: Date.now()-1 })
  await push('wa-call', { id: '../../invalid' })
  assert.equal(shown.length, 0)
  await push('wa-call')
  assert.equal(shown.length, 1)
  assert.equal(shown[0].actions.length, 2)
  for (const action of ['answer', 'decline']) {
    await fire('notificationclick', { notification: shown[0], action })
    const url = new URL(opened.at(-1))
    assert.equal(url.pathname, '/ru/calls')
    const key = '/.call/' + url.hash.split('=')[1]
    const data = await cache.match(key).json()
    assert.equal(data.action, action)
    assert.equal(data.call, id)
  }
  shown[0].closed = false
  await push('wa-stop')
  assert(shown[0].closed)
  await push('wa-call')
  assert.equal(shown.length, 1)
  await fire('notificationclick', { notification: shown[0], action: 'answer' })
  assert.equal(opened.length, 2)
  await push('chat', {path:'/chat?channel=test'})
  assert.equal(shown[1].data.url, '/ru/chat?channel=test')
  restart()
  await push('wa-call')
  assert.equal(shown.length, 2, 'stop survives worker restart')
  const second = require('node:crypto').randomUUID()
  let foreground = true
  self.navigator.locks = {request: (name, options, fn) => {
    assert.equal(name, 'wa-ring-' + second)
    assert.equal(options.ifAvailable, true)
    return fn(foreground ? null : {})
  }}
  const caller = 'Тест · +15550100100'
  await push('wa-call', {id:second, caller})
  const quiet = shown.at(-1)
  assert.equal(quiet.body, caller)
  assert(quiet.silent && !quiet.actions && !quiet.vibrate, 'no second Android ringtone')
  const handoff = () => fire('message', {data: {kind:'wa-handoff',id:second,until:Date.now()+15000}})
  await handoff()
  assert.equal(shown.length,3)
  foreground = false
  await handoff()
  assert.equal(shown.at(-1).actions.length,2)
  assert.equal(shown.at(-1).body,caller)
  await push('wa-call', {id:second})
  assert.equal(shown.length,4, 'system call already owns ringtone')
  await push('wa-stop', {id:second})
  await handoff()
  assert.equal(shown.length,4)
  assert(shown.at(-1).closed)
  self.navigator.userAgent = 'Mozilla/5.0 (Linux; Android 14)'
  const android = require('node:crypto').randomUUID()
  const events = []
  self.clients.matchAll = () => [{postMessage: msg => events.push(msg)}]
  self.navigator.locks.request = () => assert.fail('Android must not wait for the tab lock')
  await push('wa-call', {id:android, caller})
  const notice = shown.at(-1)
  assert.equal(notice.title, 'WhatsApp · Входящий звонок')
  assert.deepEqual(Array.from(notice.actions, a=>a.title), ['Принять','Отклонить'])
  assert.equal(notice.data.quiet, false)
  assert.equal(events[0].id, android)
  await push('wa-call', {id:android, caller})
  assert.equal(events.length, 1)
  await push('wa-stop', {id:android})
  assert.ok(notice.closed)
  console.log('Call push OK, quiet foreground, background handoff, duplicate and delayed push')
}
test().catch(e => { console.error(e); process.exitCode = 1 })
