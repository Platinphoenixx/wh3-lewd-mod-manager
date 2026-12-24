import { expect, it } from 'vitest'
import { greetingDue } from './greeting'

it('greets once, from 24 to 27 December', () => {
  const on = (m: number, d: number, h = 12, y = 2026) => greetingDue(new Date(y, m - 1, d, h), false)
  expect([on(12, 23, 23), on(12, 24, 0), on(12, 27, 23), on(12, 28, 0), on(1, 1, 12, 2027), on(12, 25, 12, 2027)]).toEqual([false, true, true, false, false, false])
  expect(greetingDue(new Date(2026, 11, 25), true)).toBe(false)
})
