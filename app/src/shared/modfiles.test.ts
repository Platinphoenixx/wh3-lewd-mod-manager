import { describe, expect, it } from 'vitest'
import type { Catalog, Mod, PackRef, Preset } from '@catalog/schema'
import type { InstalledPack } from './api'
import { buildIndex } from './match'
import { missingPacks, neededParts, packsToFetch } from './install'
import { planLaunch, variantGroups } from './launch'
import { resolveProfile, takeModsOut } from './profile'
import { asksForFiles, cleanFiles, fileChoices, fileClash, fileElsewhere, fileNeeds, filesHere, leftOutUnpicked, packsWithPick, startPick, withPick } from './modfiles'

const pack = (file: string, x: Partial<PackRef> = {}): PackRef => ({ file, from: 'download', ...x })
const mod = (id: string, packs: PackRef[], x: Partial<Mod> = {}): Mod => ({ id, name: id, kind: 'reskin', authors: [], tags: [], sources: { nexus: { modId: id, url: 'https://x/' + id } }, packs, relations: [], ...x } as unknown as Mod)
const warm = mod('warm', [
  pack('res1.pack'), pack('res2.pack'),
  pack('full.pack', { optional: true, exclusiveGroup: 'ed', label: 'Full conversion' }), pack('fem.pack', { optional: true, exclusiveGroup: 'ed', label: 'Original Females' }),
  pack('lod.pack', { optional: true, recommended: true }), pack('nofuta.pack', { optional: true, onlyWith: ['full.pack'] })
], { relations: [{ kind: 'incompatible', target: { mod: 'atb' }, whenPack: 'full.pack', condition: 'with full.pack' }], fileGroups: [{ group: 'ed', label: 'Version', none: 'Resource pack only' }] } as Partial<Mod>)
const atb = mod('atb', [pack('atb.pack')])
const faction = mod('faction', [pack('faction.pack')], { relations: [{ kind: 'requires', target: { mod: 'warm' } }] } as Partial<Mod>)
const look = mod('look', [
  pack('skin_a.pack', { exclusiveGroup: 'skin' }), pack('skin_b.pack', { exclusiveGroup: 'skin' }), pack('hair.pack', { optional: true }),
  pack('weapon.pack', { optional: true, below: true }), pack('broken.pack', { optional: true, hidden: true })
])
const confeds = mod('confeds', [pack('all.pack', { optional: true, recommended: true, notWith: ['one.pack', 'two.pack'] }), pack('one.pack', { optional: true }), pack('two.pack', { optional: true }),
  pack('zealots.pack', { optional: true })], { relations: [{ kind: 'requires', target: { mod: 'atb' }, whenPack: 'zealots.pack', condition: 'only with zealots.pack' }] } as Partial<Mod>)
const catalog = { mods: [warm, atb, faction, look, confeds], external: [], presets: [] } as unknown as Catalog
const index = buildIndex(catalog)
const empty = { id: 'empty', name: '', playAs: [], origin: 'guide', entries: [] } as unknown as Preset
const here = (...files: string[]): InstalledPack[] => files.map((file) => ({ file, path: 'D:/data/' + file, source: 'data', size: 1, mtime: 1 }) as unknown as InstalledPack)
const launchOf = (profile: Parameters<typeof resolveProfile>[3], files: string[], key = 'mod:warm') => {
  const e = resolveProfile(catalog, index, empty, profile).entries.find((x) => x.key === key)!
  const m = index.mods.get(key.slice(4))!
  return planLaunch([{ ...e, mod: m, groups: variantGroups(m), leaveOut: leftOutUnpicked(m, files) }], () => here(...files))
}

describe('what there is to pick', () => {
  it('asks for a mod with versions or one that is only files to pick, never for one with extras alone', () => {
    expect([warm, look, confeds].map(asksForFiles)).toEqual([true, true, true])
    expect([atb, mod('x', [pack('a.pack'), pack('b.pack', { optional: true })]), mod('y', [pack('a.pack', { exclusiveGroup: 'g' }), pack('b.pack', { exclusiveGroup: 'g' })])].map(asksForFiles)).toEqual([false, false, false])
  })
  it('leaves broken files out unless they are loaded now', () => {
    expect(fileChoices(look).extras.map((p) => p.file)).toEqual(['hair.pack', 'weapon.pack'])
    expect(fileChoices(look, ['BROKEN.pack']).extras.map((p) => p.file)).toContain('broken.pack')
  })
  it('starts with what would load anyway and what the author advises, never with an edition', () => {
    expect(startPick(warm)).toEqual({ files: ['lod.pack'], variants: {} })
    expect(startPick(look, ['skin_b.pack'])).toEqual({ files: [], variants: { skin: 'skin_b.pack' } })
    expect(startPick(warm, ['full.pack']).files).toEqual(['lod.pack'])
  })
})

describe('files that exclude each other', () => {
  it('keeps the one picked last, and a patch only with its file', () => {
    expect(cleanFiles(warm, ['full.pack', 'nofuta.pack', 'fem.pack'])).toEqual(['fem.pack'])
    expect(cleanFiles(warm, ['nofuta.pack', 'full.pack'])).toEqual(['full.pack', 'nofuta.pack'])
    expect(cleanFiles(confeds, ['all.pack', 'one.pack', 'two.pack'])).toEqual(['one.pack', 'two.pack'])
    expect(cleanFiles(confeds, ['one.pack', 'all.pack'])).toEqual(['all.pack'])
  })
  it('never drops a pack another mod needs exactly', () => {
    expect(packsWithPick(warm, ['full.pack'], {}, ['res1.pack', 'res2.pack', 'fem.pack'], ['fem.pack'])).toEqual(['res1.pack', 'res2.pack', 'fem.pack'])
  })
  it('without a pick leaves out what is known to crash next to another file or needs one that is not there', () => {
    expect(leftOutUnpicked(confeds, ['all.pack', 'one.pack', 'zealots.pack'])).toEqual(['one.pack'])
    expect(leftOutUnpicked(confeds, ['one.pack', 'two.pack'])).toEqual([])
    expect(leftOutUnpicked(warm, ['res1.pack', 'nofuta.pack'])).toEqual(['nofuta.pack'])
  })
})

describe('what loads', () => {
  it('puts patches above extras above the edition above the main packs', () => {
    expect(packsWithPick(warm, ['full.pack', 'lod.pack', 'nofuta.pack'])).toEqual(['nofuta.pack', 'lod.pack', 'full.pack', 'res1.pack', 'res2.pack'])
    expect(packsWithPick(look, ['hair.pack', 'weapon.pack'], { skin: 'skin_b.pack' })).toEqual(['hair.pack', 'skin_b.pack', 'weapon.pack'])
  })
  it('loads exactly the pick, whatever else of the mod is installed', () => {
    const all = ['full.pack', 'lod.pack', 'res1.pack', 'res2.pack', 'fem.pack']
    expect(launchOf({ extras: ['mod:warm'], removed: [], files: { 'mod:warm': [] } }, all).packs.map((p) => p.file)).toEqual(['res1.pack', 'res2.pack'])
    expect(launchOf({ extras: ['mod:warm'], removed: [], files: { 'mod:warm': ['fem.pack'] } }, all).packs.map((p) => p.file)).toEqual(['fem.pack', 'res1.pack', 'res2.pack'])
  })
  it('never takes another edition for the picked one that is not installed yet', () => {
    const profile = { extras: ['mod:warm'], removed: [], files: { 'mod:warm': ['fem.pack'] } }
    const have = ['full.pack', 'res1.pack', 'res2.pack']
    expect(launchOf(profile, have).packs.map((p) => p.file)).toEqual(['res1.pack', 'res2.pack'])
    const e = resolveProfile(catalog, index, empty, profile).entries[0]
    const lack = missingPacks(warm, e.packs, here(...have), e.picked)
    expect(lack.map((p) => p.file)).toEqual(['fem.pack'])
    expect(packsToFetch(warm, lack[0].file, ['fem.pack'])).toEqual(['fem.pack'])
    expect(neededParts(warm, ['fem.pack'])).toEqual(['Original Females'])
  })
  it('without a pick loads what is installed as before, extras above the main packs', () => {
    expect(launchOf({ extras: ['mod:warm'], removed: [] }, ['full.pack', 'lod.pack', 'res1.pack', 'res2.pack']).packs.map((p) => p.file)).toEqual(['lod.pack', 'full.pack', 'res1.pack', 'res2.pack'])
  })
  it('holds for a mod that only comes along and keeps the other mods as they are', () => {
    const r = resolveProfile(catalog, index, empty, { extras: ['mod:faction'], removed: [], files: { 'mod:warm': ['lod.pack'] } })
    expect(r.entries.map((e) => [e.key, e.packs])).toEqual([['mod:faction', undefined], ['mod:warm', ['lod.pack', 'res1.pack', 'res2.pack']]])
  })
  it('changes a template entry only in its optional files', () => {
    const preset = { ...empty, id: 't', entries: [{ pack: 'res1.pack', target: { mod: 'warm' } }, { pack: 'lod.pack', target: { mod: 'warm' } }, { pack: 'res2.pack', target: { mod: 'warm' } }] } as unknown as Preset
    const packs = (files: string[]) => resolveProfile(catalog, index, preset, { extras: [], removed: [], files: { 'mod:warm': files } }).entries[0]
    expect(packs(['lod.pack']).packs).toEqual(['res1.pack', 'lod.pack', 'res2.pack'])
    expect(packs([]).packs).toEqual(['res1.pack', 'res2.pack'])
    expect(packs(['fem.pack', 'lod.pack']).packs).toEqual(['fem.pack', 'res1.pack', 'lod.pack', 'res2.pack'])
    expect(packs(['fem.pack']).pack).toBe('res1.pack')
  })
})

describe('lists of others', () => {
  const list = (id: string, ...entries: [string, string][]) => ({ ...empty, id, entries: entries.map(([pack, m]) => ({ pack, target: { mod: m } })) }) as unknown as Preset
  const entry = (preset: Preset, key: string, files: string[], x: Partial<Parameters<typeof resolveProfile>[3]> = {}) =>
    resolveProfile(catalog, index, preset, { extras: [], removed: [], files: { [key]: files }, ...x }).entries.find((e) => e.key === key)!
  it('keep the main packs of a mod the list only names, and its version is the player\'s', () => {
    const named = list('n', ['look', 'look'])
    expect(entry(named, 'mod:look', ['hair.pack']).packs).toEqual(['hair.pack', 'skin_a.pack'])
    expect(entry(named, 'mod:look', []).packs).toEqual(['skin_a.pack'])
    const chosen = entry(named, 'mod:look', [], { variants: { 'mod:look': { skin: 'skin_b.pack' } } })
    expect([chosen.packs, chosen.picked, chosen.fixed]).toEqual([['skin_b.pack'], ['skin_b.pack'], undefined])
    expect(entry(list('f', ['skin_b.pack', 'look']), 'mod:look', ['hair.pack'])).toMatchObject({ packs: ['hair.pack', 'skin_b.pack'], picked: ['hair.pack'], fixed: true })
  })
  it('bring what a picked file needs, but nothing the list left out itself', () => {
    const keys = (preset: Preset, files: string[]) => resolveProfile(catalog, index, preset, { extras: [], removed: [], files: { 'mod:confeds': files } }).entries.map((e) => e.key)
    expect(keys(list('c', ['one.pack', 'confeds']), ['one.pack', 'zealots.pack'])).toEqual(['mod:confeds', 'mod:atb'])
    expect(keys(list('c', ['zealots.pack', 'confeds']), ['zealots.pack'])).toEqual(['mod:confeds'])
  })
  it('let a file go with a main pack only the list names', () => {
    const voice = mod('voice', [pack('plain.pack', { exclusiveGroup: 'v' }), pack('forvoice.pack', { exclusiveGroup: 'v' }), pack('voice.pack', { optional: true, onlyWith: ['forvoice.pack'] })])
    expect(packsWithPick(voice, ['voice.pack'], {}, ['forvoice.pack'])).toEqual(['voice.pack', 'forvoice.pack'])
    expect(packsWithPick(voice, ['voice.pack'], {}, ['plain.pack'])).toEqual(['plain.pack'])
  })
  it('stand where their first loaded pack stands in the list', () => {
    const azr = mod('azr', [pack('azr.pack'), pack('over.pack', { optional: true })])
    const i2 = buildIndex({ ...catalog, mods: [...catalog.mods, azr] } as Catalog)
    const preset = list('o', ['over.pack', 'azr'], ['atb.pack', 'atb'], ['skin_a.pack', 'look'], ['azr.pack', 'azr'], ['faction.pack', 'faction'], ['res1.pack', 'warm'])
    const keys = (files?: string[]) => resolveProfile(catalog, i2, preset, { extras: [], removed: [], ...(files ? { files: { 'mod:azr': files } } : {}) }).entries.map((e) => e.key.slice(4))
    expect(keys()).toEqual(['azr', 'atb', 'look', 'faction', 'warm'])
    expect(keys(['over.pack'])).toEqual(['azr', 'atb', 'look', 'faction', 'warm'])
    expect(keys([])).toEqual(['atb', 'look', 'azr', 'faction', 'warm'])
  })
  it('a pick of files the catalog no longer has is none', () => {
    const e = resolveProfile(catalog, index, empty, { extras: ['mod:confeds'], removed: [], files: { 'mod:confeds': ['renamed.pack'] } }).entries[0]
    expect([e.packs, e.picked]).toEqual([undefined, undefined])
  })
  it('a mod with every file switched off is not missing', () => {
    const r = launchOf({ extras: ['mod:confeds'], removed: [], files: { 'mod:confeds': [] } }, ['all.pack'], 'mod:confeds')
    expect([r.packs, r.missing]).toEqual([[], []])
  })
})

describe('what a file does to the playset', () => {
  it('names the mods it breaks, and the playset counts the conflict once it is picked', () => {
    expect(fileClash(index, warm, 'full.pack', ['mod:atb'])).toEqual({ mods: ['atb'] })
    expect(fileClash(index, warm, 'fem.pack', ['mod:atb'])).toBeNull()
    const conflicts = (files: string[]) => resolveProfile(catalog, index, empty, { extras: ['mod:atb', 'mod:warm'], removed: [], files: { 'mod:warm': files } }).conflicts.length
    expect([conflicts([]), conflicts(['fem.pack']), conflicts(['full.pack'])]).toEqual([0, 0, 1])
  })
  it('says for whom it is not', () => {
    const m = mod('azr', [pack('a.pack'), pack('over.pack', { optional: true, notFor: ['Miao Ying'] })])
    expect(fileClash(index, m, 'over.pack', [], ['Miao Ying'])).toEqual({ mods: [], character: 'Miao Ying' })
    expect(fileClash(index, m, 'over.pack', [], ['Azazel'])).toBeNull()
  })
  it('brings along what the file needs', () => {
    expect(fileNeeds(index, confeds, 'zealots.pack', [])).toEqual(['atb'])
    const keys = (files: string[]) => resolveProfile(catalog, index, empty, { extras: ['mod:confeds'], removed: [], files: { 'mod:confeds': files } }).entries.map((e) => e.key)
    expect(keys(['zealots.pack'])).toContain('mod:atb')
    expect(keys(['one.pack'])).not.toContain('mod:atb')
  })
  it('knows a file that is a mod of its own too', () => {
    const lod = mod('lodmod', [pack('LOD.pack')])
    const i2 = buildIndex({ ...catalog, mods: [...catalog.mods, lod] } as Catalog)
    expect(fileElsewhere(i2, warm, 'lod.pack', ['mod:lodmod', 'mod:warm'])).toBe('lodmod')
    expect(fileElsewhere(i2, warm, 'lod.pack', ['mod:warm'])).toBeUndefined()
    expect(filesHere(warm, here('lod.pack', 'other.pack')).map((p) => p.file)).toEqual(['lod.pack'])
  })
  it('goes with the mod when it is taken out', () => {
    const p = withPick({ extras: ['mod:look'], removed: [] } as { extras: string[]; removed: string[]; files?: Record<string, string[]>; variants?: Record<string, Record<string, string>> }, 'mod:look', { files: ['hair.pack'], variants: { skin: 'skin_b.pack' } })
    expect([p.files, p.variants]).toEqual([{ 'mod:look': ['hair.pack'] }, { 'mod:look': { skin: 'skin_b.pack' } }])
    expect(takeModsOut(p, new Set(), ['mod:look']).files).toEqual({})
  })
})
