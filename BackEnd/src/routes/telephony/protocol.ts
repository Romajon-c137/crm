import { BadRequestException, UnauthorizedException } from '@nestjs/common'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'

const identifier = z.string().regex(/^[a-zA-Z0-9_.:-]{1,128}$/)
const callEvent = z
  .object({
    callId: identifier,
    eventId: identifier,
    phase: z.enum(['ringing', 'answered', 'ended']),
    phone: z.string().regex(/^\+?[0-9]{7,15}$/),
    extension: z
      .string()
      .regex(/^\d{2,6}$/)
      .optional(),
    direction: z.enum(['inbound', 'outbound']),
    at: z.iso.datetime(),
  })
  .strict()

export function verifyEvent(id: string, key: string, time: string, signature: string, raw: unknown, now?: number) {
  const result = callEvent.safeParse(verifyPayload(id, key, time, signature, raw, now))
  if (!result.success) throw new BadRequestException('Invalid call event')
  return result.data
}

export function verifyPayload(
  id: string,
  key: string,
  time: string,
  signature: string,
  raw: unknown,
  now = Math.floor(Date.now() / 1000),
  limit = 2048,
) {
  if (
    typeof raw !== 'string' ||
    raw.length > limit ||
    !/^\d{1,12}$/.test(time) ||
    Math.abs(now - Number(time)) > 300 ||
    !/^[a-f0-9]{64}$/.test(signature)
  )
    throw new UnauthorizedException()
  const expected = createHmac('sha256', key)
    .update(id + '.' + time + '.' + raw)
    .digest()
  if (!timingSafeEqual(expected, Buffer.from(signature, 'hex'))) throw new UnauthorizedException()
  try {
    return JSON.parse(raw) as unknown
  } catch {
    throw new BadRequestException('Invalid call event')
  }
}
