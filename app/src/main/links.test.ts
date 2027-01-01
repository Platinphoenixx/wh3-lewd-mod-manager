import { describe, expect, it, vi } from 'vitest'
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const user = mkdtempSync(join(tmpdir(), 'wh3links-'))
vi.mock('electron', () => ({ app: { getPath: () => user }, BrowserWindow: class {}, session: {}, shell: {} }))
vi.mock('./stats', () => ({ noteDownload: async () => {} }))
import { scanGame } from './game'
import { installFile } from './installer'

// A link in the data folder to a file that is gone (another mod manager links packs there; the player then moved the
// file away, or dropped it onto the app, which moved it): Discord, 2027-01-01.
const lib = () => {
  const root = mkdtempSync(join(tmpdir(), 'wh3lib-'))
  const game = join(root, 'steamapps', 'common', 'Total War WARHAMMER III')
  mkdirSync(join(game, 'data'), { recursive: true })
  writeFileSync(join(game, 'Warhammer3.exe'), '')
  writeFileSync(join(game, 'data', 'manifest.txt'), 'data.pack\t1\t1\n')
  writeFileSync(join(game, 'data', 'mine.pack'), 'PFH5')
  return { root, data: join(game, 'data') }
}
const canLink = (() => {
  try { const d = mkdtempSync(join(tmpdir(), 'wh3ln-')); symlinkSync(join(d, 'x'), join(d, 'y'), 'file'); return true } catch { return false }
})()

describe.skipIf(!canLink)('links in the data folder', () => {
  it('a link to a file that is gone does not stop the scan', async () => {
    const { root, data } = lib()
    symlinkSync(join(root, 'nowhere', 'Skimpinettes.pack'), join(data, 'Skimpinettes.pack'), 'file')
    process.env.WH3LMM_STEAM_LIBRARY = root
    try {
      const scan = await scanGame()
      expect(scan.packs.map((p) => p.file)).toEqual(['mine.pack'])
      expect(scan.errors.join(' ')).toMatch(/Skimpinettes\.pack is a link to a file that is no longer there/)
    } finally { delete process.env.WH3LMM_STEAM_LIBRARY }
  })

  it('dropping the file a link points to leaves a real file and keeps the source', async () => {
    const { root, data } = lib()
    mkdirSync(join(root, 'downloads'))
    const src = join(root, 'downloads', 'Skimpinettes.pack')
    writeFileSync(src, 'PFH5 skimpy')
    symlinkSync(src, join(data, 'Skimpinettes.pack'), 'file')
    const r = await installFile(src, data, undefined, true)
    expect(r.ok).toBe(true)
    expect(existsSync(src)).toBe(true)
    expect(lstatSync(join(data, 'Skimpinettes.pack')).isSymbolicLink()).toBe(false)
    expect(readFileSync(join(data, 'Skimpinettes.pack'), 'utf8')).toBe('PFH5 skimpy')
  })

  it('an ordinary drop still moves the file', async () => {
    const { root, data } = lib()
    mkdirSync(join(root, 'downloads'))
    const src = join(root, 'downloads', 'Other.pack')
    writeFileSync(src, 'PFH5 other')
    expect((await installFile(src, data, undefined, true)).ok).toBe(true)
    expect(existsSync(src)).toBe(false)
    expect(readFileSync(join(data, 'Other.pack'), 'utf8')).toBe('PFH5 other')
  })
})
