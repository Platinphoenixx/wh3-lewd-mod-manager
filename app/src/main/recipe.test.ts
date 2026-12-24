import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import { afterAll, expect, test, vi } from 'vitest'
import type { InstalledPack } from '@shared/api'

const saved = vi.hoisted(() => new Map<string, string>())
vi.mock('./store', () => ({
  readJson: async (name: string, fallback: unknown) => (saved.has(name) ? JSON.parse(saved.get(name)!) : fallback),
  writeJson: async (name: string, value: unknown) => { saved.set(name, JSON.stringify(value)) }
}))
const disk = vi.hoisted(() => ({ dir: '', net: new Map<string, string>(), asked: [] as string[] }))
vi.mock('electron', () => ({ app: { getPath: () => disk.dir }, net: { fetch: async (u: string) => { disk.asked.push(u); const t = disk.net.get(u); return { ok: t !== undefined, arrayBuffer: async () => new Uint8Array(Buffer.from(t ?? '')).buffer } } } }))
import type { Catalog, CommunityRecipe } from '@catalog/schema'
import { applyRecipe, fittingRecipes, loadRecipes, offerRecipes, packsFor, validRecipe, type Recipe } from './recipe'
import miao from './recipes/miao-alchemy.json'
import { buildPack } from './repair'

const dir = mkdtempSync(join(tmpdir(), 'wh3lmm-recipe-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
let n = 0
function pack(file: string, files: Record<string, string>): InstalledPack {
  const path = join(dir, `${++n}-${file}`)
  writeFileSync(path, buildPack(Object.entries(files).map(([p, d]) => ({ path: p, data: Buffer.from(d) }))))
  const s = statSync(path)
  return { file, source: 'workshop', path, size: s.size, mtime: s.mtimeMs }
}
const sha = (s: string) => createHash('sha256').update(s).digest('hex').slice(0, 32)
/** Steps of small numbers: [new bytes, bytes to copy, jump (even: forward, odd: back)]. */
const data = (files: number[][][], fresh: string) => {
  const steps = files.flatMap((f) => [f.length, ...f.flat()])
  const head = Buffer.alloc(4)
  head.writeUInt32LE(steps.length)
  return deflateRawSync(Buffer.concat([head, Buffer.from(steps), Buffer.from(fresh)])).toString('base64')
}
const a = pack('a.pack', { 'script/x.lua': 'local s = find(a, 1, true)', 'text/other.txt': 'x' })
const b = pack('b.pack', { 'db/t/one': 'ABCDEF' })
const recipe: Recipe = {
  id: 'test', game: '9.0.6', packs: [{ file: 'A.pack', size: a.size }, { file: 'b.pack', size: b.size }],
  files: [['script/x.lua', 0, sha('local s = match(a)')], ['db/t/one', 1, sha('DEF-ABC')], ['db/t/new', -1, sha('new')]],
  // copy "local s = ", put "match" for "find", copy "(a", skip ", 1, true", copy ")" | copy DEF, put "-", back to ABC | new
  data: data([[[0, 10, 0], [5, 2, 8], [0, 1, 18]], [[0, 3, 6], [1, 3, 11]], [[3, 0, 0]]], 'match-new')
}

test('puts a repair together from the player’s own packs', async () => {
  const out = await applyRecipe(recipe, [a.path, b.path])
  expect(out!.map((f) => [f.path, f.data.toString()])).toEqual([['script/x.lua', 'local s = match(a)'], ['db/t/one', 'DEF-ABC'], ['db/t/new', 'new']])
  expect((await fittingRecipes([b, a], [recipe])).map((x) => x.packs)).toEqual([[a, b]]) // in the recipe's order
})

test('only for the version it was made from', async () => {
  const other = pack('b.pack', { 'db/t/one': 'ABCDEG' }) // the same name and size, another content
  expect(other.size).toBe(b.size)
  expect(await applyRecipe(recipe, [a.path, other.path])).toBeNull()
  expect(await fittingRecipes([a, other], [recipe])).toEqual([])
  expect(packsFor(recipe, [a])).toBeNull()
  expect(await fittingRecipes([a, { ...b, size: b.size + 1 }], [recipe])).toEqual([])
})

test('a pack that is there twice: every copy it fits counts, a changed one of the same size does not', async () => {
  const copy = (p: InstalledPack, files: Record<string, string>): InstalledPack => ({ ...pack(p.file, files), source: 'data' })
  const a2 = copy(a, { 'script/x.lua': 'local s = find(a, 1, true)', 'text/other.txt': 'x' }), b2 = copy(b, { 'db/t/one': 'ABCDEF' })
  const changed = copy(a, { 'script/x.lua': 'LOCAL s = find(a, 1, true)', 'text/other.txt': 'x' })
  const fit = async (l: InstalledPack[]) => (await fittingRecipes(l, [recipe])).flatMap((f) => f.packs)
  expect(changed.size).toBe(a.size)
  expect(await fit([a2, b2, a, b])).toEqual([a2, a, b2, b])
  expect(await fit([a2, a, b])).toEqual([a2, a, b])
  expect(await fit([changed, a, b])).toEqual([a, b])
  expect(await fit([changed, b])).toEqual([])
})

test('the recipes that come with the app hold no files of the mods', () => {
  expect(miao.files.length).toBe(93)
  for (const f of miao.files) expect(f).toHaveLength(3)
  expect(miao.data.length).toBeLessThan(16_000)
})

test('only an app that has the recipe offers the repair', () => {
  const c = { mods: [{ id: 'a', recipe: 'miao-alchemy', packs: [] }, { id: 'b', recipe: 'a newer one', packs: [] }, { id: 'c', packs: [] }] } as unknown as Catalog
  expect(offerRecipes(c).mods.map((m) => m.repair)).toEqual([true, undefined, undefined])
})

test('community recipes: fetched for packs on this PC only, checked against the catalog, kept for the next start', async () => {
  disk.dir = dir
  const table = pack('mod.pack', { 'db/x_tables/one': 'ABCDEF' })
  const make = (id: string, path = 'db/x_tables/one'): Recipe => ({ id, game: '9.0.6', packs: [{ file: 'mod.pack', size: table.size }], files: [[path, path === 'db/x_tables/one' ? 0 : -1, sha('DEF-ABC')]],
    data: path === 'db/x_tables/one' ? data([[[0, 3, 6], [1, 3, 11]]], '-') : data([[[7, 0, 0]]], 'DEF-ABC') })
  const info = (r: Recipe, more: Partial<CommunityRecipe> = {}): CommunityRecipe => {
    disk.net.set(`https://x.test/recipes/${r.id}.json`, JSON.stringify(r))
    return { id: r.id, modName: 'M', by: 'Ann', what: '', game: r.game, packs: r.packs, kinds: { tables: 1 }, size: 1, at: '2026-12-18', sha: createHash('sha256').update(JSON.stringify(r)).digest('hex').slice(0, 32), ...more }
  }
  const good = make('good'), forged = make('forged'), script = make('script', 'script/x.lua'), ended = make('ended'), away = { ...make('away'), packs: [{ file: 'away.pack', size: 1 }] }
  const c = { mods: [{ id: 'm', stopsGame: 'x', packs: [] }, { id: 'n', stopsGame: 'x', packs: [] }], recipes: [info(good, { mod: 'm', votes: { up: 3, down: 0 } }), info(forged, { sha: '0'.repeat(32) }), info(script), info(ended, { ended: true, mod: 'n', votes: { up: 9, down: 0 } }), info(away)] } as unknown as Catalog
  expect(offerRecipes(c).mods.map((m) => m.repair)).toEqual([true, undefined])
  await loadRecipes([table], new Set(), 'https://x.test/catalog/catalog.json')
  expect(disk.asked.map((u) => u.split('/').pop()).sort()).toEqual(['forged.json', 'good.json', 'script.json']) // not the ended one, nor one for a pack that is not here
  expect((await fittingRecipes([table])).map((x) => x.recipe.id)).toEqual(['good']) // the wrong hash and the script the catalog does not name are left out
})

test('what is no recipe is not taken for one', () => {
  const ok: Recipe = { id: 'abc', game: '9.0.6', packs: [{ file: 'a.pack', size: 1 }], files: [['db/x_tables/y', 0, '0'.repeat(32)]], data: '' }
  expect(validRecipe(ok)).toBe(true)
  for (const bad of [null, {}, { ...ok, files: [['../x', 0, '0'.repeat(32)]] }, { ...ok, files: [['db/x', 1, '0'.repeat(32)]] }, { ...ok, files: [['db/x', 0, 'zz']] }, { ...ok, id: '../a' }, { ...ok, data: 'x'.repeat(700_000) }]) expect(validRecipe(bad)).toBe(false)
})
