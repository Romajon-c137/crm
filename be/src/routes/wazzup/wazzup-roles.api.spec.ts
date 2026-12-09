import { BadRequestException } from '@nestjs/common'
import { readRoleAssignments, verifyRolesToken, writeRoleAssignment } from './wazzup-roles.api'

describe('Wazzup channel roles', () => {
  const provider = jest.spyOn(globalThis, 'fetch')

  afterEach(() => provider.mockReset())
  afterAll(() => provider.mockRestore())

  it('rejects a partner token belonging to another channel', async () => {
    provider.mockResolvedValueOnce(Response.json({ data: [{ channel_id: 'other-channel' }] }))
    await expect(verifyRolesToken('test-token', 'channel')).rejects.toThrow(BadRequestException)
    expect(provider).toHaveBeenCalledTimes(1)
  })

  it('filters assignments to the selected channel', async () => {
    const role = { user_id: 'employee', channel_id: 'channel', role: 'seller', allow_get_new_clients: true }
    provider.mockResolvedValueOnce(Response.json({ data: [role, { ...role, channel_id: 'other-channel' }] }))
    await expect(readRoleAssignments('test-token', 'channel')).resolves.toEqual([role])
  })

  it('never gives an auditor new-client access', async () => {
    provider.mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(Response.json({}))
    await writeRoleAssignment('test-token', 'channel', { id: 'employee', name: 'Employee' }, 'auditor', true)
    expect(provider).toHaveBeenNthCalledWith(
      2,
      'https://tech.wazzup24.com/v2/user-roles',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({
          user_roles: [
            {
              user_id: 'employee',
              channel_id: 'channel',
              role: 'auditor',
              allow_get_new_clients: false,
            },
          ],
        }),
      }),
    )
  })
})
