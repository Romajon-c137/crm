import { wazzupFetch } from './wazzup-fetch'
import { BadGatewayException, BadRequestException } from '@nestjs/common'
import { z } from 'zod'

export const wazzupRole = z.enum(['seller', 'manager', 'auditor'])
const assignment = z.object({
  user_id: z.string(),
  channel_id: z.string(),
  role: wazzupRole,
  allow_get_new_clients: z.boolean(),
})

async function request(token: string, path: string, method = 'GET', body?: object) {
  let response: Response
  try {
    response = await wazzupFetch(`https://tech.wazzup24.com/v2/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(4500),
    })
  } catch {
    throw new BadGatewayException('Wazzup Partner API is unavailable')
  }
  if ([401, 403, 404].includes(response.status)) {
    throw new BadRequestException('Wazzup Partner API token has no access to this channel or role configuration')
  }
  if (!response.ok) throw new BadGatewayException('Wazzup Partner API rejected the request')
  return response
}

export async function readRoleAssignments(token: string, channelId: string) {
  const response = await request(token, 'user-roles')
  const parsed = z.object({ data: z.array(assignment) }).safeParse(await response.json().catch(() => null))
  if (!parsed.success) throw new BadGatewayException('Invalid Wazzup roles response')
  return parsed.data.data.filter((role) => role.channel_id === channelId)
}

export async function verifyRolesToken(token: string, channelId: string) {
  const response = await request(token, `channels/${encodeURIComponent(channelId)}`)
  const channels = z.object({ data: z.array(z.object({ channel_id: z.string() })) })
  const parsed = channels.safeParse(await response.json().catch(() => null))
  if (!parsed.success || !parsed.data.data.some((item) => item.channel_id === channelId)) {
    throw new BadRequestException('Wazzup Partner API token does not match the connected channel')
  }
  await readRoleAssignments(token, channelId)
}

export async function writeRoleAssignment(
  token: string,
  channelId: string,
  employee: { id: string; name: string },
  role: z.infer<typeof wazzupRole>,
  receivesNewClients: boolean,
) {
  await request(token, 'users', 'POST', { users: [{ id: employee.id, name: employee.name.slice(0, 150) }] })
  await request(token, 'user-roles', 'PATCH', {
    user_roles: [
      {
        user_id: employee.id,
        channel_id: channelId,
        role,
        allow_get_new_clients: role !== 'auditor' && receivesNewClients,
      },
    ],
  })
}
