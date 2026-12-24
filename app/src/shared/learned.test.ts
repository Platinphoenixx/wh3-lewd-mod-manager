import { describe, expect, it } from 'vitest'
import type { Catalog, Mod } from '@catalog/schema'
import type { InstalledPack } from './api'
import { learnedKey, withLearned } from './learned'
import { buildIndex } from './match'
import { EMPTY_PRESET, resolveProfile, type Profile } from './profile'

const mod = (id: string, steamId: string, file = `${id}.pack`): Mod =>
  ({ id, name: id, kind: 'units', authors: [], summary: '', tags: [], sources: { steam: [{ id: steamId }] }, packs: [{ file, from: 'steam', steamId }], relations: [], status: 'stable' }) as unknown as Mod
const catalog = { mods: [mod('steam-11', '11'), mod('steam-12', '12'), mod('steam-13', '13', '!dress.pack')], external: [], presets: [], campaignGuides: [] } as unknown as Catalog
const index = buildIndex(catalog)
const pack = (file: string, more: Partial<InstalledPack> = {}): InstalledPack => ({ file, source: 'data', path: `D:/${file}`, size: 1, mtime: 1, ...more })
const profile = (more: Partial<Profile>): Profile => ({ id: 'p', name: 'P', presetId: 'empty', extras: [], removed: [], createdAt: '', updatedAt: '', ...more })

describe('mods the catalog learned after a playset was made', () => {
  it('finds the mod by its Workshop item or pack, installed or not', () => {
    expect(learnedKey(index, 'steamId:11')).toBe('mod:steam-11')
    expect(learnedKey(index, 'pack:steam-12.pack')).toBe('mod:steam-12')
    expect(learnedKey(index, 'pack:dress.pack')).toBe('mod:steam-13') // Discord drops the "!"
    expect(learnedKey(index, 'steamId:99')).toBe('steamId:99')
    expect(learnedKey(index, 'mod:steam-11')).toBe('mod:steam-11')
    // A re-upload is known by its pack only once it is on the PC.
    expect(learnedKey(index, 'steamId:99', [pack('steam-12.pack', { source: 'workshop', steamId: '99' })])).toBe('mod:steam-12')
  })

  it("leaves a copy that is the player's own alone", () => {
    expect(learnedKey(index, 'pack:steam-12 (1).pack')).toBe('pack:steam-12 (1).pack')
    expect(learnedKey(index, 'pack:steam-12 (1).pack', [pack('steam-12 (1).pack', { notCopy: true })])).toBe('pack:steam-12 (1).pack')
    expect(learnedKey(index, 'pack:steam-12 (1).pack', [pack('steam-12 (1).pack')])).toBe('mod:steam-12')
  })

  it('keeps them in the playset, switched off or on, where the player put them', () => {
    const p = withLearned(index, profile({
      extras: ['steamId:11', 'steamId:99', 'pack:steam-12.pack', 'mod:steam-12'], off: ['steamId:11'],
      pins: { 'steamId:11': 'steamId:99', 'steamId:99': 'pack:steam-12.pack' }, moved: { 'mod:steam-12': 'steamId:11' }
    }))
    expect(p.extras).toEqual(['mod:steam-11', 'steamId:99', 'mod:steam-12'])
    expect(p.off).toEqual(['mod:steam-11'])
    expect(p.pins).toEqual({ 'steamId:99': 'mod:steam-12' })
    expect(p.moved).toEqual({ 'mod:steam-11': 'steamId:99', 'mod:steam-12': 'mod:steam-11' })
  })

  it('knows a mod that was taken out by its new name, too', () => {
    expect(withLearned(index, profile({ takenOut: ['steamId:11'], forcedOff: ['steamId:11'] }))).toMatchObject({ takenOut: ['mod:steam-11'], forcedOff: ['mod:steam-11'] })
  })

  it('keeps an imported list in its order with its packs', () => {
    const p = withLearned(index, profile({ extras: ['mod:steam-12', 'steamId:11', 'pack:dress.pack'],
      pins: { 'steamId:11': 'pack:dress.pack', 'pack:dress.pack': 'mod:steam-12' },
      imported: { source: 'x', at: '', order: ['steamId:11', 'pack:dress.pack', 'mod:steam-12'], packs: { 'mod:steam-12': ['steam-12.pack'] } } }))
    expect(p.moved).toBeUndefined()
    expect(p.imported!.packs['mod:steam-13']).toEqual(['dress.pack'])
    expect(resolveProfile(catalog, index, EMPTY_PRESET, p).entries.map((e) => e.key)).toEqual(['mod:steam-11', 'mod:steam-13', 'mod:steam-12'])
  })

  it('keeps every pack an imported list names of one mod, also from two Workshop items', () => {
    const two = { ...mod('z', '21', 'z_main.pack'), sources: { steam: [{ id: '21' }, { id: '22' }] }, packs: [{ file: 'z_main.pack', from: 'steam', steamId: '21' }, { file: 'z_assets.pack', from: 'steam', steamId: '22' }] } as unknown as Mod
    const cat = { ...catalog, mods: [...catalog.mods, two] } as Catalog, ix = buildIndex(cat)
    const packsOf = (order: string[], packs: Record<string, string[]> = {}) => withLearned(ix, profile({ extras: order, imported: { source: 'x', at: '', order, packs } })).imported!.packs['mod:z']
    expect(packsOf(['pack:z_main.pack', 'pack:z_assets.pack'])).toEqual(['z_main.pack', 'z_assets.pack'])
    expect(packsOf(['mod:z', 'pack:z_assets.pack'], { 'mod:z': ['z_main.pack'] })).toEqual(['z_main.pack', 'z_assets.pack'])
    expect(packsOf(['steamId:21', 'steamId:22'])).toEqual(['z_main.pack', 'z_assets.pack'])
  })

  it('gives back the same profile when nothing was learned', () => {
    const p = profile({ extras: ['steamId:99', 'mod:steam-11'] })
    expect(withLearned(index, p)).toBe(p)
  })

  it('puts the mods a series entry stood for in its place', () => {
    const cat = { ...catalog, mods: [...catalog.mods, { ...mod('series', '0'), status: 'superseded', sources: {},
      packs: ['steam-11.pack', 'steam-12.pack', 'x.pack'].map((file) => ({ file, from: 'steam', optional: true })) }] } as unknown as Catalog
    const ix = buildIndex(cat)
    const old = profile({ extras: ['mod:a', 'mod:series'], moved: { 'mod:series': 'mod:a' },
      imported: { source: 'x', at: '', order: ['mod:a', 'mod:series'], packs: { 'mod:series': ['steam-12.pack'] } } })
    const p = withLearned(ix, old)
    expect(p.extras).toEqual(['mod:a', 'mod:steam-12'])
    expect(p.imported).toEqual({ source: 'x', at: '', order: ['mod:a', 'mod:steam-12'], packs: { 'mod:steam-12': ['steam-12.pack'] } })
    expect(p.moved).toEqual({ 'mod:steam-12': 'mod:a' })
    // Added by hand: what of it is on the PC; nothing of it there, it stays as it was.
    expect(withLearned(ix, profile({ extras: ['mod:series'] }), [pack('steam-11.pack', { source: 'workshop', steamId: '11' })]).extras).toEqual(['mod:steam-11'])
    expect(withLearned(ix, profile({ extras: ['mod:series'] })).extras).toEqual(['mod:series'])
  })
})
