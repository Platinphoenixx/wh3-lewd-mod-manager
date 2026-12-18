import { mkdtempSync, rmSync, statSync, utimesSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeEach, expect, test, vi } from 'vitest'
import type { InstalledPack } from '@shared/api'
import { buildModList } from '@shared/launch'
import { markFor } from '@shared/dbstop'
import { oldMods } from '@shared/repair'

const saved = vi.hoisted(() => new Map<string, string>())
vi.mock('./store', () => ({
  readJson: async (name: string, fallback: unknown) => (saved.has(name) ? JSON.parse(saved.get(name)!) : fallback),
  writeJson: async (name: string, value: unknown) => { saved.set(name, JSON.stringify(value)) }
}))
// A recipe for two packs, the second with an old table: what it makes is written by the test.
const recipe = vi.hoisted(() => ({ id: 'r', game: '9.0.6', packs: [{ file: 'main.pack', size: 0 }, { file: 'assets.pack', size: 0 }], files: [], data: '' }))
vi.mock('./recipe', () => {
  const has = (p: { file: string; size: number }) => recipe.packs.some((x) => x.file === p.file && x.size === p.size)
  const packsFor = (_r: unknown, packs: { file: string; size: number }[]) => { const own = packs.filter(has); return own.length === 2 ? own : null }
  return {
    recipeFor: (p: { file: string; size: number }) => (has(p) ? recipe : undefined), packsFor,
    applyRecipe: async () => [{ path: 'script/fixed.lua', data: Buffer.from('fixed') }],
    fittingRecipes: async (packs: { file: string; size: number }[]) => { const own = packsFor(recipe, packs); return own ? [{ recipe, packs: own }] : [] }
  }
})
import { buildPack, inspectPack, markOldPacks, repairFailed, repairTable, setRepair, tableHead, withRepairs } from './repair'

const dir = mkdtempSync(join(tmpdir(), 'wh3lmm-repair-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
beforeEach(() => saved.delete('repairs.json'))

const T = 'db/land_units_to_unit_abilites_junctions_tables'
const str = (s: string) => { const b = Buffer.from(s); const l = Buffer.alloc(2); l.writeUInt16LE(b.length); return Buffer.concat([l, b]) }
const num = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b }
/** A table as mods have it: with its GUID, version 0 without a version mark (as RPFM and the game's tools write it). */
const table = (version: number, rows: string[][], guid = true) => Buffer.concat([
  ...(guid ? [Buffer.from([0xfd, 0xfe, 0xfc, 0xff, 36, 0]), Buffer.from('a'.repeat(36), 'utf16le')] : []),
  ...(version ? [Buffer.from([0xfc, 0xfd, 0xfe, 0xff]), num(version)] : []), Buffer.from([1]), num(rows.length), ...rows.flat().map(str)])
const rows = [['shield_wall', 'some_spearmen'], ['größe', 'x']]

let n = 0
function pack(files: { path: string; data: Buffer }[], name = `m${++n}.pack`): InstalledPack {
  const path = join(dir, name)
  writeFileSync(path, buildPack(files))
  const s = statSync(path)
  return { file: name, source: 'data', path, size: s.size, mtime: s.mtimeMs }
}
const game = (version: number) => pack([{ path: `${T}/data__`, data: table(version, [['a', 'b', ...(version ? ['*'] : [])]]) }], 'db.pack')

test('writes the old table again with a culture for every row, and nothing else', () => {
  const fixed = repairTable(table(0, rows))!
  expect(tableHead(fixed)).toEqual({ version: 1, rows: 2, at: 13 })
  expect(fixed).toEqual(table(1, rows.map((r) => [...r, '*']), false))
  expect(repairTable(table(0, rows, false))).toEqual(fixed) // with or without a GUID, the same bytes
  expect(repairTable(table(1, [['a', 'b', '*']]))).toBeNull() // current: nothing to repair
  expect(repairTable(Buffer.concat([table(0, rows), Buffer.from([7])]))).toBeNull() // not the table it takes it for
  expect(repairTable(table(0, rows).subarray(0, -3))).toBeNull()
})

test('tells packs the game stops on from the rest', async () => {
  expect(await inspectPack(pack([{ path: `${T}/x`, data: table(0, rows) }]).path)).toBe('repairable')
  expect(await inspectPack(pack([{ path: `${T}/x`, data: table(0, []) }]).path)).toBeNull() // an empty table stops nothing
  expect(await inspectPack(pack([{ path: `${T}/x`, data: table(1, [['a', 'b', '*']]) }]).path)).toBeNull()
  expect(await inspectPack(pack([{ path: 'script/x.lua', data: Buffer.from('x') }]).path)).toBeNull()
  const worse = { path: 'db/cdir_military_generator_unit_qualities_tables/x', data: table(1, [['g', 'u']]) }
  expect(await inspectPack(pack([worse, { path: `${T}/x`, data: table(0, rows) }]).path)).toBe('broken')
})

test('a repaired pack is loaded with its new table right above it, until the mod is updated', async () => {
  game(1)
  const old = pack([{ path: `${T}/formations`, data: table(0, rows) }, { path: 'script/x.lua', data: Buffer.from('x') }], '!formations.pack')
  const fine = pack([{ path: 'script/y.lua', data: Buffer.from('y') }])
  const scan = () => [fine, old].map(({ old: _o, repaired: _r, ...p }) => ({ ...p }) as InstalledPack)

  let s = scan()
  await markOldPacks(s, dir)
  expect(s.map((p) => [p.old, p.repaired])).toEqual([[undefined, undefined], ['repairable', undefined]])
  expect(await withRepairs(s, dir)).toEqual(s) // not asked for: loaded as it is

  await setRepair([s[1]], true)
  await markOldPacks((s = scan()), dir)
  expect(s[1].repaired).toBe(true)
  const list = await withRepairs(s, dir)
  expect(list.map((p) => p.file)).toEqual([fine.file, 'wh3lmm_repair_!formations.pack', '!formations.pack'])
  expect(readFileSync(list[1].path)).toEqual(buildPack([{ path: `${T}/formations`, data: repairTable(table(0, rows))! }]))
  const text = buildModList(list)
  expect(text).toContain(`add_working_directory "${dir.replace(/\\/g, '/')}/wh3lmm_repairs";`)
  expect(text.indexOf('wh3lmm_repair_!')).toBeLessThan(text.indexOf('mod "!formations.pack"'))

  // The author updates the mod: another file, so the repair no longer holds, and a fixed table needs none.
  utimesSync(old.path, new Date(), new Date(old.mtime + 5000))
  const updated = { ...scan()[1], mtime: statSync(old.path).mtimeMs }
  await markOldPacks([updated], dir)
  expect([updated.old, updated.repaired]).toEqual(['repairable', undefined])

  await setRepair([s[1]], false)
  utimesSync(old.path, new Date(), new Date(old.mtime))
  await markOldPacks((s = scan()), dir)
  expect(s[1].repaired).toBeUndefined()
  await withRepairs(s, dir)
  expect(existsSync(join(dir, 'wh3lmm_repairs'))).toBe(false) // the last start's repairs are gone
})

test('a repair that did not help is not offered again; a game from before 9.0 needs none', async () => {
  game(1)
  const old = pack([{ path: `${T}/x`, data: table(0, rows) }])
  const again = () => ({ file: old.file, source: old.source, path: old.path, size: old.size, mtime: old.mtime }) as InstalledPack
  await setRepair([old], true)
  await repairFailed([old])
  let p = again()
  await markOldPacks([p], dir)
  expect([p.old, p.repaired]).toEqual(['broken', undefined])
  game(0)
  await markOldPacks([(p = again())], dir)
  expect(p.old).toBeUndefined()
})

test('the loaded mods the question before ▶ Play names', () => {
  const p = (file: string, old?: InstalledPack['old'], repaired?: boolean): InstalledPack => ({ file, source: 'data', path: file, size: 1, mtime: 1, old, repaired })
  const packs = [p('a.pack', 'repairable'), p('b1.pack', 'repairable'), p('b2.pack', 'broken'), p('c.pack'), p('d.pack', 'repairable', true), p('own.pack', 'repairable')]
  const key: Record<string, string> = { 'a.pack': 'mod:a', 'b1.pack': 'mod:b', 'b2.pack': 'mod:b', 'd.pack': 'mod:d' }
  expect(oldMods(packs, (x) => key[x.file], (k) => k).map((m) => [m.key, m.state, m.packs.length])).toEqual([['mod:a', 'repairable', 1], ['mod:b', 'broken', 2], ['pack:own.pack', 'repairable', 1]])
})

test('a stop on the repair is a stop on the mod', () => {
  const mark = markFor({ at: 1, pack: 'wh3lmm_repair_x.pack', badMods: [] }, 'p', [{ key: 'mod:x', name: 'X', paths: ['D:/w/x.pack'] }])
  expect(mark.key).toBe('mod:x')
})

test('a mod with a recipe: one repair above its packs, and an earlier failed table repair does not count', async () => {
  game(1)
  const main = pack([{ path: 'script/x.lua', data: Buffer.from('x') }], 'main.pack')
  const assets = pack([{ path: `${T}/a`, data: table(0, rows) }], 'assets.pack')
  recipe.packs = [{ file: 'main.pack', size: main.size }, { file: 'assets.pack', size: assets.size }]
  const scan = () => [{ ...main }, { ...assets }, pack([], 'other.pack')]
  let s = scan()
  saved.set('repairs.json', JSON.stringify({ [assets.path]: { size: assets.size, mtime: assets.mtime, failed: true } })) // app 0.8 tried the table alone
  await markOldPacks(s, dir)
  expect(s.map((p) => [p.old, p.repaired, p.recipe?.game])).toEqual([['repairable', undefined, '9.0.6'], ['repairable', undefined, '9.0.6'], [undefined, undefined, undefined]])
  await setRepair(s.filter((p) => p.old), true)
  await markOldPacks((s = scan()), dir)
  const list = await withRepairs([s[2], s[1], s[0]], dir)
  expect(list.map((p) => p.file)).toEqual(['other.pack', 'wh3lmm_repair_assets.pack', 'assets.pack', 'main.pack'])
  expect((await withRepairs([s[0]], dir)).map((p) => p.file)).toEqual(['main.pack']) // the other half is not in the list
  await repairFailed(s.filter((p) => p.repaired))
  await markOldPacks((s = scan()), dir)
  expect(s.map((p) => p.old)).toEqual(['broken', 'broken', undefined])
})
