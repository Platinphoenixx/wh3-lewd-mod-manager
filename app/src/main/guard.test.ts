import { mkdtemp, readFile, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'
import type { InstalledPack } from '@shared/api'

let dir = ''
vi.mock('electron', () => ({ app: { getPath: () => dir } }))

import { GUARD_FILE, GUARD_LUA, withGuard } from './guard'
import { buildPack } from './repair'
import { readPackFiles } from './pack'

beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'guard-')) })

const put = async (file: string, lua: string, path = 'script/campaign/mod/x.lua'): Promise<InstalledPack> => {
  const p = join(dir, file)
  await writeFile(p, buildPack([{ path, data: Buffer.from(lua) }]))
  const s = await stat(p)
  return { file, source: 'data', path: p, size: s.size, mtime: s.mtimeMs }
}

it('loads the guard on top only when a script of the list needs it', async () => {
  const plain = await put('a.pack', 'string.find(a, "b")')
  const other = await put('c.pack', 's:find("b", 1, true)', 'text/not_a_script.txt')
  expect(await withGuard([plain, other], dir)).toEqual([plain, other])

  const wide = await put('b.pack', 'if s:find("b", 1, true) then end')
  const list = await withGuard([plain, wide], dir)
  expect(list.map((p) => p.file)).toEqual([GUARD_FILE, 'a.pack', 'b.pack'])
  const [file] = await readPackFiles(list[0].path, () => true)
  expect(file.path).toMatch(/^script\/_lib\/mod\/!!!!/)
  expect(file.data!.toString()).toBe(GUARD_LUA)
  const bytes = await readFile(list[0].path)
  await withGuard([wide], dir)
  expect((await readFile(list[0].path)).equals(bytes)).toBe(true) // the same for everyone who plays the list
})

it('looks at an updated mod again', async () => {
  const p = await put('b.pack', 's:find("b", 1, true)')
  expect(await withGuard([p], dir)).toHaveLength(2)
  const fixed = await put('b.pack', 's:find("b", 1) -- fixed by its author')
  expect(await withGuard([fixed], dir)).toEqual([fixed])
})
