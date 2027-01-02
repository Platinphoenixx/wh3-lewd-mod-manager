import { describe, expect, it } from 'vitest'
import type { Catalog, Mod, Preset } from '@catalog/schema'
import { buildIndex } from './match'
import { candidates, collectionFit, EMPTY_ID, EMPTY_PRESET, emptyProfile, isLoose, resolveProfile, templateOf, withCollection, type Profile } from './profile'
import { cameAlong, lacksBase, linkIn, madeFor, madeForThese, modsOfLink } from './addmods'
import { profileFromImport, importPlan } from './importlist'
import { setupFromProfile, subjectsOf } from './setups'
import { newsFor } from './community'
import { suggestForProfile } from './suggest'
import { fitInProfile } from './fit'

const mod = (id: string, kind: Mod['kind'], x: Partial<Mod> = {}): Mod => ({
  id, name: id, kind, authors: [], tags: [], relations: [], sources: {}, packs: [{ file: `${id}.pack`, from: 'steam' }], ...x
} as unknown as Mod)
const on = (kind: 'requires' | 'extends' | 'incompatible', id: string): Mod['relations'][number] => ({ kind, target: { mod: id }, source: { type: 'steam' } })

const collection: Preset = {
  id: 'community-abc', name: 'Compendium in Chinese', kind: 'collection', playAs: [], phase: 'any', origin: 'community', source: { type: 'community' },
  entries: [
    { pack: 'cn.pack', from: 'steam', target: { mod: 'cn' } },
    { pack: 'compendium.pack', from: 'steam', target: { mod: 'compendium' } },
    { pack: 'look-b.pack', from: 'steam', target: { mod: 'look' } },
    { pack: 'base.pack', from: 'steam', target: { mod: 'base' } }
  ]
}
const catalog = {
  mods: [
    mod('framework', 'framework'),
    mod('base', 'campaign', { playAs: [{ character: 'Miao Ying' }], relations: [on('requires', 'framework')] } as Partial<Mod>),
    mod('compendium', 'submod', { relations: [on('requires', 'base')], sources: { steam: [{ id: '3552211123' }], loverslab: { fileId: '23876' } } } as unknown as Partial<Mod>),
    mod('cn', 'translation', { relations: [on('extends', 'compendium')] }),
    mod('ru', 'translation', { relations: [on('extends', 'base')] }),
    mod('seduce', 'submod', { relations: [on('extends', 'compendium')] }),
    mod('quiet', 'submod', { relations: [on('extends', 'compendium')], tags: ['not suggested'] }),
    mod('broken', 'submod', { relations: [on('extends', 'compendium')], stopsGame: 'stops' }),
    mod('look', 'reskin', { packs: [{ file: 'look-a.pack', from: 'steam', exclusiveGroup: 'v' }, { file: 'look-b.pack', from: 'steam', exclusiveGroup: 'v' }] } as Partial<Mod>),
    mod('enemy', 'campaign', { relations: [on('incompatible', 'base')] }),
    mod('camera', 'utility', { tags: ['general'] }),
    mod('tw3', 'framework', { packs: [{ file: 'res.pack', from: 'download' }, { file: 'ofe.pack', from: 'download', optional: true, exclusiveGroup: 'e' }] } as Partial<Mod>),
    mod('visuals', 'reskin', { relations: [{ ...on('requires', 'tw3'), pack: 'ofe.pack' }] })
  ],
  external: [], notes: [], tiers: [], campaignGuides: [], sources: [],
  presets: [{ id: 'alarielle', name: 'Alarielle', playAs: ['Alarielle'], phase: 'any', origin: 'tested', source: { type: 'discord' }, entries: [{ pack: 'enemy.pack', from: 'steam', target: { mod: 'enemy' } }] }],
  collections: [collection]
} as unknown as Catalog
const index = buildIndex(catalog)
const empty = (extras: string[] = []): Profile => ({ ...emptyProfile('New playset', []), extras })
const keys = (p: Preset, x: Profile) => resolveProfile(catalog, index, p, x).entries.map((e) => e.key)

describe('a playset that starts empty', () => {
  it('has a template of its own with nothing in it, and a free name', () => {
    expect(emptyProfile('New playset', ['New playset', 'New playset 2']).name).toBe('New playset 3')
    expect(templateOf(catalog, EMPTY_ID)).toBe(EMPTY_PRESET)
    expect(templateOf(catalog, 'community-abc')).toBe(collection)
    expect(templateOf(catalog, 'nobody')).toBeUndefined()
    expect([isLoose(EMPTY_PRESET), isLoose(collection), isLoose(catalog.presets[0])]).toEqual([true, true, false])
    expect(keys(EMPTY_PRESET, empty())).toEqual([])
  })
  it('brings what an added mod needs and says which mod it came with', () => {
    const entries = resolveProfile(catalog, index, EMPTY_PRESET, empty(['mod:compendium', 'mod:cn'])).entries
    expect(entries.map((e) => e.key)).toEqual(['mod:cn', 'mod:compendium', 'mod:base', 'mod:framework'])
    expect([...cameAlong(index, entries)].map(([k, v]) => [k, v.map((e) => e.key)])).toEqual([['mod:compendium', ['mod:base', 'mod:framework']]])
  })
  it('offers what is made for its mods: translations first, the added mods before what came along, nothing broken', () => {
    const p = empty(['mod:compendium'])
    const entries = resolveProfile(catalog, index, EMPTY_PRESET, p).entries
    const made = madeForThese(catalog, index, candidates(catalog, index, EMPTY_PRESET, p), entries)
    expect(made.map((x) => x.c.key)).toEqual(['mod:cn', 'mod:seduce', 'mod:ru'])
    // A play-as pack for someone else is not for this playset.
    const own = { ...catalog, mods: catalog.mods.map((m) => (m.id === 'seduce' ? { ...m, onlyFor: ['Pulvis Libinde'] } : m)) } as Catalog, ix = buildIndex(own)
    const keysFor = (who: string[]) => madeForThese(own, ix, candidates(own, ix, EMPTY_PRESET, p), entries, who).map((x) => x.c.key)
    expect(keysFor(['Miao Ying'])).toEqual(['mod:cn', 'mod:ru'])
    expect(keysFor(['Pulvis Libinde'])).toContain('mod:seduce')
    expect(madeFor(catalog, index, index.mods.get('cn'), new Set(entries.map((e) => e.key)))).toEqual(['compendium'])
  })
  it('finds a translation before its mod is in the list, and says what it lacks', () => {
    expect(candidates(catalog, index, EMPTY_PRESET, empty()).map((c) => c.key)).toContain('mod:cn')
    expect(candidates(catalog, index, catalog.presets[0], empty()).map((c) => c.key)).not.toContain('mod:cn')
    expect(lacksBase(index, index.mods.get('cn'), new Set(['mod:cn']))).toEqual(['mod:compendium'])
    expect(lacksBase(index, index.mods.get('cn'), new Set(['mod:cn', 'mod:compendium']))).toEqual([])
  })
  it('reads links of mod pages', () => {
    expect(linkIn('https://steamcommunity.com/sharedfiles/filedetails/?id=3552211123')).toEqual({ steam: '3552211123' })
    expect(linkIn('3552211123')).toEqual({ steam: '3552211123' })
    expect(linkIn('corrupted compendium')).toBeNull()
    expect(modsOfLink(catalog, linkIn('https://www.loverslab.com/files/file/23876-x/')!).map((m) => m.id)).toEqual(['compendium'])
  })
  it('is shared as a list of its own, never as built on the empty template', () => {
    const s = setupFromProfile(catalog, index, EMPTY_PRESET, empty(['mod:compendium']), { name: 'x' })
    expect(s.base).toBeUndefined()
    expect(s.entries.map((e) => e.mod)).toEqual(['compendium', 'base', 'framework'])
  })
  it('stays one at a friend, and an imported list like no template becomes one', () => {
    expect(importPlan(catalog, index, { label: 'x', mods: [{ pack: 'enemy.pack' }] }, 'now', true)).toMatchObject({ presetId: EMPTY_ID, extras: ['mod:enemy'], removed: [] })
    expect(profileFromImport(catalog, index, [{ pack: 'camera.pack' }])).toEqual({ presetId: EMPTY_ID, extras: ['mod:camera'], removed: [] })
  })
})

describe('a requirement that names an optional edition', () => {
  it('keeps the main packs the edition builds on', () => {
    expect(resolveProfile(catalog, index, EMPTY_PRESET, empty(['mod:visuals'])).entries.find((e) => e.key === 'mod:tw3')!.packs).toEqual(['res.pack', 'ofe.pack'])
  })
})

describe('what a setup avoids', () => {
  const preset: Preset = { ...catalog.presets[0], avoid: [{ target: { mod: 'tw3' }, note: 'they clash' }] }
  it('counts for mods that would bring it along too', () => {
    const p = { ...empty(), presetId: 'alarielle' }
    const s = suggestForProfile(catalog, index, preset, p, candidates(catalog, index, preset, p))
    expect(JSON.stringify(s)).not.toContain('mod:visuals')
    expect(fitInProfile(catalog, index, preset, p, 'mod:visuals')).toMatchObject({ state: 'avoided', canAdd: true })
    expect(fitInProfile(catalog, index, catalog.presets[0], p, 'mod:visuals').state).toBe('fits')
  })
})

describe('small collections', () => {
  it('are no character’s playset', () => {
    expect(subjectsOf(catalog, index).flatMap((s) => s.presets.map((p) => p.id))).toEqual(['alarielle'])
  })
  it('go into a playset: requirements come along by themselves, the version it names is chosen', () => {
    const p = withCollection(index, EMPTY_PRESET, empty(['mod:camera']), collection)
    expect(p.extras).toEqual(['mod:camera', 'mod:cn', 'mod:compendium', 'mod:look'])
    expect(p.variants).toEqual({ 'mod:look': { v: 'look-b.pack' } })
    expect(resolveProfile(catalog, index, EMPTY_PRESET, p).entries.find((e) => e.key === 'mod:look')!.packs).toEqual(['look-b.pack'])
    expect(keys(EMPTY_PRESET, p)).toContain('mod:base')
  })
  it('leave a version the player has, and switch a mod back on', () => {
    const p = withCollection(index, EMPTY_PRESET, { ...empty(['mod:look']), off: ['mod:look'], variants: { 'mod:look': { v: 'look-a.pack' } } }, collection)
    expect(p.variants).toEqual({ 'mod:look': { v: 'look-a.pack' } })
    expect(p.off).toEqual([])
  })
  it('say what they add and what they would clash with', () => {
    expect(collectionFit(catalog, index, EMPTY_PRESET, empty(), collection)).toEqual({ adds: 5, has: 0, conflicts: [] })
    expect(collectionFit(catalog, index, EMPTY_PRESET, empty(['mod:compendium']), collection)).toEqual({ adds: 2, has: 2, conflicts: [] })
    expect(collectionFit(catalog, index, catalog.presets[0], { ...empty(), presetId: 'alarielle' }, collection).conflicts).toEqual(['enemy'])
    expect(collectionFit(catalog, index, collection, { ...empty(), presetId: collection.id }, collection).adds).toBe(0)
  })
  it('tell their sharer once they are in the app', () => {
    const r = newsFor(catalog, [{ id: 'abc', name: 'x', kind: 'collection', at: '2026-12-17' }], [], {}, {}, { setups: {}, contributions: {}, flags: {} })
    expect(r.news.map((n) => n.to)).toEqual(['collections'])
  })
})
