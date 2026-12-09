import { fieldInput, validFieldValue } from './deal-fields.model'

const base = { name: 'Field' }

describe('deal field values', () => {
  it('keeps false and zero as filled values', () => {
    expect(validFieldValue(fieldInput.parse({ ...base, type: 'BOOLEAN' }), false)).toBe(true)
    expect(validFieldValue(fieldInput.parse({ ...base, type: 'NUMBER', precision: 0 }), 0)).toBe(true)
  })

  it('distinguishes a calendar date from a timestamp', () => {
    const date = fieldInput.parse({ ...base, type: 'DATE' })
    expect(validFieldValue(date, '2024-02-29')).toBe(true)
    expect(validFieldValue(date, '2025-02-29')).toBe(false)
    expect(validFieldValue(date, '2024-02-29T00:00:00Z')).toBe(false)
    expect(validFieldValue(fieldInput.parse({ ...base, type: 'DATETIME' }), '2024-02-29T00:00:00Z')).toBe(true)
  })

  it('enforces decimal precision and ranges', () => {
    const number = fieldInput.parse({ ...base, type: 'NUMBER', precision: 2, min: -2, max: 5 })
    expect(validFieldValue(number, 1.23)).toBe(true)
    expect(validFieldValue(number, 1.234)).toBe(false)
    expect(validFieldValue(number, 5.01)).toBe(false)
    expect(validFieldValue(number, '1.23')).toBe(false)
  })

  it('only accepts configured list options and prevents duplicate selections', () => {
    const id = '4c027f08-b652-4002-a947-d193e76146cc'
    const list = fieldInput.parse({ ...base, type: 'LIST', multiple: true, options: [{ id, label: 'Option' }] })
    expect(validFieldValue(list, [id])).toBe(true)
    expect(validFieldValue(list, [id, id])).toBe(false)
    expect(validFieldValue(list, ['unknown'])).toBe(false)
    expect(validFieldValue(list, id)).toBe(false)
  })
})
