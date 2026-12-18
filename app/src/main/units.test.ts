import { mkdtemp, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, expect, it, vi } from 'vitest'
import type { InstalledPack } from '@shared/api'

let dir = ''
vi.mock('electron', () => ({ app: { getPath: () => dir } }))

import { buildPack } from './repair'
import { unitGaps } from './units'

beforeEach(async () => { dir = await mkdtemp(join(tmpdir(), 'units-')) })

const text = (s: string) => { const b = Buffer.alloc(2); b.writeUInt16LE(Buffer.byteLength(s)); return Buffer.concat([b, Buffer.from(s)]) }
const table = (version: number, rows: Buffer[]) => {
  const n = Buffer.alloc(5); n[0] = 1; n.writeUInt32LE(rows.length, 1)
  const v = Buffer.from([0xfc, 0xfd, 0xfe, 0xff, version, 0, 0, 0])
  return Buffer.concat([...(version ? [v] : []), n, ...rows])
}
/** main_units_tables version 7, all fields empty but the unit's key. */
const units = (keys: string[], version = 7) => table(version, keys.map((k) => Buffer.concat([...'oisibsiiioiiiisiooibssibsoboffbsbsibbibbofbib'].map((t, i) => (i === 14 ? text(k) : Buffer.alloc(t === 's' ? 2 : 'if'.includes(t) ? 4 : 1))))))
const group = (keys: string[]) => table(0, keys.map((k) => Buffer.concat([text(k), text('wh_main_group_chaos')])))

const put = async (file: string, files: Record<string, Buffer>, source: 'data' | 'workshop' = 'data'): Promise<InstalledPack> => {
  const path = join(dir, file)
  await writeFile(path, buildPack(Object.entries(files).map(([p, data]) => ({ path: p, data }))))
  const s = await stat(path)
  return { file, source, path, size: s.size, mtime: s.mtimeMs }
}
const M = 'db/main_units_tables/', G = 'db/units_to_groupings_military_permissions_tables/'

it('tells which pack names units nobody has, and who would have them', async () => {
  await put('db.pack', { [`${M}data__`]: units(['spears']) })
  const user = await put('user.pack', { [`${G}mine`]: group(['spears', 'axes']) })
  expect(await unitGaps([user], [user], dir)).toEqual([{ path: user.path, units: ['axes'], old: [], has: [], left: ['axes'] }])
  const other = await put('other.pack', { [`${M}other`]: units(['axes']) }, 'workshop')
  expect((await unitGaps([user], [user, other], dir))[0]).toMatchObject({ has: [other.path], left: [] })
  expect(await unitGaps([user, other], [user, other], dir)).toEqual([])
})

it('looks at a replaced file again', async () => {
  await put('db.pack', { [`${M}data__`]: units(['spears']) })
  const user = await put('user.pack', { [`${G}mine`]: group(['axes']) })
  const merged = await put('merged.pack', { [`${M}merged`]: units(['bows']) })
  expect(await unitGaps([user, merged], [user, merged], dir)).toHaveLength(1)
  await put('merged.pack', { [`${M}merged`]: units(['bows', 'axes']) }) // the scan still has the old size
  expect(await unitGaps([user, merged], [user, merged], dir)).toEqual([])
})

it('keeps quiet about a list with a table it cannot read, and without the game', async () => {
  const user = await put('user.pack', { [`${G}mine`]: group(['axes']) })
  expect(await unitGaps([user], [user], dir)).toEqual([])
  await put('db.pack', { [`${M}data__`]: units(['spears']) })
  const later = await put('later.pack', { [`${M}later`]: units(['axes'], 99) })
  expect(await unitGaps([user, later], [user, later], dir)).toEqual([])
})
