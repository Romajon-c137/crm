import { BadRequestException, NotFoundException } from '@nestjs/common'
import { decrypt } from 'src/common/crypto/ai-key-cipher'
import type { PrismaService } from 'src/common/services/prisma.service'
function fail(message: string): never {
  throw new BadRequestException(message)
}
export function templatePayload(form: Record<string, unknown>) {
  const { name, category, language, header, body, footer, buttons, samples } = form || {}
  const valid = (v: unknown, max: number): v is string =>
    typeof v === 'string' && v.length <= max && v === v.trim() && !/[\r\t]| {5}/.test(v)
  if (!valid(name, 512) || !/^[a-z0-9_]+$/.test(name)) fail('Название допускает a–z, цифры и _')
  if (
    typeof language !== 'string' ||
    typeof category !== 'string' ||
    !['ru', 'en_US', 'uz', 'kk'].includes(String(language)) ||
    !['UTILITY', 'MARKETING'].includes(String(category))
  )
    fail('Проверьте язык и категорию')
  if (!valid(body, 1024) || !body || ![header, footer].every((v) => valid(v, 60) && !/[{}\n]/.test(v)))
    fail('Проверьте текст, заголовок и подпись')
  const vars = (body as string).match(/{{\d+}}/g) || []
  if (
    /[{}]/.test(body.replace(/{{\d+}}/g, '')) ||
    /^{{|}}$|}}\s*{{/.test(body) ||
    vars.some((v, i) => v !== '{{' + (i + 1) + '}}')
  )
    fail('Вставьте переменные по порядку внутри текста, разделяя их словами')
  if (
    !Array.isArray(samples) ||
    samples.length !== vars.length ||
    samples.some((v) => !valid(v, 100) || !v || /[{}\n]/.test(v))
  )
    fail('Для каждой переменной нужен пример')
  if (
    !Array.isArray(buttons) ||
    buttons.length > 3 ||
    buttons.some((v) => !valid(v, 25) || !v || /[{}\n]/.test(v)) ||
    new Set(buttons.map((v) => v.toLowerCase())).size !== buttons.length
  )
    fail('Укажите разные названия кнопок')
  const components: Record<string, unknown>[] = []
  if (header) components.push({ type: 'HEADER', format: 'TEXT', text: header })
  components.push({ type: 'BODY', text: body, ...(vars.length ? { example: { body_text: [samples] } } : {}) })
  if (footer) components.push({ type: 'FOOTER', text: footer })
  if (buttons.length)
    components.push({ type: 'BUTTONS', buttons: buttons.map((text) => ({ type: 'QUICK_REPLY', text })) })
  return { name, category, language, components }
}
export async function templates(
  db: PrismaService,
  tenantId: string,
  input: { connectionId: string; action: string; form?: Record<string, unknown> },
) {
  const { connectionId, action, form } = input || {}
  if (typeof connectionId !== 'string' || !['list', 'create'].includes(action)) fail('Проверьте подключение')
  const c = await db.metaWhatsappConnection.findFirst({ where: { tenantId: tenantId, id: connectionId } })
  if (!c) throw new NotFoundException()

  const payload = action === 'create' ? templatePayload(form) : undefined
  const token = decrypt(c.encryptedToken, 'meta:' + tenantId + ':' + c.phoneNumberId)
  const url = new URL('https://graph.facebook.com/v25.0/' + encodeURIComponent(c.wabaId) + '/message_templates')
  const rows: unknown[] = []
  if (!payload)
    url.search = new URLSearchParams({
      fields: 'id,name,language,status,category,components,rejected_reason',
      limit: '100',
    }).toString()
  for (let page = 0; page < 5; page++) {
    const data = await fetch(url, {
      method: payload ? 'POST' : 'GET',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    })
      .then((r) => r.json())
      .catch(() => fail('Нет ответа Meta. Обновите список перед повторной отправкой.'))
    if (data.error)
      fail(
        'Meta #' +
          data.error.code +
          ' ' +
          (data.error.error_user_msg || data.error.error_user_title || 'Проверьте права доступа и поля шаблона.').slice(
            0,
            400,
          ),
      )
    if (payload) {
      if (!data.id) fail('Meta не вернула ID. Обновите список.')
      return { id: data.id, status: data.status }
    }
    if (!Array.isArray(data.data)) fail('Не удалось прочитать список Meta')
    rows.push(...data.data)
    if (!data.paging?.next || !data.paging.cursors?.after) return { rows }
    url.searchParams.set('after', data.paging.cursors.after)
  }
  return { rows, truncated: true }
}
