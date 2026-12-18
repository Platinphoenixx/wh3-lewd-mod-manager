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
import type { Catalog } from '@catalog/schema'
import { applyRecipe, fittingRecipes, offerRecipes, packsFor, type Recipe } from './recipe'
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

test('the recipes that come with the app hold no files of the mods', () => {
  expect(miao.files.length).toBe(93)
  for (const f of miao.files) expect(f).toHaveLength(3)
  expect(miao.data.length).toBeLessThan(16_000)
})

test('only an app that has the recipe offers the repair', () => {
  const c = { mods: [{ id: 'a', recipe: 'miao-alchemy' }, { id: 'b', recipe: 'a newer one' }, { id: 'c' }] } as unknown as Catalog
  expect(offerRecipes(c).mods.map((m) => m.repair)).toEqual([true, undefined, undefined])
})
