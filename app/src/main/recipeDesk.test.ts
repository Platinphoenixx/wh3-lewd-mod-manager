import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, expect, test, vi } from 'vitest'
import type { GameScan, InstalledPack } from '@shared/api'
import { firstPicks } from '@shared/modified'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir() }, net: {} }))
/** The game: what it was started with, and how it ends. */
const started: { paths: string[]; packs: InstalledPack[]; instead: Map<string, InstalledPack>; end: (ranMs: number, code: number) => void }[] = []
vi.mock('./launch', () => ({ launchGame: async (scan: GameScan, paths: string[], _p: unknown, _g: unknown, onExit: (ms: number, code: number) => void, _r: unknown, instead: Map<string, InstalledPack>) => {
  started.push({ paths, packs: scan.packs, instead, end: onExit })
  return { ok: true, message: '' }
} }))
import { modifiedReport } from './modified'
import { readPackFile } from './pack'
import { draftRecipe, saveRepaired, testDraft } from './recipeDesk'
import { buildPack } from './repair'

const dir = mkdtempSync(join(tmpdir(), 'wh3lmm-desk-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))
const pack = (folder: string, source: InstalledPack['source'], script: string): InstalledPack => {
  mkdirSync(join(dir, folder), { recursive: true })
  const path = join(dir, folder, 'a.pack')
  writeFileSync(path, buildPack([{ path: 'script/a.lua', data: Buffer.from(script) }, { path: 'script/b.lua', data: Buffer.from('same') }]))
  const s = statSync(path)
  return { file: 'a.pack', source, path, size: s.size, mtime: s.mtimeMs }
}
const LINES = ['1', '2', '3', '4', '5', '6', '7', '8', '9']
const original = LINES.join('\n'), mine = LINES.map((l) => (l === '2' ? 'x' : l === '8' ? 'y' : l)).join('\n') // the same size
const noStop = async () => undefined
const draft = async (o: InstalledPack, copy: InstalledPack, scan: GameScan, all = false) => {
  const r = await modifiedReport([o.path], copy.path, undefined, undefined, scan)
  return draftRecipe([o.path], copy.path, scan, { ids: all ? firstPicks(r) : [firstPicks(r)[0]], stamp: r.stamp })
}

test('a copy of the same name and size is never taken for the original', async () => {
  const copy = pack('data', 'data', mine), o = pack('workshop', 'workshop', original)
  expect(copy.size).toBe(o.size)
  const scan = { packs: [copy, o], gamePath: dir, dataPath: null } as unknown as GameScan
  const d = await draft(o, copy, scan)
  expect([d.inside.here, d.used]).toEqual([true, [o.path]])
  const to = join(dir, 'out.pack')
  expect(await saveRepaired('draft', scan, to)).toEqual({})
  expect((await readPackFile(to, 'script/a.lua'))!.toString()).toBe(original.replace('2', 'x'))
  const running = testDraft([o.path], scan, undefined, noStop)
  await vi.waitFor(() => expect(started).toHaveLength(1))
  // The original, under another name next to the copy; and only one game at a time.
  expect(started[0].packs.filter((p) => p.repaired).map((p) => p.path)).toEqual([o.path])
  const link = started[0].instead.get(o.path)!
  expect([link.file, readFileSync(link.path).equals(readFileSync(o.path))]).toEqual(['wh3lmm_test_a.pack', true])
  expect((await testDraft([o.path], scan, undefined, noStop)).message).toContain('still runs')
  expect(readFileSync(link.path).length).toBe(o.size) // the second one took nothing away
  writeFileSync(join(dir, 'lua_mod_log.txt'), 'x')
  started[0].end(3000, 0)
  expect(await running).toMatchObject({ ok: true, menu: true })
  expect(() => statSync(link.path)).toThrow() // tidied up
  expect((await testDraft([copy.path], scan, undefined, noStop)).ok).toBe(false) // the copy alone is no test of it
})

test('an original from another folder can be tried and saved', async () => {
  const copy = pack('data2', 'data', `${mine}\n10`), o = pack('downloads', 'data', original)
  const scan = { packs: [copy], gamePath: dir, dataPath: null } as unknown as GameScan
  const d = await draft(o, copy, scan, true)
  expect(d.used).toEqual([o.path])
  expect(await saveRepaired('draft', scan, join(dir, 'out2.pack'))).toEqual({})
  const n = started.length
  const running = testDraft([o.path], scan, undefined, noStop)
  await vi.waitFor(() => expect(started).toHaveLength(n + 1))
  expect(started[n].instead.get(o.path)!.file).toBe('wh3lmm_test_a.pack')
  started[n].end(2000, 1)
  await running
})
