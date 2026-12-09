import { z } from 'zod'

export const maxFileBytes = 10 * 1024 * 1024
const id = z.string().min(1).max(100)
const unique = <T>(values: T[]) => new Set(values).size === values.length
const scope = {
  name: z.string().trim().min(1).max(100),
  hint: z.string().trim().max(300).default(''),
  order: z.number().int().min(0).max(9999).default(0),
  roles: z.array(id).max(100).refine(unique).default([]),
  pipelines: z.array(id).max(100).refine(unique).default([]),
  showEmpty: z.boolean().default(true),
  archived: z.boolean().default(false),
}
const option = z.object({
  id: z.uuid(),
  label: z.string().trim().min(1).max(100),
  archived: z.boolean().default(false),
})
export const fieldInput = z.discriminatedUnion('type', [
  z.object({ ...scope, type: z.literal('STRING') }),
  z.object({
    ...scope,
    type: z.literal('LIST'),
    multiple: z.boolean().default(false),
    options: z
      .array(option)
      .min(1)
      .max(100)
      .refine((items) => unique(items.map((item) => item.id))),
  }),
  z.object({ ...scope, type: z.literal('DATE') }),
  z.object({ ...scope, type: z.literal('DATETIME') }),
  z.object({
    ...scope,
    type: z.literal('FILE'),
    extensions: z
      .array(z.string().regex(/^[a-z0-9]{1,12}$/))
      .max(30)
      .refine(unique)
      .default([]),
    maxBytes: z.number().int().min(1).max(maxFileBytes).default(maxFileBytes),
  }),
  z
    .object({
      ...scope,
      type: z.literal('NUMBER'),
      precision: z.number().int().min(0).max(8).default(2),
      min: z.number().optional(),
      max: z.number().optional(),
    })
    .refine((field) => field.min === undefined || field.max === undefined || field.min <= field.max),
  z.object({ ...scope, type: z.literal('BOOLEAN') }),
])

export type FieldInput = z.infer<typeof fieldInput>
export type ScalarFieldValue = string | string[] | number | boolean

export function validFieldValue(field: FieldInput, value: unknown, previous?: unknown): value is ScalarFieldValue {
  switch (field.type) {
    case 'STRING':
      return (
        typeof value === 'string' &&
        value.trim().length > 0 &&
        value.length <= 1000 &&
        !/[\r\n]/.test(value) &&
        !value.includes(String.fromCharCode(0))
      )
    case 'DATE':
      return z.iso.date().safeParse(value).success
    case 'DATETIME':
      return z.iso.datetime({ offset: true }).safeParse(value).success && Number.isFinite(Date.parse(value as string))
    case 'BOOLEAN':
      return typeof value === 'boolean'
    case 'NUMBER': {
      if (typeof value !== 'number' || !Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER)
        return false
      const [digits, exponent = '0'] = String(value).split('e')
      const fraction = (digits.split('.')[1]?.length ?? 0) - Number(exponent)
      return fraction <= field.precision && value >= (field.min ?? -Infinity) && value <= (field.max ?? Infinity)
    }
    case 'LIST': {
      const items = field.multiple ? value : [value]
      const oldItems = Array.isArray(previous) ? previous : [previous]
      return (
        Array.isArray(items) &&
        items.length > 0 &&
        unique(items) &&
        items.every((item) =>
          field.options.some((option) => option.id === item && (!option.archived || oldItems.includes(item))),
        )
      )
    }
    case 'FILE':
      return false
  }
}
