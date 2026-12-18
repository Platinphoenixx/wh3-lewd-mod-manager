import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, test, vi } from 'vitest'
import type { GameScan, InstalledPack } from '@shared/api'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir() }, net: {} }))
import { applyRecipe, validRecipe } from './recipe'
import { encode, lookInside, makeRecipe } from './recipeMake'
import { buildPack } from './repair'

const dir = mkdtempSync(join(tmpdir(), 'wh3lmm-make-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const pack = (file: string, files: Record<string, string | Buffer>): InstalledPack => {
  const path = join(dir, file)
  writeFileSync(path, buildPack(Object.entries(files).map(([p, d]) => ({ path: p, data: Buffer.from(d) }))))
  const s = statSync(path)
  return { file, source: 'workshop', path, size: s.size, mtime: s.mtimeMs }
}
const long = Array.from({ length: 4000 }, (_, i) => `line ${i} ${(i * 7919) % 1013}`)
const script = long.join('\n')
const changed = [...long.slice(0, 100), 'local new = 1', ...long.slice(100, 2000), ...long.slice(2600), ...long.slice(2000, 2600)].join('\n') // a line put in, a part moved
const scan = (packs: InstalledPack[]) => ({ packs, dataPath: null }) as unknown as GameScan

test('a recipe gives exactly the repaired files and holds only what is new', async () => {
  const a = pack('a.pack', { 'script/x.lua': script, 'text/same.loc': 'same', 'variantmeshes/big.bin': Buffer.alloc(300_000, 7) })
  const b = pack('b.pack', { 'db/t_tables/one': 'ABCDEFGHIJKLMNOP' })
  const c = pack('never.pack', { 'db/t_tables/two': 'x' })
  const fixed = pack('fixed.pack', { 'script/x.lua': changed, 'text/same.loc': 'same', 'db/t_tables/one': 'ABCDEFGHIJKLMNOPQ', 'db/t_tables/new': 'brand new', 'notes.rpfm_reserved': 'mine' })
  const { recipe, removed } = await makeRecipe([a.path, b.path, c.path], fixed.path, '9.0.6')
  expect(recipe.files.map((f) => [f[0], f[1]])).toEqual([['db/t_tables/new', -1], ['db/t_tables/one', 1], ['script/x.lua', 0]])
  expect(recipe.packs.map((p) => p.file)).toEqual(['a.pack', 'b.pack']) // the third has nothing to do with it
  expect(removed).toEqual(['variantmeshes/big.bin'])
  expect(recipe.data.length).toBeLessThan(400) // of 60 KB of script
  expect(validRecipe({ ...recipe, id: 'abc' })).toBe(true)
  const out = await applyRecipe(recipe, [a.path, b.path])
  expect(out!.find((f) => f.path === 'script/x.lua')!.data.toString()).toBe(changed)
  expect((await makeRecipe([a.path, b.path], fixed.path, '9.0.6')).recipe).toEqual(recipe) // the same every time
  const inside = await lookInside(recipe, scan([a, b]))
  expect([inside.here, inside.safe, inside.kinds]).toEqual([true, false, { tables: 2, scripts: 1 }])
  expect(inside.scripts[0].hunks[0]).toEqual({ at: 101, removed: [], added: ['local new = 1'] })
  expect((await lookInside(recipe, scan([a]))).here).toBe(false)
})

test('odd files come back as they were', async () => {
  const random = (n: number, seed: number) => Buffer.from(Array.from({ length: n }, (_, i) => ((i * seed + (i >> 3)) * 2654435761) >>> 24))
  const x = random(5000, 3)
  const cases: [Buffer, Buffer][] = [
    [Buffer.alloc(0), Buffer.from('new')], [Buffer.from('gone'), Buffer.alloc(0)], [x, Buffer.concat([x, x])], [x, x.subarray(100, 4000)], [x, Buffer.concat([x.subarray(2500), Buffer.from('mid'), x.subarray(0, 2500)])],
    [Buffer.alloc(3000, 1), Buffer.alloc(3001, 1)], [x, random(5000, 5)], [Buffer.from('abc'), Buffer.from('abcd')]
  ]
  const source = pack('odd.pack', Object.fromEntries(cases.map((c, i) => [`db/t_tables/${i}`, c[0]])))
  const target = pack('odd2.pack', Object.fromEntries(cases.map((c, i) => [`db/t_tables/${i}`, c[1]])))
  const { recipe } = await makeRecipe([source.path], target.path, '9.0.6')
  const out = await applyRecipe(recipe, [source.path])
  out!.forEach((f, i) => expect(f.data.equals(cases[i][1]), `case ${i}`).toBe(true))
  expect(encode([{ source: x, data: x }]).length).toBeLessThan(30)
})

test('nothing repaired, or too much for a recipe', async () => {
  const a = pack('s1.pack', { 'db/t_tables/a': 'x' })
  await expect(makeRecipe([a.path], a.path, '9.0.6')).rejects.toThrow('same files')
  let n = 1
  const noise = Buffer.from(Array.from({ length: 900_000 }, () => (n = (n * 48271) % 2147483647) & 255))
  await expect(makeRecipe([a.path], pack('s2.pack', { 'db/t_tables/a': 'x', 'ui/p.png': noise }).path, '9.0.6')).rejects.toThrow('small changes')
})
