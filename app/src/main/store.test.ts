import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Profile } from '@shared/profile'

let user = ''
vi.mock('electron', () => ({ app: { getPath: () => user } }))
import { deleteProfile, firstJson, listProfiles, readJson, saveProfile, writeJson } from './store'

beforeEach(() => { user = mkdtempSync(join(tmpdir(), 'wh3store-')) })
const p = (id: string, n = 1): Profile => ({ id, name: id, presetId: 'empty', createdAt: '', updatedAt: '', removed: [], extras: Array.from({ length: n }, (_, i) => `mod:${id}-${i}`) }) as unknown as Profile

describe('playsets on disk', () => {
  it('saves at the same time lose nothing and never leave a damaged file (issue 124)', async () => {
    for (let round = 0; round < 15; round++) await Promise.all([saveProfile(p('a', 400)), saveProfile(p('b', 3)), saveProfile(p(`c${round}`, 90)), listProfiles()])
    expect((await listProfiles()).map((x) => x.id).sort()).toEqual(['a', 'b', ...Array.from({ length: 15 }, (_, i) => `c${i}`)].sort())
    await Promise.all([deleteProfile('a'), saveProfile(p('z'))])
    expect((await listProfiles()).map((x) => x.id)).not.toContain('a')
    expect(readdirSync(user)).toEqual(['profiles.json'])
  })
  it('a file such saves damaged up to 1.5.0 is read again, and saving works', async () => {
    const good = JSON.stringify([p('mine', 60), p('other "}]" name', 2)], null, 2)
    for (const tail of ['      "mod:old-7"\n    ]\n  }\n]', ']', '\n]\n[{"id": "x"}]']) {
      writeFileSync(join(user, 'profiles.json'), good + tail)
      expect((await listProfiles()).map((x) => x.id)).toEqual(['mine', 'other "}]" name'])
      expect((await saveProfile(p('new'))).map((x) => x.id)).toEqual(['mine', 'other "}]" name', 'new'])
      expect(readFileSync(join(user, 'profiles.json.damaged'), 'utf8')).toBe(good + tail)
      expect(JSON.parse(readFileSync(join(user, 'profiles.json'), 'utf8'))).toHaveLength(3)
    }
  })
  it('a file nothing can be read of does not lock the app: it is kept, and a new one begins', async () => {
    writeFileSync(join(user, 'profiles.json'), '[{"id": "a", "na')
    expect(await listProfiles()).toEqual([])
    expect(await saveProfile(p('new'))).toHaveLength(1)
    expect(readFileSync(join(user, 'profiles.json.damaged'), 'utf8')).toBe('[{"id": "a", "na')
    expect(firstJson('')).toBeUndefined()
  })
  it('writes what it was given, in the order it was given, also after a write that failed', async () => {
    const list = [1]
    const first = writeJson('x.json', list)
    list.push(2)
    await Promise.all([first, writeJson('x.json', { last: true })])
    expect(await readJson('x.json', null)).toEqual({ last: true })
    mkdirSync(join(user, 'dir.json', 'full'), { recursive: true })
    await expect(writeJson('dir.json', 1)).rejects.toThrow()
    await writeJson('x.json', 3)
    expect(await readJson('x.json', null)).toBe(3)
    expect(readdirSync(user).filter((f) => f.endsWith('.tmp'))).toEqual([])
  })
})
