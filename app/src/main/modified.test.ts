import { mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, test, vi } from 'vitest'
import type { GameScan, InstalledPack } from '@shared/api'
import { firstPicks, groupsOf, modifiedCopies, summaryOf, toHash, whoseIs, type Change, type ModifiedReport } from '@shared/modified'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir() }, net: {} }))
import { openAny } from './anytable'
import { newLoc, openLoc, writeLoc } from './dbtable'
import { modifiedReport, withPicked } from './modified'
import { readPackFile } from './pack'
import { makeRecipe } from './recipeMake'
import { buildPack } from './repair'

const dir = mkdtempSync(join(tmpdir(), 'wh3lmm-mine-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const scan = { packs: [], dataPath: null } as unknown as GameScan
const DAY = 86_400_000, T0 = Date.UTC(2026, 10, 1)
let n = 0
const pack = (files: Record<string, string | Buffer>, day = 0): string => {
  const path = join(dir, `${n++}.pack`)
  writeFileSync(path, buildPack(Object.entries(files).map(([p, d]) => ({ path: p, data: Buffer.from(d) }))))
  utimesSync(path, new Date(T0 + day * DAY), new Date(T0 + day * DAY))
  return path
}
// building_effects_junction_tables, version 3: building, effect, scope, value, damaged, ruined – the first two are the key
const TABLE = 'db/building_effects_junction_tables/mine'
const str = (s: string) => { const b = Buffer.from(s), l = Buffer.alloc(2); l.writeUInt16LE(b.length); return Buffer.concat([l, b]) }
const num = (v: number) => { const b = Buffer.alloc(4); b.writeFloatLE(v); return b }
type Row = [string, string, number]
const table = (rows: Row[], guid = false): Buffer => {
  const head = Buffer.alloc(5)
  head[0] = 1
  head.writeUInt32LE(rows.length, 1)
  return Buffer.concat([...(guid ? [Buffer.from([0xfd, 0xfe, 0xfc, 0xff, 1, 0, 65, 0])] : []), Buffer.from([0xfc, 0xfd, 0xfe, 0xff, 3, 0, 0, 0]), head, ...rows.flatMap(([a, b, v]) => [str(a), str(b), str('scope'), num(v), num(0), num(0)])])
}
const rowsOf = (b: Buffer) => openAny('building_effects_junction_tables', b)!.rows.map((r) => [r.values[0], r.values[1], Number(r.values[3])])
const loc = (texts: Record<string, string>) => writeLoc({ ...newLoc('text/a.loc'), texts: Object.entries(texts).map(([key, text]) => ({ key, text, mark: 0 })) })
const ids = (r: ModifiedReport, whose: Change['whose']) => r.files.flatMap((f) => f.changes.filter((c) => c.whose === whose).map((c) => c.id))
const taken = async (a: string, b: string, picks: string[], file: string, updated?: number, base?: string) => withPicked([a], b, updated, base, picks, (await modifiedReport([a], b, updated, base, scan)).stamp, scan, (p) => readPackFile(p, file))

test('the table the tests write is one the app reads', () => {
  expect(rowsOf(table([['a', 'x', 1.5]]))).toEqual([['a', 'x', 1.5]])
})

test('values and rows are taken one by one, the rest stays the original byte for byte', async () => {
  const a = table([['a', 'x', 1], ['b', 'x', 2], ['c', 'x', 3], ['d', 'x', 4]], true)
  const b = table([['a', 'x', 10], ['b', 'x', 20], ['d', 'x', 4], ['e', 'x', 5]])
  const [p, q] = [pack({ [TABLE]: a, 'script/same.lua': 'x' }), pack({ [TABLE]: b, 'script/same.lua': 'x' }, 1)]
  const r = await modifiedReport([p], q, T0, undefined, scan)
  expect(r.files.map((f) => f.path)).toEqual([TABLE])
  expect(r.files[0].changes.map((c) => [c.what, c.row, c.field ?? '', c.was, c.now, c.whose])).toEqual([
    ['value', 'a|x', 'value', '1', '10', 'yours'], ['value', 'b|x', 'value', '2', '20', 'yours'], ['gone', 'c|x', '', expect.any(String), undefined, 'yours'], ['added', 'e|x', '', undefined, expect.any(String), 'yours']])
  const [one, , gone, added] = firstPicks(r)
  const only = (await taken(p, q, [one], TABLE, T0))!
  expect(rowsOf(only)).toEqual([['a', 'x', 10], ['b', 'x', 2], ['c', 'x', 3], ['d', 'x', 4]])
  expect(only.subarray(0, 8)).toEqual(a.subarray(0, 8)) // the original's head
  expect(rowsOf((await taken(p, q, [gone, added], TABLE, T0))!)).toEqual([['a', 'x', 1], ['b', 'x', 2], ['d', 'x', 4], ['e', 'x', 5]])
  expect(await taken(p, q, firstPicks(r), TABLE, T0)).toEqual(b) // all of them: the modder's own file
  await expect(taken(p, q, [], TABLE, T0)).rejects.toThrow('Nothing is ticked.')
})

test('rows of one key stay apart', async () => {
  const [p, q] = [pack({ [TABLE]: table([['a', 'x', 1], ['a', 'x', 2]]) }), pack({ [TABLE]: table([['a', 'x', 1], ['a', 'x', 7], ['z', 'x', 1]]) })]
  const r = await modifiedReport([p], q, undefined, undefined, scan)
  expect(r.files[0].changes.map((c) => [c.row, c.was, c.now?.slice(0, 1)])).toEqual([['a|x #2', '2', '7'], ['z|x', undefined, 's']])
  expect(rowsOf((await taken(p, q, [r.files[0].changes[0].id], TABLE))!)).toEqual([['a', 'x', 1], ['a', 'x', 7]])
})

test('what an update brought is not taken for the modder’s: by the dates, or for certain with the version before', async () => {
  const before = { [TABLE]: table([['a', 'x', 1], ['b', 'x', 2], ['c', 'x', 3], ['old', 'x', 1]]), 'text/a.loc': loc({ k: 'one', l: 'two' }), 'script/a.lua': '1\n2\n3\n4\n5\n6\n7\n8\n9' }
  const now = { [TABLE]: table([['a', 'x', 1], ['b', 'x', 22], ['c', 'x', 33], ['new', 'x', 9]]), 'text/a.loc': loc({ k: 'one', l: 'TWO', m: 'new' }), 'script/a.lua': '1\n2\nauthor\n4\n5\n6\n7\n8\n9', 'script/new.lua': 'n' }
  const mine = { [TABLE]: table([['a', 'x', 11], ['b', 'x', 2], ['c', 'x', 333], ['old', 'x', 1]]), 'text/a.loc': loc({ k: 'ONE', l: 'two' }), 'script/a.lua': '1\n2\n3\n4\n5\n6\n7\nmine\n9' }
  const [z, p, q] = [pack(before), pack(now, 9), pack(mine, 5)]
  const guess = await modifiedReport([p], q, T0 + 9 * DAY, undefined, scan)
  expect([guess.certain, guess.lacks]).toEqual([false, ['script/new.lua']])
  expect(ids(guess, 'theirs')).toEqual([`${TABLE}\nnew|x`, 'text/a.loc\nm'])
  const sure = await modifiedReport([p], q, T0 + 9 * DAY, z, scan)
  expect(sure.certain).toBe(true)
  const f = (r: ModifiedReport, whose: Change['whose']) => ids(r, whose).map((i) => i.split('\n').slice(1).join(' '))
  expect(f(sure, 'yours')).toEqual(['a|x 3', '8', 'k'])
  expect(f(sure, 'both')).toEqual(['c|x 3'])
  expect(f(sure, 'theirs')).toEqual(['b|x 3', 'new|x', 'old|x', '3', 'l', 'm'])
  expect(groupsOf(sure).map((g) => [g.whose, g.n])).toEqual([['yours', 3], ['both', 1], ['theirs', 6]])
  expect(summaryOf(sure)).toEqual({ yours: 3, both: 1, theirs: 6, lacks: 1 })
  // The modder's changes on top of the author's update.
  const picks = firstPicks(sure)
  const args = [T0 + 9 * DAY, z] as const
  expect(rowsOf((await taken(p, q, picks, TABLE, ...args))!)).toEqual([['a', 'x', 11], ['b', 'x', 22], ['c', 'x', 33], ['new', 'x', 9]])
  expect(openLoc('text/a.loc', (await taken(p, q, picks, 'text/a.loc', ...args))!)!.texts.map((t) => t.text)).toEqual(['ONE', 'TWO', 'new'])
  expect((await taken(p, q, picks, 'script/a.lua', ...args))!.toString()).toBe('1\n2\nauthor\n4\n5\n6\n7\nmine\n9')
  // … and a recipe of them gives exactly that.
  const made = await withPicked([p], q, ...args, picks, sure.stamp, scan, (x) => makeRecipe([p], x, '9.0.6'))
  expect(made.recipe.files.map((x) => x[0])).toEqual([TABLE, 'script/a.lua', 'text/a.loc'])
})

test('lines of a script: any of them, with its own line ends and letters', async () => {
  const a = Buffer.from(['one', 'zwei ä', 'three', 'four', 'five', 'six'].join('\r\n'), 'utf8')
  const b = Buffer.from(['one', 'zwei ö', 'three', 'four', 'five', 'six', 'seven', ''].join('\r\n'), 'utf8')
  const [p, q] = [pack({ 'script/a.lua': a }), pack({ 'script/a.lua': b })]
  const c = (await modifiedReport([p], q, undefined, undefined, scan)).files[0].changes
  expect(c.map((x) => [x.at, x.removed, x.added, x.before, x.after])).toEqual([[2, ['zwei ä'], ['zwei ö'], ['one'], ['three', 'four', 'five']], [7, [], ['seven', ''], ['four', 'five', 'six'], []]])
  expect((await taken(p, q, [c[0].id], 'script/a.lua'))!.toString()).toBe('one\r\nzwei ö\r\nthree\r\nfour\r\nfive\r\nsix')
  expect((await taken(p, q, [c[1].id], 'script/a.lua'))!.toString()).toBe('one\r\nzwei ä\r\nthree\r\nfour\r\nfive\r\nsix\r\nseven\r\n')
  const r = (await modifiedReport([pack({ 'script/a.lua': 'x\ny' })], pack({ 'script/a.lua': 'x\r\ny' }), undefined, undefined, scan)).files[0]
  expect([r.whole, r.changes.length]).toEqual(['ends', 1])
})

test('files the app cannot read inside, new ones and those of another table format go as a whole', async () => {
  const p = pack({ 'variantmeshes/a.bin': 'abc', 'db/what_tables/x': 'abcdefgh', 'script/a.lua': 'x' })
  const other = pack({ 'script/b.lua': 'one\ntwo' })
  const q = pack({ 'variantmeshes/a.bin': 'abd', 'db/what_tables/x': 'abcdefgi', 'script/a.lua': 'x', 'script/new.lua': 'n', 'script/b.lua': 'one\n2', 'notes.rpfm_reserved': 'z' })
  const r = await modifiedReport([p, other], q, undefined, undefined, scan)
  expect(r.files.map((f) => [f.path, f.whole ?? 'lines'])).toEqual([['db/what_tables/x', 'other'], ['script/b.lua', 'lines'], ['script/new.lua', 'new'], ['variantmeshes/a.bin', 'other']])
  // A pack of the changes alone lacks nothing.
  const few = await modifiedReport([p], pack({ 'script/a.lua': 'y' }), undefined, undefined, scan)
  expect([few.partial, few.lacks]).toEqual([true, []])
})

test('whose a difference is', () => {
  expect(whoseIs('2', '3', null, true)).toBe('yours')
  expect(whoseIs('2', undefined, null, true)).toBe('theirs')
  expect(whoseIs('2', undefined, null, false)).toBe('yours')
  expect([whoseIs('1', '3', '1', true), whoseIs('2', '1', '1', true), whoseIs('2', '3', '1', true)]).toEqual(['yours', 'theirs', 'both'])
  expect([whoseIs('2', undefined, undefined, false), whoseIs(undefined, '3', undefined, true)]).toEqual(['theirs', 'yours'])
})

test('modified copies: the same name in both places, unless it is the same file', () => {
  const p = (file: string, source: 'data' | 'workshop', size: number, mtime = 0): InstalledPack => ({ file, source, size, mtime, path: `${source}/${file}` })
  const packs = [p('a.pack', 'data', 1), p('A.pack', 'workshop', 2), p('b.pack', 'data', 5, 9), p('b.pack', 'workshop', 5), p('c.pack', 'data', 1), p('d.pack', 'data', 5), p('d.pack', 'workshop', 5)]
  const hashes = { 'data/b.pack': 'x', 'workshop/b.pack': 'y', 'data/d.pack': 'z', 'workshop/d.pack': 'z' }
  expect(toHash(packs).map((x) => x.path)).toEqual(['data/b.pack', 'workshop/b.pack', 'data/d.pack', 'workshop/d.pack'])
  expect(modifiedCopies(packs, {}).map((x) => x.copy.file)).toEqual(['a.pack'])
  expect(modifiedCopies(packs, hashes).map((x) => x.copy.file)).toEqual(['b.pack', 'a.pack'])
})

test('a change of the file is seen', async () => {
  const [p, q] = [pack({ 'script/a.lua': '1' }), pack({ 'script/a.lua': '2' })]
  const before = await modifiedReport([p], q, undefined, undefined, scan)
  expect(before.files[0].changes[0].added).toEqual(['2'])
  writeFileSync(q, buildPack([{ path: 'script/a.lua', data: Buffer.from('33') }]))
  expect(statSync(q).size).toBeGreaterThan(0)
  // What was ticked before holds no more: the same line may say something else now.
  await expect(withPicked([p], q, undefined, undefined, firstPicks(before), before.stamp, scan, async () => 'made')).rejects.toThrow('A file has changed since the comparison.')
  expect((await modifiedReport([p], q, undefined, undefined, scan)).files[0].changes[0].added).toEqual(['33'])
})

test('a file that goes only as a whole is not ticked when the original was updated since; an older table format never is', async () => {
  const OLD = 'db/land_units_to_unit_abilites_junctions_tables/x'
  const v = (n: number) => Buffer.concat([...(n ? [Buffer.from([0xfc, 0xfd, 0xfe, 0xff, n, 0, 0, 0])] : []), Buffer.from([1, 0, 0, 0, 0])])
  const p = pack({ 'variantmeshes/a.bin': 'abc', [OLD]: v(1), 'script/x.lua': '1' }, 9), q = pack({ 'variantmeshes/a.bin': 'abd', [OLD]: v(0), 'script/x.lua': '1' }, 5)
  const whose = async (updated: number) => (await modifiedReport([p], q, updated, undefined, scan)).files.map((f) => [f.whole, f.changes[0].whose])
  expect(await whose(T0 + 9 * DAY)).toEqual([['format', 'theirs'], ['other', 'both']])
  expect(await whose(T0)).toEqual([['format', 'theirs'], ['other', 'yours']])
  const back = (await modifiedReport([q], p, T0, undefined, scan)).files.find((f) => f.whole === 'format')!
  expect([back.from, back.to, back.changes[0].whose]).toEqual([0, 1, 'yours']) // the other way round it is the repair itself
})
