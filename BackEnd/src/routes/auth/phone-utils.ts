import { BadRequestException } from '@nestjs/common'
export const marker = '[Asoir ID]'
export function phoneNumber(value: string) {
  const raw = value.trim()
  if (!/^\+?[\d ()-]{8,28}$/.test(raw)) throw new BadRequestException('PHONE_INVALID')
  let n = raw.replace(/\D/g, '')
  if (!raw.startsWith('+') && /^0?\d{9}$/.test(n)) n = '996' + n.slice(-9)
  if (!/^[1-9]\d{7,14}$/.test(n)) throw new BadRequestException('PHONE_INVALID')
  return n
}
export const isSystemEcho = (text?: string | null) => Boolean(text?.trimStart().startsWith(marker))
