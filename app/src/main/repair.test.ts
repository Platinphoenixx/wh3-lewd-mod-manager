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
  writeJson: async (name: string, value: unknown) => { saved.set(name, JSON.stringify(value)) },
  changeJson: async (name: string, fallback: unknown, change: (now: unknown) => unknown) => { const v = change(saved.has(name) ? JSON.parse(saved.get(name)!) : fallback); saved.set(name, JSON.stringify(v)); return v }
}))
// Recipes for packs of the test, as recipe.ts would find them: what they make is written by the test.
const recipe = vi.hoisted(() => ({ id: 'r', game: '9.0.6', packs: [{ file: 'main.pack', size: 0 }, { file: 'assets.pack', size: 0 }], files: [], data: '' }))
type Info = { by: string; stops?: boolean; votes?: { up: number; down: number } }
const others = vi.hoisted(() => ({ list: [] as (typeof recipe)[], info: {} as Record<string, unknown>, proven: ['old-table.pack'], own: [] as string[] }))
vi.mock('./recipe', () => {
  type P = { file: string; size: number }
  const packsFor = (r: typeof recipe, packs: P[]) => { const own = packs.filter((p) => r.packs.some((x) => x.file === p.file && x.size === p.size)); return own.length === r.packs.length ? own : null }
  return {
    packsFor, loadRecipes: async () => {}, tableIsEnough: (f: string) => others.proven.includes(f), needsRecipe: (f: string) => others.own.includes(f), notForRecipe: (packs: InstalledPack[]) => packs.filter((p) => p.source === 'workshop' && others.own.includes(p.file)), recipeInfo: (id: string) => others.info[id],
    knownRecipe: (id: string) => [recipe, ...others.list].find((r) => r.id === id),
    applyRecipe: async (r: typeof recipe) => [{ path: 'script/fixed.lua', data: Buffer.from(r.id) }],
    fittingRecipes: async (packs: P[]) => [recipe, ...others.list].flatMap((r) => { const own = packsFor(r, packs); return own ? [{ recipe: r, packs: own }] : [] })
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

test('a mod with a recipe of the app\'s own: the table alone, repaired before there was one, counts no more', async () => {
  game(1)
  others.own = ['main.pack', 'assets.pack']
  const main = pack([{ path: 'script/x.lua', data: Buffer.from('x') }], 'main.pack')
  const assets = pack([{ path: `${T}/a`, data: table(0, rows) }], 'assets.pack')
  const scan = async () => { const s = [{ ...main }, { ...assets }] as InstalledPack[]; await markOldPacks(s, dir); return s }
  saved.set('repairs.json', JSON.stringify({ [assets.path]: { size: assets.size, mtime: assets.mtime } })) // app 0.8 to 1.0.1
  recipe.packs = [{ file: 'main.pack', size: main.size }, { file: 'assets.pack', size: assets.size }]
  expect((await scan()).map((p) => [p.old, p.repaired, p.recipe?.id])).toEqual([['repairable', undefined, 'r'], ['repairable', undefined, 'r']])
  await setRepair(await scan(), true)
  expect((await scan()).map((p) => [p.repaired, p.recipe?.id])).toEqual([[true, 'r'], [true, 'r']])
  // Another version of the mod, which the recipe does not fit: the table alone is known not to be enough.
  saved.delete('repairs.json')
  recipe.packs[0].size++
  let s = await scan()
  expect(s.map((p) => [p.old, p.recipe, p.differs])).toEqual([[undefined, undefined, undefined], ['broken', undefined, undefined]]) // the player's own files in the data folder
  s = s.map((p, i) => ({ ...p, old: undefined, source: 'workshop', steamId: String(i + 1) }))
  await markOldPacks(s, dir)
  expect(s.map((p) => p.differs)).toEqual([true, true])
  expect(oldMods(s, () => 'mod:x', () => 'X').map((m) => [m.state, m.again])).toEqual([['broken', ['1', '2']]])
  others.own = []
})

test('community fixes: one that nobody rated gives way to the app\'s own repair of the table, a good one does not; a mod that starts is only offered it', async () => {
  game(1)
  const old = pack([{ path: `${T}/c`, data: table(0, rows) }], 'old-table.pack')
  const starts = pack([{ path: 'script/q.lua', data: Buffer.from('q') }], 'starts.pack')
  const one = (id: string, p: InstalledPack) => ({ ...recipe, id, packs: [{ file: p.file, size: p.size }] })
  others.list = [one('c1', old), one('c2', old), one('c3', starts)]
  const info: Record<string, Info> = { c1: { by: 'Ann', stops: true }, c2: { by: 'Bob', stops: true }, c3: { by: 'Cy' } }
  others.info = info
  const scan = async () => { const s = [{ ...old }, { ...starts }] as InstalledPack[]; await markOldPacks(s, dir); return s }
  let s = await scan()
  expect(s.map((p) => [p.old, p.recipe?.id, p.recipe?.by])).toEqual([['repairable', undefined, undefined], [undefined, 'c3', 'Cy']])
  info.c1.votes = { up: 5, down: 1 }
  expect((await scan())[0].recipe).toEqual({ id: 'c1', game: '9.0.6', by: 'Ann' })
  // In use it stays, whatever others say; when the game still stops on it, the next one is offered.
  await setRepair([(await scan())[0]], true)
  info.c1.votes = { up: 1, down: 1 }
  s = await scan()
  expect([s[0].repaired, s[0].recipe?.id]).toEqual([true, 'c1'])
  await repairFailed([s[0]])
  s = await scan()
  expect([s[0].old, s[0].repaired, s[0].recipe]).toEqual(['repairable', undefined, undefined]) // the table again
  await setRepair([s[0]], true)
  await repairFailed([(await scan())[0]])
  expect((await scan())[0].recipe?.id).toBe('c2')
  await setRepair([(await scan())[0]], true)
  await repairFailed([(await scan())[0]])
  expect((await scan())[0].old).toBe('broken')
  // The app's repair was never tried with the mod: the fix somebody tested comes first.
  others.proven = []
  saved.delete('repairs.json')
  info.c2.votes = undefined
  expect((await scan())[0].recipe?.id).toBeDefined()
  // The one in use is taken back by its sender: the next can take its place.
  await setRepair([(await scan())[0]], true, 'c2')
  expect((await scan())[0].repaired).toBe(true)
  others.list = others.list.filter((x) => x.id !== 'c2')
  const gone = (await scan())[0]
  expect([gone.recipe?.id, gone.repaired]).toEqual(['c1', undefined])
  // A chosen one, and back.
  await setRepair([(await scan())[1]], true, 'c3')
  expect((await scan())[1].repaired).toBe(true)
  expect((await withRepairs(await scan(), dir)).map((p) => p.file)).toEqual(['old-table.pack', 'wh3lmm_repair_starts.pack', 'starts.pack'])
  await setRepair([(await scan())[1]], false)
  expect((await scan())[1].repaired).toBeUndefined()
  others.list = []
})
