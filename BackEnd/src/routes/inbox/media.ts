import { BadRequestException, ServiceUnavailableException } from '@nestjs/common'
import { spawn } from 'node:child_process'

export const maxMediaBytes = 10 * 1024 * 1024
type Upload = Pick<Express.Multer.File, 'buffer' | 'mimetype' | 'originalname'>
export type Media = { assetId?: string; url: string; name: string; mimetype: string; size: number; type: string }
export type SendOptions = { crmMessageId?: string; media?: Media; replyToMessageId?: string; authorId?: string }

// Restrict ffmpeg to an in-memory input with an explicit demuxer. No remote or local file access.
function voiceOgg(input: Buffer, format: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const proc = spawn(
      process.env.FFMPEG_PATH || 'ffmpeg',
      [
        '-nostdin',
        '-v',
        'error',
        '-protocol_whitelist',
        'pipe',
        '-f',
        format,
        '-i',
        'pipe:0',
        '-vn',
        '-t',
        '300',
        '-ac',
        '1',
        '-ar',
        '48000',
        '-c:a',
        'libopus',
        '-b:a',
        '64k',
        '-application',
        'voip',
        '-f',
        'ogg',
        'pipe:1',
      ],
      { windowsHide: true, timeout: 45000, stdio: ['pipe', 'pipe', 'ignore'] },
    )
    const chunks: Buffer[] = []
    proc.on('error', () => reject(new ServiceUnavailableException('Voice encoder unavailable')))
    proc.stdout.on('data', (chunk: Buffer) => chunks.push(chunk))
    proc.stdin.on('error', () => proc.kill())
    proc.on('close', (code) => {
      const buffer = Buffer.concat(chunks)
      if (code !== 0 || !buffer.includes('OpusHead') || !buffer.subarray(0, 4).equals(Buffer.from('OggS')))
        return reject(new BadRequestException('Invalid recording'))
      resolve(buffer)
    })
    proc.stdin.end(input)
  })
}

export async function prepareMedia(file: Upload, voice: boolean) {
  const { buffer, originalname } = file
  if (!buffer.length || buffer.length > maxMediaBytes) throw new BadRequestException('Invalid file size')
  const mime = file.mimetype.split(';')[0].toLowerCase()
  const starts = (hex: string) => buffer.subarray(0, hex.length / 2).toString('hex') === hex
  const mp4 = buffer.toString('ascii', 4, 8) === 'ftyp'
  const webm = starts('1a45dfa3')
  const ogg = starts('4f676753')
  if (voice) {
    const format = webm ? 'matroska' : ogg ? 'ogg' : mp4 ? 'mov' : ''
    if (!format || !mime.startsWith('audio/')) throw new BadRequestException('Unsupported recording')
    return { buffer: await voiceOgg(buffer, format), mimetype: 'audio/ogg', type: 'voice', name: 'voice.ogg' }
  }
  const formats: Record<string, [boolean, string, string]> = {
    'image/jpeg': [starts('ffd8ff'), 'image', 'jpg'],
    'image/png': [starts('89504e470d0a1a0a'), 'image', 'png'],
    'image/webp': [starts('52494646') && buffer.toString('ascii', 8, 12) === 'WEBP', 'image', 'webp'],
    'image/gif': [starts('47494638'), 'image', 'gif'],
    'application/pdf': [starts('255044462d'), 'document', 'pdf'],
    'video/mp4': [mp4, 'video', 'mp4'],
    'video/webm': [webm, 'video', 'webm'],
    'audio/mpeg': [starts('494433') || (buffer[0] === 255 && (buffer[1] & 224) === 224), 'audio', 'mp3'],
    'audio/ogg': [ogg, 'audio', 'ogg'],
    'audio/mp4': [mp4, 'audio', 'm4a'],
  }
  const format = formats[mime]
  if (!format?.[0]) throw new BadRequestException('Unsupported attachment')
  const name =
    (originalname
      .split(/[\\/]/)
      .pop()
      ?.replace(/\.[^.]*$/, '')
      .replace(/[^\p{L}\p{N} _-]/gu, '')
      .trim()
      .slice(0, 90) || 'file') +
    '.' +
    format[2]
  return { buffer, mimetype: mime, type: format[1], name }
}
