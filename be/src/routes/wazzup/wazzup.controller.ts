import {
  BadGatewayException,
  BadRequestException,
  Body,
  Controller,
  ConflictException,
  Delete,
  Get,
  Header,
  NotFoundException,
  Patch,
  Post,
  Query,
  Redirect,
  Optional,
  Put,
  UseGuards,
} from '@nestjs/common'
import { Throttle } from '@nestjs/throttler'
import { createZodDto } from 'nestjs-zod'
import { z } from 'zod'
import { ROLE } from 'src/common/constants/role.constanst'
import { decrypt, encrypt } from 'src/common/crypto/ai-key-cipher'
import { CurrentUser } from 'src/common/decorators/current-user.decorator'
import { Roles } from 'src/common/decorators/roles.decorator'
import { JwtAuthGuard } from 'src/common/guards/jwt-auth.guard'
import { RolesGuard } from 'src/common/guards/roles.guard'
import { TenantStatusGuard } from 'src/common/guards/tenant-status.guard'
import { PrismaService } from 'src/common/services/prisma.service'
import { AccessTokenPayload } from 'src/common/types/jwt.type'
import { ContactsService } from '../contacts/contacts.service'
import { DealService } from '../deal/deal.service'
import { WazzupIntakeService, type WebhookStatus } from './wazzup-intake.service'
import { readRoleAssignments, verifyRolesToken, wazzupRole, writeRoleAssignment } from './wazzup-roles.api'

import { partnerRequest, WazzupOAuthService } from './wazzup-oauth.service'

const partnerUsers = z.object({ data: z.array(z.object({ id: z.string() })) })
class OAuthChannelFrameDto extends createZodDto(z.object({ transport: z.enum(['whatsapp', 'wapi']) })) {}
class OAuthChannelDto extends createZodDto(z.object({ channelId: z.string().uuid() })) {}

const key = z
  .string()
  .trim()
  .regex(/^[\x21-\x7E]{1,512}$/)
const channel = z.object({
  channelId: z.string().uuid(),
  transport: z.string(),
  plainId: z.string().nullable().optional(),
  state: z.string(),
})

class ListChannelsDto extends createZodDto(z.object({ apiKey: key })) {}
class ConnectChannelDto extends createZodDto(z.object({ apiKey: key, channelId: z.string().uuid() })) {}
class OpenChatDto extends createZodDto(
  z.object({ kind: z.enum(['contact', 'deal']), id: z.string().min(1).max(64) }),
) {}

class RolesTokenDto extends createZodDto(z.object({ token: key })) {}
class SyncEmployeeDto extends createZodDto(z.object({ userId: z.string().min(1).max(64) })) {}
class AssignRoleDto extends createZodDto(
  SyncEmployeeDto.schema.extend({ role: wazzupRole, receivesNewClients: z.boolean() }),
) {}

const throttle = { default: { limit: 5, ttl: 60000 } }

async function listChannels(apiKey: string) {
  try {
    const response = await fetch('https://api.wazzup24.com/v3/channels', {
      headers: { Authorization: `Bearer ${apiKey}` },
      redirect: 'error',
      signal: AbortSignal.timeout(5000),
    })
    if (!response.ok) throw new Error()
    return channel
      .array()
      .parse(await response.json())
      .filter(({ transport, state }) => (transport === 'whatsapp' || transport === 'wapi') && state === 'active')
  } catch {
    throw new BadRequestException('Unable to verify Wazzup channels')
  }
}

@Controller('wazzup')
@UseGuards(JwtAuthGuard, TenantStatusGuard)
export class WazzupController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly contacts: ContactsService,
    private readonly deals: DealService,
    private readonly intake: WazzupIntakeService,
    @Optional() private readonly oauth?: WazzupOAuthService,
  ) {}

  @Get('oauth/config')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  oauthConfig() {
    return { enabled: Boolean(this.oauth?.enabled) }
  }

  @Post('oauth/start')
  @Header('Cache-Control', 'no-store')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  @Throttle(throttle)
  oauthStart(@CurrentUser() user: AccessTokenPayload, @Query('locale') locale: string) {
    return this.oauth.start(user, locale === 'en' ? 'en' : 'ru')
  }

  @Get('oauth/callback')
  @Header('Cache-Control', 'no-store')
  @Header('Referrer-Policy', 'no-referrer')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  @Throttle(throttle)
  @Redirect()
  async oauthCallback(
    @CurrentUser() user: AccessTokenPayload,
    @Query('state') state: unknown,
    @Query('code') code: unknown,
  ) {
    return { url: await this.oauth.complete(user, state, code) }
  }

  @Get('oauth/channels')
  @Header('Cache-Control', 'no-store')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  async oauthChannels(@CurrentUser() user: AccessTokenPayload) {
    const grant = await this.oauth.pending(user)
    return this.oauth.channels(decrypt(grant.encryptedKey, `wazzup:${user.tenantId}`))
  }

  @Post('oauth/channel-frame')
  @Header('Cache-Control', 'no-store')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  @Throttle(throttle)
  async oauthChannelFrame(@CurrentUser() user: AccessTokenPayload, @Body() { transport }: OAuthChannelFrameDto) {
    const grant = await this.oauth.pending(user)
    const token = decrypt(grant.encryptedKey, `wazzup:${user.tenantId}`)
    const { data } = await partnerRequest(
      token,
      'iframe-links/channels',
      z.object({ data: z.object({ link: z.string().url() }) }),
      'POST',
      { options: { transport } },
    )
    return this.iframeUrl(data.link)
  }

  @Put('oauth/channel')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  @Throttle(throttle)
  async oauthConnect(@CurrentUser() user: AccessTokenPayload, @Body() { channelId }: OAuthChannelDto) {
    const { tenantId } = user
    const grant = await this.oauth.pending(user)
    const channels = await this.oauth.channels(decrypt(grant.encryptedKey, `wazzup:${tenantId}`))
    const channel = channels.find((item) => item.channelId === channelId)
    if (!channel) throw new BadRequestException('Wazzup channel is unavailable')
    const fields = { ...grant, channelId, phone: channel.plainId ?? '' }
    await this.prisma.tenantWazzupConnection.upsert({
      where: { tenantId },
      create: { tenantId, ...fields },
      update: { ...fields, encryptedRolesToken: null },
    })
    await this.oauth.clearPending(user)
    await this.intake.subscribe(tenantId).catch(() => undefined)
    return this.get(user)
  }

  @Get('settings')
  @Header('Cache-Control', 'no-store')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  async get(@CurrentUser() { tenantId }: AccessTokenPayload) {
    const connection = await this.prisma.tenantWazzupConnection.findUnique({
      where: { tenantId },
      select: { channelId: true, phone: true, encryptedKey: true, encryptedRolesToken: true, oauthExpiresAt: true },
    })
    if (!connection) return { connection: null }
    const [webhook, channelState, receivedDialogs] = await Promise.all([
      this.intake.status(tenantId, connection),
      (connection.oauthExpiresAt
        ? this.oauth.accessToken(tenantId, connection).then((token) => this.oauth.channels(token))
        : listChannels(decrypt(connection.encryptedKey, `wazzup:${tenantId}`))
      )
        .then((channels) =>
          channels.some(({ channelId }) => channelId === connection.channelId) ? 'active' : 'inactive',
        )
        .catch(() => 'unavailable'),
      this.prisma.wazzupInboundDialog.count({ where: { tenantId, channelId: connection.channelId } }),
    ])
    return {
      connection: {
        channelId: connection.channelId,
        phone: connection.phone,
        webhook,
        channelState,
        receivedDialogs,
        rolesTokenConfigured: Boolean(connection.oauthExpiresAt || connection.encryptedRolesToken),
        ...(connection.oauthExpiresAt ? { oauth: true } : {}),
      },
    }
  }

  @Post('settings/channels')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  @Throttle(throttle)
  channels(@Body() { apiKey }: ListChannelsDto) {
    return listChannels(apiKey)
  }

  @Put('settings')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  @Throttle(throttle)
  async connect(@CurrentUser() { tenantId }: AccessTokenPayload, @Body() body: ConnectChannelDto) {
    const selected = (await listChannels(body.apiKey)).find(({ channelId }) => channelId === body.channelId)
    if (!selected) throw new BadRequestException('Wazzup channel is unavailable')
    const fields = {
      channelId: selected.channelId,
      phone: selected.plainId ?? '',
      encryptedKey: encrypt(body.apiKey, `wazzup:${tenantId}`),
    }
    const connection = await this.prisma.tenantWazzupConnection.upsert({
      where: { tenantId },
      create: { tenantId, ...fields },
      update: { ...fields, encryptedRolesToken: null, oauthRefresh: null, oauthExpiresAt: null },
      select: { channelId: true, phone: true },
    })
    let webhook: WebhookStatus = 'active'
    try {
      await this.intake.subscribe(tenantId)
      webhook = await this.intake.status(tenantId, fields)
    } catch (error) {
      webhook = error instanceof ConflictException ? 'conflict' : 'unavailable'
    }
    return { connection: { ...connection, webhook, channelState: 'active', rolesTokenConfigured: false } }
  }

  @Delete('settings')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  async remove(@CurrentUser() { tenantId }: AccessTokenPayload) {
    await this.prisma.tenantWazzupConnection.deleteMany({ where: { tenantId } })
    return { connection: null }
  }

  @Get('status')
  async status(@CurrentUser() { tenantId }: AccessTokenPayload) {
    const connection = await this.prisma.tenantWazzupConnection.findUnique({
      where: { tenantId },
      select: { tenantId: true },
    })
    return { connected: Boolean(connection) }
  }

  @Post('settings/incoming')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  @Throttle(throttle)
  enableIncoming(@CurrentUser() { tenantId }: AccessTokenPayload) {
    return this.intake.subscribe(tenantId)
  }

  @Post('settings/incoming/redirect')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  @Throttle(throttle)
  redirectIncoming(@CurrentUser() { tenantId }: AccessTokenPayload) {
    return this.intake.subscribe(tenantId, true)
  }

  @Get('settings/staff')
  @Header('Cache-Control', 'no-store')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  async staff(@CurrentUser() { tenantId }: AccessTokenPayload) {
    const connection = await this.requireConnection(tenantId)
    const headers = this.chatHeaders(tenantId, connection.encryptedKey)
    const partnerToken = connection.oauthExpiresAt ? await this.oauth.accessToken(tenantId, connection) : null
    const registeredRequest: Promise<Array<{ id: string }> | null> = partnerToken
      ? partnerRequest(partnerToken, 'users', partnerUsers)
          .then(({ data }) => data)
          .catch(() => null)
      : fetch('https://api.wazzup24.com/v3/users', {
          headers,
          redirect: 'error',
          signal: AbortSignal.timeout(4500),
        })
          .then(async (response) =>
            response.ok ? z.array(z.object({ id: z.string() })).parse(await response.json()) : null,
          )
          .catch(() => null)
    const rolesRequest: Promise<Awaited<ReturnType<typeof readRoleAssignments>> | null> = partnerToken
      ? readRoleAssignments(partnerToken, connection.channelId).catch(() => null)
      : connection.encryptedRolesToken
        ? readRoleAssignments(
            decrypt(connection.encryptedRolesToken, `wazzup-roles:${tenantId}`),
            connection.channelId,
          ).catch(() => null)
        : Promise.resolve(null)
    const [employees, registered, assignments] = await Promise.all([
      this.prisma.user.findMany({
        where: { tenantId, deletedAt: null },
        select: { id: true, name: true },
        orderBy: [{ name: 'asc' }, { id: 'asc' }],
      }),
      registeredRequest,
      rolesRequest,
    ] as const)
    const registeredIds = registered && new Set(registered.map(({ id }) => id))
    const rolesById = new Map(assignments?.map((assignment) => [assignment.user_id, assignment] as const))
    return {
      rolesAvailable: assignments !== null,
      staff: employees.map((employee) => {
        const assignment = rolesById.get(employee.id)
        return {
          ...employee,
          registered: registeredIds?.has(employee.id) ?? null,
          role: assignment?.role ?? null,
          receivesNewClients: assignment?.allow_get_new_clients ?? false,
        }
      }),
    }
  }

  @Put('settings/roles-token')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  @Throttle(throttle)
  async setRolesToken(@CurrentUser() { tenantId }: AccessTokenPayload, @Body() { token }: RolesTokenDto) {
    const connection = await this.requireConnection(tenantId)
    await verifyRolesToken(token, connection.channelId)
    const result = await this.prisma.tenantWazzupConnection.updateMany({
      where: { tenantId, channelId: connection.channelId, encryptedKey: connection.encryptedKey },
      data: { encryptedRolesToken: encrypt(token, `wazzup-roles:${tenantId}`) },
    })
    if (!result.count) throw new ConflictException('Wazzup connection changed')
    return { configured: true }
  }

  @Delete('settings/roles-token')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  async removeRolesToken(@CurrentUser() { tenantId }: AccessTokenPayload) {
    await this.prisma.tenantWazzupConnection.updateMany({
      where: { tenantId },
      data: { encryptedRolesToken: null },
    })
    return { configured: false }
  }

  @Post('settings/staff')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  @Throttle(throttle)
  async syncEmployee(@CurrentUser() { tenantId }: AccessTokenPayload, @Body() { userId }: SyncEmployeeDto) {
    const [connection, employee] = await Promise.all([
      this.requireConnection(tenantId),
      this.requireEmployee(tenantId, userId),
    ])
    if (connection.oauthExpiresAt) {
      await this.registerPartnerEmployee(await this.oauth.accessToken(tenantId, connection), employee)
    } else {
      await this.registerEmployee(this.chatHeaders(tenantId, connection.encryptedKey), employee)
    }
    return { registered: true }
  }

  @Patch('settings/staff')
  @UseGuards(RolesGuard)
  @Roles(ROLE.ADMIN)
  @Throttle(throttle)
  async assignRole(@CurrentUser() { tenantId }: AccessTokenPayload, @Body() body: AssignRoleDto) {
    const [connection, employee] = await Promise.all([
      this.requireConnection(tenantId),
      this.requireEmployee(tenantId, body.userId),
    ])
    if (!connection.oauthExpiresAt && !connection.encryptedRolesToken)
      throw new BadRequestException('Wazzup Partner API token is required')
    const token = connection.oauthExpiresAt
      ? await this.oauth.accessToken(tenantId, connection)
      : decrypt(connection.encryptedRolesToken, `wazzup-roles:${tenantId}`)
    await writeRoleAssignment(token, connection.channelId, employee, body.role, body.receivesNewClients)
    return { saved: true }
  }

  @Get('clients')
  @Header('Cache-Control', 'no-store')
  async clients(@CurrentUser() user: AccessTokenPayload) {
    const { tenantId } = user
    const clients = await this.deals.getActiveChatClients(user)
    const connection = await this.prisma.tenantWazzupConnection.findUnique({
      where: { tenantId },
      select: { channelId: true },
    })
    if (!connection || !clients.length) return clients
    const number = (phone: string | null) => phone?.replace(/[+\s().-]/g, '') ?? ''
    const where = {
      tenantId,
      channelId: connection.channelId,
      phone: { in: clients.map(({ phone }) => number(phone)) },
    }
    const [avatars, previews] = await Promise.all([
      this.prisma.wazzupInboundDialog.findMany({ where, select: { phone: true, avatarUrl: true } }),
      this.prisma.wazzupChatPreview.findMany({ where, select: { phone: true, text: true, deleted: true } }),
    ])
    const avatarsByPhone = new Map(avatars.map(({ phone, avatarUrl }) => [phone, avatarUrl]))
    const previewsByPhone = new Map(previews.map(({ phone, ...preview }) => [phone, preview]))
    return clients.map((client) => {
      const phone = number(client.phone)
      const preview = previewsByPhone.get(phone)
      return {
        ...client,
        avatarUrl: avatarsByPhone.get(phone) ?? null,
        lastMessage: preview && !preview.deleted ? { text: preview.text } : null,
      }
    })
  }

  @Post('chat')
  @Header('Cache-Control', 'no-store')
  @Throttle(throttle)
  async open(@CurrentUser() user: AccessTokenPayload, @Body() { kind, id }: OpenChatDto) {
    const { tenantId } = user
    const contact =
      kind === 'contact'
        ? await this.contacts.getContactById(id, tenantId, user)
        : (await this.deals.getDealById(id, tenantId, user)).contact
    const number = contact?.phone?.trim().replace(/[+\s().-]/g, '')
    if (!number || !/^[1-9]\d{7,14}$/.test(number)) throw new BadRequestException('Invalid contact phone')

    const chat = { chatType: 'whatsapp', chatId: number }
    return this.openIframe(user, (channelId) => ({
      scope: 'card',
      filter: [{ ...chat, name: contact?.name }],
      activeChat: { ...chat, channelId },
    }))
  }

  @Post('chats')
  @Header('Cache-Control', 'no-store')
  @Throttle(throttle)
  openChats(@CurrentUser() user: AccessTokenPayload) {
    return this.openIframe(user, () => ({ scope: 'global' }))
  }

  private async requireConnection(tenantId: string) {
    const connection = await this.prisma.tenantWazzupConnection.findUnique({ where: { tenantId } })
    if (!connection) throw new NotFoundException('Wazzup is not connected')
    return connection
  }

  private async requireEmployee(tenantId: string, id: string) {
    const employee = await this.prisma.user.findFirst({
      where: { id, tenantId, deletedAt: null },
      select: { id: true, name: true },
    })
    if (!employee) throw new NotFoundException()
    return employee
  }

  private chatHeaders(tenantId: string, encryptedKey: string) {
    return {
      Authorization: `Bearer ${decrypt(encryptedKey, `wazzup:${tenantId}`)}`,
      'Content-Type': 'application/json',
    }
  }

  private async registerEmployee(
    headers: ReturnType<WazzupController['chatHeaders']>,
    employee: { id: string; name: string },
  ) {
    try {
      const response = await fetch('https://api.wazzup24.com/v3/users', {
        method: 'POST',
        headers,
        body: JSON.stringify([{ id: employee.id, name: employee.name.slice(0, 150) }]),
        redirect: 'error',
        signal: AbortSignal.timeout(4500),
      })
      if (response.ok) return
    } catch {
      // Return a stable error without exposing details from Wazzup.
    }
    throw new BadGatewayException('Unable to register the employee in Wazzup')
  }

  private async openIframe(
    { tenantId, userId }: AccessTokenPayload,
    chatOptions: (channelId: string) => {
      scope: string
      filter?: Array<{ chatId: string; name?: string }>
      activeChat?: { chatId: string }
    },
  ) {
    const [connection, employee] = await Promise.all([
      this.requireConnection(tenantId),
      this.requireEmployee(tenantId, userId),
    ])

    try {
      if (connection.oauthExpiresAt) {
        const token = await this.oauth.accessToken(tenantId, connection)
        await this.registerPartnerEmployee(token, employee)
        const options = chatOptions(connection.channelId)
        const { data } = await partnerRequest(
          token,
          'iframe-links/chats',
          z.object({ data: z.object({ link: z.string().url() }) }),
          'POST',
          {
            user_id: userId,
            scope: options.scope,
            chats: options.filter?.map(({ chatId, name }) => ({
              chat_type: 'whatsapp',
              chat_id: chatId,
              contact_name: name,
            })),
            active_chat: options.activeChat && {
              chat_type: 'whatsapp',
              chat_id: options.activeChat.chatId,
              channel_id: connection.channelId,
            },
          },
        )
        return this.iframeUrl(data.link)
      }
      const headers = this.chatHeaders(tenantId, connection.encryptedKey)
      const userStatus = await fetch(`https://api.wazzup24.com/v3/users/${encodeURIComponent(userId)}`, {
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(2500),
      })
      if (userStatus.status === 404) await this.registerEmployee(headers, employee)
      else if (!userStatus.ok) throw new Error()
      const response = await fetch('https://api.wazzup24.com/v3/iframe', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          user: { id: userId },
          ...chatOptions(connection.channelId),
        }),
        redirect: 'error',
        signal: AbortSignal.timeout(3500),
      })
      if (!response.ok) throw new Error()
      const { url } = z.object({ url: z.string().url() }).parse(await response.json())
      return this.iframeUrl(url)
    } catch {
      throw new BadRequestException('Unable to open Wazzup chat')
    }
  }

  private async registerPartnerEmployee(token: string, employee: { id: string; name: string }) {
    await partnerRequest(token, 'users', z.unknown(), 'POST', {
      users: [{ id: employee.id, name: employee.name.slice(0, 150) }],
    })
  }

  private iframeUrl(url: string) {
    const parsed = new URL(url)
    if (parsed.origin !== `https://${parsed.hostname}` || !parsed.hostname.endsWith('.wazzup24.com')) throw new Error()
    return { url }
  }
}
