import { Controller, Get, Header, NotFoundException, Param, StreamableFile } from '@nestjs/common'
import { createHmac, timingSafeEqual } from 'node:crypto'
import env from 'src/common/config'
import { PrismaService } from 'src/common/services/prisma.service'

function signature(id: string, expires: string, name: string) {
  return createHmac('sha256', Buffer.from(env.AI_KEY_ENCRYPTION_SECRET, 'base64'))
    .update(JSON.stringify(['whatsapp-asset', id, expires, name]))
    .digest('hex')
}

export function assetUrl(id: string, name: string) {
  // Socket refetches must not replace the audio src while a note is playing.
  const hour = 60 * 60 * 1000
  const expires = String((Math.floor(Date.now() / hour) + 6) * hour)
  const filename = encodeURIComponent(name)
  return new URL(
    '/api/wazzup/media/' + id + '/' + expires + '/' + signature(id, expires, name) + '/' + filename,
    env.FRONTEND_URL,
  ).href
}

// Wazzup fetches the attachment without a CRM session. Only the exact signed path is valid.
@Controller('wazzup/media')
export class WazzupAssetController {
  constructor(private readonly prisma: PrismaService) {}

  @Get(':id/:expires/:token/:name')
  @Header('Cache-Control', 'private, no-store')
  @Header('X-Content-Type-Options', 'nosniff')
  @Header('Content-Security-Policy', "default-src 'none'; sandbox")
  @Header('Cross-Origin-Resource-Policy', 'cross-origin')
  async download(
    @Param('id') id: string,
    @Param('expires') expires: string,
    @Param('token') token: string,
    @Param('name') name: string,
  ) {
    if (
      !/^\d{13}$/.test(expires) ||
      Number(expires) <= Date.now() ||
      !/^[a-f0-9]{64}$/.test(token) ||
      !timingSafeEqual(Buffer.from(token), Buffer.from(signature(id, expires, name)))
    )
      throw new NotFoundException()
    const asset = await this.prisma.wazzupAsset.findFirst({
      where: { id, tenant: { status: 'ACTIVE' } },
      select: { data: true, mime: true },
    })
    if (!asset) throw new NotFoundException()
    const disposition = asset.mime === 'application/pdf' ? 'attachment' : 'inline'
    return new StreamableFile(Buffer.from(asset.data), {
      type: asset.mime,
      disposition: disposition + "; filename*=UTF-8''" + encodeURIComponent(name),
    })
  }
}
