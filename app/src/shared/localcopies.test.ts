import { describe, expect, it } from 'vitest'
import type { Catalog, Mod } from '@catalog/schema'
import type { InstalledPack } from './api'
import { localCopies, stampOf, toCompare, twinsOf } from './localcopies'
import { buildIndex, staleDataPacks } from './match'

const mod = { id: 'atb', name: 'ATB', kind: 'campaign', authors: [], summary: '', tags: [], sources: { steam: [{ id: '1' }] }, packs: [{ file: 'atb_steam.pack', from: 'steam', steamId: '1' }], relations: [],
  cleanup: { staleDataPacks: ['atb_old*.pack'], note: 'moved to Steam' } } as unknown as Mod
const index = buildIndex({ mods: [mod], external: [], presets: [], campaignGuides: [] } as unknown as Catalog)
const ws = (file: string, size: number, mtime: number, steamId = '9'): InstalledPack => ({ file, source: 'workshop', steamId, path: `W:/${steamId}/${file}`, size, mtime })
const data = (file: string, size: number, mtime: number): InstalledPack => ({ file, source: 'data', path: `D:/data/${file}`, size, mtime })

const packs = [
  ws('same.pack', 10, 5), data('Same.pack', 10, 9), ws('mine.pack', 10, 5), data('mine.pack', 10, 9), ws('old.pack', 20, 5), data('old.pack', 12, 1),
  ws('atb_steam.pack', 30, 5, '1'), data('atb_old2.pack', 30, 1)
]
const warnings = staleDataPacks(index, packs)
const hashes = { 'W:/9/same.pack': 'a', 'D:/data/Same.pack': 'a', 'W:/9/mine.pack': 'a', 'D:/data/mine.pack': 'b' }
const states = (h: Record<string, string>, pending: boolean, kept = {}) => Object.fromEntries(localCopies(index, warnings, packs, h, pending, kept).map((c) => [c.pack.file, c.state]))

describe('copies in the data folder', () => {
  it('reads only files that could be the same', () => {
    expect(toCompare(index, warnings, packs).map((p) => p.path).sort()).toEqual(['D:/data/Same.pack', 'D:/data/mine.pack', 'W:/9/mine.pack', 'W:/9/same.pack'])
  })
  it('says nothing about the same file, waits while it compares, and asks about the others', () => {
    expect(states(hashes, false)).toEqual({ 'Same.pack': 'same', 'mine.pack': 'open', 'old.pack': 'open', 'atb_old2.pack': 'open' })
    expect(states({}, true)).toEqual({ 'Same.pack': 'comparing', 'mine.pack': 'comparing', 'old.pack': 'open', 'atb_old2.pack': 'open' })
    expect(states({}, false)['Same.pack']).toBe('open') // could not be read: asked as before
  })
  it('remembers what the player keeps until the Workshop file changes', () => {
    const of = (file: string) => warnings.find((w) => w.pack.file === file)!
    const kept = { 'd:/data/mine.pack': stampOf(twinsOf(index, of('mine.pack'), packs)), 'd:/data/atb_old2.pack': stampOf(twinsOf(index, of('atb_old2.pack'), packs)) }
    expect(states(hashes, false, kept)).toMatchObject({ 'mine.pack': 'kept', 'atb_old2.pack': 'kept', 'old.pack': 'open' })
    const updated = packs.map((p) => (p.path === 'W:/9/mine.pack' ? { ...p, size: 11, mtime: 20 } : p.path === 'D:/data/mine.pack' ? { ...p, mtime: 30 } : p))
    expect(localCopies(index, staleDataPacks(index, updated), updated, hashes, false, kept).find((c) => c.pack.file === 'mine.pack')?.state).toBe('open')
    // The player's own file changing is no reason to ask.
    const edited = packs.map((p) => (p.path === 'D:/data/mine.pack' ? { ...p, size: 99, mtime: 30 } : p))
    expect(localCopies(index, staleDataPacks(index, edited), edited, {}, false, kept).find((c) => c.pack.file === 'mine.pack')?.state).toBe('kept')
  })
  it('never keeps a copy the game stops on while the Workshop has a current one', () => {
    const at = (path: string, more: Partial<InstalledPack>) => packs.map((p) => (p.path === path ? { ...p, ...more } : p))
    const state = (list: InstalledPack[]) => {
      const w = staleDataPacks(index, list)
      const kept = Object.fromEntries(w.map((x) => [x.pack.path.toLowerCase(), stampOf(twinsOf(index, x, list))]))
      const c = localCopies(index, w, list, hashes, true, kept).find((x) => x.pack.file === 'old.pack')
      return c && [c.state, c.stops]
    }
    expect(state(packs)).toEqual(['kept', undefined])
    expect(state(at('D:/data/old.pack', { old: 'broken' }))).toEqual(['open', true])
    expect(state(at('D:/data/old.pack', { old: 'repairable' }))).toEqual(['open', true])
    // The Workshop's own file is from before 9.0 as well: moving the copy away would not help.
    expect(state(at('D:/data/old.pack', { old: 'broken' }).map((p) => (p.path === 'W:/9/old.pack' ? { ...p, old: 'broken' as const } : p)))).toEqual(['kept', undefined])
  })
  it('tells a younger file from a forgotten one', () => {
    const c = localCopies(index, warnings, packs, hashes, false, {})
    expect(c.filter((x) => x.newer).map((x) => x.pack.file)).toEqual(['Same.pack', 'mine.pack'])
  })
})
