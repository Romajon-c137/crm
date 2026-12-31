import { z } from 'zod'
const media = z.object({ file_id: z.string(), file_name: z.string().optional(), mime_type: z.string().optional() })
const event = z.object({
  chat: z.object({ type: z.literal('private'), id: z.int().positive() }),
  message_id: z.int().positive(),
  date: z.int().positive(),
  edit_date: z.int().optional(),
  from: z
    .object({ first_name: z.string(), last_name: z.string().optional(), username: z.string().optional() })
    .optional(),
  text: z.string().optional(),
  caption: z.string().optional(),
  photo: z.array(media).optional(),
  video: media.optional(),
  animation: media.optional(),
  voice: media.optional(),
  audio: media.optional(),
  document: media.optional(),
  video_note: media.optional(),
  sticker: media.optional(),
  contact: z.object({ phone_number: z.string(), first_name: z.string() }).optional(),
  location: z.object({ latitude: z.number(), longitude: z.number() }).optional(),
  reply_to_message: z.object({ text: z.string().optional(), caption: z.string().optional() }).optional(),
})
export function normalize(input: unknown) {
  const m = event.safeParse(input).data
  if (!m) return
  const image = m.photo?.at(-1)
  const video = m.video ?? m.video_note ?? m.animation
  const file = image ?? video ?? m.voice ?? m.audio ?? m.document ?? m.sticker
  const kind = image ? 'image' : video ? 'video' : m.voice || m.audio ? 'audio' : file ? 'document' : 'text'
  const mime = image ? 'image/jpeg' : m.voice ? 'audio/ogg' : video ? 'video/mp4' : file?.mime_type
  const text =
    m.text ??
    m.caption ??
    (m.contact
      ? m.contact.first_name + ' ' + m.contact.phone_number
      : m.location
        ? 'https://maps.google.com/?q=' + m.location.latitude + ',' + m.location.longitude
        : '')
  return {
    peer: String(m.chat.id),
    externalId: m.message_id,
    version: m.edit_date ?? m.date,
    sentAt: new Date(m.date * 1000),
    name: [m.from?.first_name, m.from?.last_name, m.from?.username && '@' + m.from.username]
      .filter(Boolean)
      .join(' ')
      .slice(0, 150),
    text,
    quote: (m.reply_to_message?.text ?? m.reply_to_message?.caption)?.slice(0, 200),
    kind: text || file ? kind : 'unknown',
    mime,
    fileId: file?.file_id,
    filename: file?.file_name,
  }
}
