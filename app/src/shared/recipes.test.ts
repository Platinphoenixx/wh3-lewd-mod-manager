import { expect, test } from 'vitest'
import type { CommunityRecipe } from '@catalog/schema'
import { byRating, fileKind, kindsOf, lineChanges, offered, onlyData, rating } from './recipes'

const r = (p: Partial<CommunityRecipe>): CommunityRecipe => ({ id: 'r', modName: 'M', by: 'A', what: '', game: '9.0.6', packs: [], kinds: { tables: 1 }, size: 1, at: '2026-12-18', sha: 'x', ...p })

test('only tables and texts are taken for harmless', () => {
  const kinds: Record<string, string> = { 'db/units_tables/x': 'tables', 'DB/Units_Tables/data__': 'tables', 'text/db/a.loc': 'texts', 'script/campaign/mod/a.lua': 'scripts', 'db/units_tables/a.lua': 'scripts',
    'ui/common ui/x.twui.xml': 'ui', 'ui/a.png': 'other', 'db/x': 'other', 'db/a_tables/b/c': 'other', 'text/a.lua': 'scripts', 'text/a.txt': 'other', 'variantmeshes/a.variantmeshdefinition': 'other' }
  for (const [p, k] of Object.entries(kinds)) expect(fileKind(p), p).toBe(k === 'scripts' ? 'scripts' : k)
  expect(onlyData(kindsOf(['db/units_tables/x', 'text/a.loc']))).toBe(true)
  expect(onlyData(kindsOf(['db/units_tables/x', 'ui/a.twui.xml']))).toBe(false)
  expect(onlyData({})).toBe(false)
})

test('what players say decides what is offered, and which first', () => {
  expect([undefined, { up: 2, down: 0 }, { up: 3, down: 1 }, { up: 1, down: 3 }, { up: 3, down: 3 }].map(rating)).toEqual(['none', 'few', 'good', 'bad', 'few'])
  expect(offered(r({}))).toBe(true)
  expect(offered(r({ votes: { up: 0, down: 3 } }))).toBe(false)
  expect(offered(r({ ended: true, votes: { up: 9, down: 0 } }))).toBe(false)
  expect(offered(r({ kinds: { tables: 1, scripts: 1 } }))).toBe(false)
  expect(offered(r({ kinds: { scripts: 1 }, checked: true }))).toBe(true)
  const list = [r({ id: 'half', votes: { up: 2, down: 2 } }), r({ id: 'new' }), r({ id: 'newer', at: '2026-12-20' }), r({ id: 'good', votes: { up: 4, down: 1 } }), r({ id: 'best', votes: { up: 30, down: 1 } })]
  expect(list.sort(byRating).map((x) => x.id)).toEqual(['best', 'good', 'newer', 'new', 'half'])
})

test('a script, line by line', () => {
  expect(lineChanges('a\nb\nc\nd', 'a\nB\nc\nd\ne')).toEqual([{ at: 2, removed: ['b'], added: ['B'] }, { at: 5, removed: [], added: ['e'] }])
  expect(lineChanges('a\r\nb', 'a\nb')).toEqual([])
})
