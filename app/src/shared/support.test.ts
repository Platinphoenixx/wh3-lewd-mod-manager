import { expect, it } from 'vitest'
import { supportAsked, supportDue } from './support'

const DAY = 24 * 3600 * 1000
const T = Date.UTC(2026, 11, 18)

it('asks after a good session, then not for 90 days', () => {
  const ask = supportDue(T, {}, false, [], false)
  expect(ask).toEqual({ kind: 'ran' })
  const s = supportAsked(T, {}, ask!)
  expect(supportDue(T + 89 * DAY, s, false, [], false)).toBeNull()
  expect(supportDue(T + 90 * DAY, s, false, [], false)).toEqual({ kind: 'ran' })
})

it('asks about a repaired mod once, at most every 30 days', () => {
  const ask = supportDue(T, { last: T - 31 * DAY }, false, ['Miao Alchemy'], false)
  expect(ask).toEqual({ kind: 'repaired', mods: ['Miao Alchemy'] })
  const s = supportAsked(T, {}, ask!)
  expect(supportDue(T + 5 * DAY, s, false, ['Formations 3'], false)).toBeNull()
  expect(supportDue(T + 40 * DAY, s, false, ['Miao Alchemy'], false)).toBeNull()
  expect(supportDue(T + 40 * DAY, s, false, ['Miao Alchemy', 'Formations 3'], false)).toEqual({ kind: 'repaired', mods: ['Formations 3'] })
})

it('never asks a supporter, nor who said no for good', () => {
  for (const supporter of [true, null]) expect(supportDue(T, {}, supporter, ['Miao Alchemy'], false)).toBeNull()
  expect(supportDue(T, { done: true }, false, ['Miao Alchemy'], false)).toBeNull()
})

it('keeps the promise of earlier versions ("only once")', () => {
  expect(supportDue(T, {}, false, [], true)).toBeNull()
  expect(supportDue(T, {}, false, ['Miao Alchemy'], true)).toEqual({ kind: 'repaired', mods: ['Miao Alchemy'] })
})
