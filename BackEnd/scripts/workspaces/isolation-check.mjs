// Run against the disposable workspace database and API only.
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const base = 'http://localhost:3301/'
function browser() {
  const cookies = new Map()
  return async (path, status, { method = 'GET', body, context } = {}) => {
    const res = await fetch(new URL(path, base), {
      method,
      headers: {
        cookie: [...cookies.values()].join('; '),
        ...(body && { 'content-type': 'application/json' }),
        ...(context && { 'x-workspace-context': context }),
      },
      body: body && JSON.stringify(body),
    })
    for (const header of res.headers.getSetCookie()) {
      const cookie = header.split(';')[0]
      cookies.set(cookie.split('=')[0], cookie)
    }
    const payload = await res.json()
    assert.equal(res.status, status, `${method} ${path}: ${JSON.stringify(payload)}`)
    return payload
  }
}
const first = browser(),
  second = browser()
const auth = { email: `workspace-${randomUUID()}@example.test`, password: 'Workspace-test-01' }
await first('auth/register', 201, {
  method: 'POST',
  body: { ...auth, confirmPassword: auth.password, name: 'Workspace Test' },
})
const empty = await first('auth/workspaces', 200)
assert.deepEqual(empty.workspaces, [])
assert.equal(empty.activeTenantId, null)
await first('auth/me', 409, { context: empty.context })
const creation = { method: 'POST', context: empty.context, body: { name: ' Integration ', requestId: randomUUID() } }
const [a, b] = await Promise.all([first('auth/workspaces', 201, creation), first('auth/workspaces', 201, creation)])
assert.equal(a.workspaces.length, 1)
assert.deepEqual(a.workspaces, b.workspaces)
assert.equal(a.workspaces[0].name, 'Integration')
const { id } = a.workspaces[0]
await first('auth/workspaces/select', 409, { method: 'POST', context: empty.context, body: { tenantId: id } })
const setStatus = async (id, status = 'ACTIVE') => {
  const approved = await fetch(new URL(`internal/tenants/${id}/status`, base), {
    method: 'PATCH',
    headers: {
      'content-type': 'application/json',
      'x-internal-admin-token': process.env.INTERNAL_ADMIN_TOKEN,
    },
    body: JSON.stringify({ status }),
  })
  assert.equal(approved.status, 200, await approved.text())
}
await setStatus(id)
const select = (session, context, tenantId, status = 201) =>
  session('auth/workspaces/select', status, { method: 'POST', context, body: { tenantId } })
const current = await select(first, empty.context, id)
assert.equal(current.activeTenantId, id)
await first('auth/me', 409, { context: empty.context })
const { context } = current
const owner = await first('auth/me', 200, { context })
assert.equal(owner.role, 'ADMIN')

const contact = await first('contacts', 201, {
  method: 'POST', context, body: { name: 'Demo contact', company: 'Test company' },
})
const deal = await first('deals', 201, {
  method: 'POST', context,
  body: { contactId: contact.id, ownerId: owner.id, title: 'Demo deal', value: 1500, note: null },
})
assert.equal(deal.contactId, contact.id)
const tasks = `deals/${deal.id}/tasks`
const task = await first(tasks, 201, { method: 'POST', context, body: { title: 'Confirm delivery' } })
const completed = await first(`${tasks}/${task.id}`, 200, { method: 'PATCH', context, body: { done: true } })
assert.equal(completed.done, true)
const archiveRequest = { method: 'POST', context, body: { dealIds: [deal.id] } }
assert.equal((await first('deals/archive', 201, archiveRequest)).updated, 1)
assert.equal((await first('deals/unarchive', 201, archiveRequest)).updated, 1)
assert.equal((await first(`deals/${deal.id}`, 200, { context })).title, deal.title)
console.log('Contact, deal, task and archive lifecycle passed')

await second('auth/login', 201, { method: 'POST', body: auth })
assert.equal((await second('auth/workspaces', 200)).activeTenantId, null)
await first('auth/refresh-token', 201, { method: 'POST', body: {} })
assert.equal((await first('auth/workspaces', 200)).context, current.context)
const other = await first('auth/workspaces', 201, {
  ...creation,
  context: current.context,
  body: { name: 'Second space', requestId: randomUUID() },
})
const otherId = other.workspaces.find((space) => space.id !== id).id
await setStatus(otherId)
const changed = await select(first, current.context, otherId)
assert.equal(changed.activeTenantId, otherId)
const contacts = await first('contacts', 200, { context: changed.context })
assert.equal(contacts.data.length, 0)
await first('auth/me', 409, { context: current.context })
assert.equal((await first('auth/me', 200, { context: changed.context })).tenantId, otherId)
const employeeEmail = `stranger-${randomUUID()}@example.test`
const stranger = browser()
await stranger('auth/register', 201, {
  method: 'POST',
  body: { ...auth, email: employeeEmail, confirmPassword: auth.password, name: 'Stranger' },
})
const strangerState = await stranger('auth/workspaces', 200)
await select(stranger, strangerState.context, id, 409)
const invite = await first('invitations', 201, {
  method: 'POST',
  context: changed.context,
  body: { email: employeeEmail, role: 'SALES_REP' },
})
await stranger('invitations/accept-existing', 201, { method: 'POST', body: { token: invite.token } })
const employee = await select(stranger, strangerState.context, otherId)
const profile = await stranger('auth/me', 200, { context: employee.context })
assert.equal(profile.role, 'SALES_REP')
await stranger('invitations', 403, { context: employee.context })
await first('users/' + profile.id, 200, { method: 'DELETE', context: changed.context })
await stranger('auth/me', 409, { context: employee.context })
assert.equal((await stranger('auth/workspaces', 200)).activeTenantId, null)
await setStatus(otherId, 'SUSPENDED')
await first('auth/me', 409, { context: changed.context })
await setStatus(otherId)
assert.equal((await first('auth/workspaces', 200)).activeTenantId, null)
await first('auth/me', 409, { context: changed.context })
await first('auth/logout', 201, { method: 'POST', body: {} })
await first('auth/workspaces', 401)
console.log('Workspace lifecycle passed')
