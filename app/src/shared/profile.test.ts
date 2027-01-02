import { describe, expect, it } from 'vitest'
import type { Catalog, Mod } from '@catalog/schema'
import { buildIndex } from './match'
import { activeProfile, candidates, defaultPacksOf, dependentsOf, EMPTY_PRESET, everythingOn, neededButOff, putModsBack, resolveProfile, switched, takeModsOut, withNeeds, type Profile } from './profile'

function mod(id: string, extra: Partial<Mod> = {}): Mod {
  return {
    id, name: id, authors: [], kind: 'units', summary: '', tags: [], sources: {}, packs: [], relations: [],
    curation: { lastChecked: '2026-10-31', confidence: 'high' }, ...extra
  }
}
const src = { type: 'loverslab' as const }

const catalog: Catalog = {
  schemaVersion: 1, generatedAt: '', sources: [], tiers: [], notes: [], campaignGuides: [], external: [],
  mods: [
    mod('framework', { kind: 'framework' }),
    mod('atb', { kind: 'campaign', playAs: [{ character: 'Alarielle' }],
      relations: [{ kind: 'recommends', target: { mod: 'lyra' }, note: 'legendary hero', source: src }] }),
    mod('lyra', { relations: [{ kind: 'requires', target: { mod: 'lyra-assets' }, source: src }] }),
    mod('lyra-assets', { kind: 'assets' }),
    mod('atb-es', { kind: 'translation', relations: [{ kind: 'extends', target: { mod: 'atb' }, source: src }] }),
    mod('other-es', { kind: 'translation', relations: [{ kind: 'extends', target: { mod: 'elsewhere' }, source: src }] }),
    mod('alarielle-skin', { kind: 'reskin', playAs: [{ character: 'Alarielle' }] }),
    mod('ascension', { kind: 'campaign', relations: [{ kind: 'incompatible', target: { mod: 'framework' }, source: src }] }),
    mod('unrelated', {}),
    mod('ui-mod', { kind: 'utility', tags: ['general', 'ui'] })
  ],
  presets: [{
    id: 'alarielle', name: 'Alarielle', playAs: ['Alarielle'], phase: 'early', origin: 'tested', source: { type: 'discord' },
    entries: [
      { pack: 'atb.pack', from: 'steam', steamId: '1', target: { mod: 'atb' } },
      { pack: 'fw.pack', from: 'steam', steamId: '2', target: { mod: 'framework' } }
    ]
  }]
}
const index = buildIndex(catalog)
const preset = catalog.presets[0]

describe('candidates', () => {
  const list = candidates(catalog, index, preset, { extras: [], removed: [] })
  const byKey = new Map(list.map((c) => [c.key, c]))

  it('groups recommendations, character mods and the rest', () => {
    expect(byKey.get('mod:lyra')?.group).toBe('recommended')
    expect(byKey.get('mod:atb-es')?.group).toBe('translation')
    expect(byKey.get('mod:alarielle-skin')?.group).toBe('character')
    expect(byKey.get('mod:unrelated')?.group).toBe('other')
    expect(byKey.get('mod:ui-mod')?.group).toBe('general')
  })

  it('offers only translations of mods in the profile and never the profile mods themselves', () => {
    expect(byKey.has('mod:other-es')).toBe(false)
    expect(byKey.has('mod:atb')).toBe(false)
  })

  it('does not take what builds on a general mod of the list for a part of it (MIXER: Lustria Rises, Immortal Empires Expanded)', () => {
    const unlocker = mod('mixer', { kind: 'campaign', tags: ['general'] })
    const overhaul = mod('overhaul', { tags: ['general'], relations: [{ kind: 'requires', target: { mod: 'mixer' }, source: src }] })
    const addOn = mod('addon', { relations: [{ kind: 'requires', target: { mod: 'atb' }, source: src }] })
    const cat: Catalog = { ...catalog, mods: [...catalog.mods, unlocker, overhaul, addOn],
      presets: [{ ...preset, entries: [...preset.entries, { pack: 'mixer.pack', from: 'steam', steamId: '3', target: { mod: 'mixer' } }] }] }
    const ix = buildIndex(cat)
    const got = new Map(candidates(cat, ix, cat.presets[0], { extras: [], removed: [] }).map((c) => [c.key, c]))
    expect(got.get('mod:overhaul')?.reasons ?? []).not.toContain('Extends mixer')
    expect(got.get('mod:addon')?.reasons).toContain('Extends atb')
  })

  it('takes nothing from a mod the list loads only part of (Katarin lists: the framework pack of Lazy\'s Miao Ying progression)', () => {
    const story = mod('story', { kind: 'progression', packs: [{ file: 'story.pack', from: 'steam' }, { file: 'fw.pack', from: 'steam' }],
      relations: [{ kind: 'recommends', target: { mod: 'flags' }, source: src }] })
    const cards = mod('cards', { kind: 'submod', relations: [{ kind: 'requires', target: { mod: 'story' }, source: src }] })
    const flags = mod('flags')
    const cat: Catalog = { ...catalog, mods: [...catalog.mods, story, cards, flags],
      presets: [{ ...preset, entries: [...preset.entries, { pack: 'fw.pack', from: 'steam', target: { mod: 'story' } }] }] }
    const ix = buildIndex(cat)
    const got = new Map(candidates(cat, ix, cat.presets[0], { extras: [], removed: [] }).map((c) => [c.key, c]))
    expect(got.get('mod:cards')?.reasons ?? []).not.toContain('Extends story')
    expect(got.get('mod:flags')?.reasons ?? []).not.toContain('Recommended by story')
    // An added mod that needs the story's own pack by name brings it: both count again. So does a list with the story but not what it uses.
    const need = mod('need', { relations: [{ kind: 'requires', target: { mod: 'story' }, pack: 'story.pack', source: src }] })
    const withNeed: Catalog = { ...cat, mods: [...cat.mods, need] }
    const brought = new Map(candidates(withNeed, buildIndex(withNeed), cat.presets[0], { extras: ['mod:need'], removed: [] }).map((c) => [c.key, c]))
    expect(brought.get('mod:cards')?.reasons).toContain('Extends story')
    expect(new Map(candidates(withNeed, buildIndex(withNeed), cat.presets[0], { extras: [], removed: [] }).map((c) => [c.key, c])).get('mod:need')?.needsWhole).toEqual(['mod:story'])
    const bare: Catalog = { ...cat, presets: [{ ...preset, entries: [...preset.entries, { pack: 'story.pack', from: 'steam', target: { mod: 'story' } }] }] }
    expect(new Map(candidates(bare, buildIndex(bare), bare.presets[0], { extras: [], removed: [] }).map((c) => [c.key, c])).get('mod:cards')?.reasons).toContain('Extends story')
    // The whole mod: both count again.
    const whole: Catalog = { ...cat, presets: [{ ...cat.presets[0], entries: [...cat.presets[0].entries, { pack: 'story.pack', from: 'steam', target: { mod: 'story' } }] }] }
    const all = new Map(candidates(whole, buildIndex(whole), whole.presets[0], { extras: [], removed: [] }).map((c) => [c.key, c]))
    expect(all.get('mod:cards')?.reasons).toContain('Extends story')
    expect(all.get('mod:flags')?.reasons).toContain('Recommended by story')
  })

  it('counts the version a mod needs by name in what it conflicts with, and never changes what an imported list names', () => {
    const beasts = mod('beasts', { packs: [{ file: 'light.pack', from: 'steam', exclusiveGroup: 'v' }, { file: 'full.pack', from: 'steam', exclusiveGroup: 'v' }],
      relations: [{ kind: 'incompatible', target: { mod: 'vassals' }, condition: 'with the full version', whenPack: 'full.pack', source: src }] })
    const vassals = mod('vassals')
    const version = mod('version', { relations: [{ kind: 'requires', target: { mod: 'beasts' }, pack: 'full.pack', source: src }] })
    const cat: Catalog = { ...catalog, mods: [beasts, vassals, version], presets: [] }
    const ix = buildIndex(cat)
    const of = (p: Parameters<typeof candidates>[3], key: string) => candidates(cat, ix, EMPTY_PRESET, p).find((c) => c.key === key)!
    expect(of({ extras: ['mod:vassals'], removed: [] }, 'mod:beasts').conflicts).toEqual([])
    expect(of({ extras: ['mod:vassals'], removed: [] }, 'mod:version').conflicts).toEqual(['mod:vassals'])
    expect(of({ extras: ['mod:version'], removed: [] }, 'mod:vassals').conflicts).toEqual(['mod:beasts'])
    // A clash that was there before is not the candidate's.
    const old = { ...cat, mods: [{ ...beasts, relations: [{ kind: 'incompatible' as const, target: { mod: 'vassals' }, source: src }] }, vassals, version] }
    expect(candidates(old, buildIndex(old), EMPTY_PRESET, { extras: ['mod:vassals', 'mod:beasts'], removed: [] }).find((c) => c.key === 'mod:version')!.conflicts).toEqual([])
    const imported = { source: 't', at: '', order: ['mod:beasts'], packs: { 'mod:beasts': ['light.pack'] } }
    expect(of({ extras: ['mod:beasts', 'mod:version'], removed: [], imported }, 'mod:vassals').conflicts).toEqual([])
  })

  it('sets a mod aside that is only here for its files, unless its story is played', () => {
    const story = mod('story', { kind: 'campaign', playAs: [{ character: 'Alarielle' }] as never, packs: [{ file: 'story.pack', from: 'steam' }, { file: 'assets.pack', from: 'steam' }] })
    const realm = mod('realm', { kind: 'campaign', playAs: [{ character: 'Miao Ying' }] as never, relations: [{ kind: 'requires', target: { mod: 'story' }, files: ['assets.pack'], wholeFor: ['Sigvald'], source: src }] })
    const looks = mod('looks', { kind: 'submod', relations: [{ kind: 'requires', target: { mod: 'story' }, source: src }] })
    const other = mod('other', { kind: 'submod', relations: [{ kind: 'requires', target: { mod: 'story' }, source: src }] })
    const cat: Catalog = { ...catalog, mods: [story, realm, looks, other], presets: [] }
    const ix = buildIndex(cat)
    const look = (extras: string[], playAs?: string[]) => {
      const c = candidates(cat, ix, EMPTY_PRESET, { extras, removed: [], ...(playAs ? { playAs, playAsChosen: true } : {}) }).find((x) => x.key === 'mod:looks')!
      return { tied: c.reasons.includes('Extends story'), needsWhole: c.needsWhole }
    }
    // What loads is the same either way: the story comes along whole.
    expect(resolveProfile(cat, ix, EMPTY_PRESET, { extras: ['mod:realm'], removed: [] }).entries.map((e) => e.key).sort()).toEqual(['mod:realm', 'mod:story'])
    expect(look(['mod:realm'])).toEqual({ tied: false, needsWhole: ['mod:story'] })
    expect(look(['mod:realm'], ['Miao Ying'])).toEqual({ tied: false, needsWhole: ['mod:story'] })
    expect(look(['mod:realm'], ['Alarielle'])).toEqual({ tied: true, needsWhole: [] })
    expect(look(['mod:realm'], ['Sigvald'])).toEqual({ tied: true, needsWhole: [] })
    // Added by the player, or needed whole by another mod: it counts.
    expect(look(['mod:realm', 'mod:story'], ['Miao Ying'])).toEqual({ tied: true, needsWhole: [] })
    expect(look(['mod:realm', 'mod:other'], ['Miao Ying'])).toEqual({ tied: true, needsWhole: [] })
  })

  it('loads only the files others need of a mod when the player wants it so, and all of it once something needs more', () => {
    const story = mod('story', { kind: 'campaign', packs: [{ file: 'story.pack', from: 'steam', steamId: '1' }, { file: 'assets.pack', from: 'steam', steamId: '2' }, { file: 'extra.pack', from: 'download', optional: true }] })
    const realm = mod('realm', { kind: 'campaign', relations: [{ kind: 'requires', target: { mod: 'story' }, files: ['assets.pack'], wholeWith: ['sfo'], source: src }] })
    const needs = mod('needs', { kind: 'submod', relations: [{ kind: 'requires', target: { mod: 'story' }, pack: 'story.pack', source: src }] })
    const builds = mod('builds', { kind: 'submod', relations: [{ kind: 'extends', target: { mod: 'story' }, source: src }] })
    const words = mod('words', { kind: 'translation', relations: [{ kind: 'extends', target: { mod: 'story' }, source: src }] })
    const sfo = mod('sfo', { kind: 'patch' })
    const cat: Catalog = { ...catalog, mods: [story, realm, needs, builds, words, sfo], presets: [] }
    const ix = buildIndex(cat)
    const of = (extras: string[], more: Partial<Profile> = {}) => resolveProfile(cat, ix, EMPTY_PRESET, { extras: extras.map((k) => `mod:${k}`), removed: [], filesOnly: ['mod:story'], ...more }).entries.find((e) => e.key === 'mod:story')!
    // Without the player's word nothing is different from before.
    expect(of(['realm'], { filesOnly: undefined })).toMatchObject({ origin: 'dependency', needed: { files: ['assets.pack'], by: ['mod:realm'], whole: [] } })
    expect(of(['realm'], { filesOnly: undefined }).packs).toBeUndefined()
    // Only the assets, from their own Workshop item and with no stand-in; a file picked of the whole mod goes, too.
    expect(of(['realm', 'words'], { files: { 'mod:story': ['extra.pack'] } })).toMatchObject({ only: true, packs: ['assets.pack'], exact: ['assets.pack'], steamId: '2', from: 'steam', asListed: true })
    for (const k of ['needs', 'builds', 'sfo']) expect(of(['realm', k]), k).toMatchObject({ needed: { whole: [`mod:${k}`] } })
    for (const k of ['needs', 'builds', 'sfo']) expect(of(['realm', k]).only, k).toBeUndefined()
    // Added by the player it is there for itself; taken out, the choice goes with it.
    expect(of(['realm', 'story']).only).toBeUndefined()
    expect(takeModsOut({ extras: ['mod:story'], removed: [], filesOnly: ['mod:story'] } as unknown as Profile, new Set(), ['mod:story']).filesOnly).toEqual([])
    // What needs the whole mod would bring it back: said of the candidate.
    const c = candidates(cat, ix, EMPTY_PRESET, { extras: ['mod:realm'], removed: [], filesOnly: ['mod:story'] })
    expect(c.find((x) => x.key === 'mod:needs')!.needsWhole).toEqual(['mod:story'])
    expect(c.find((x) => x.key === 'mod:builds')!.reasons).toEqual([])
  })

  it('reports dependencies and conflicts of each option', () => {
    expect(byKey.get('mod:lyra')?.addsDependencies).toEqual(['mod:lyra-assets'])
    expect(byKey.get('mod:ascension')?.conflicts).toEqual(['mod:framework'])
  })

  it('does not offer a mod whose packs the profile already loads (a page bundling two Workshop items)', () => {
    const bundle = mod('bundle', { kind: 'progression', packs: [
      { file: 'ATB.pack', from: 'steam' }, { file: 'fw.pack', from: 'steam' }, { file: 'extra.pack', from: 'download', optional: true }
    ] })
    const half = mod('half', { packs: [{ file: 'atb.pack', from: 'steam' }, { file: 'new.pack', from: 'download' }] })
    const cat = { ...catalog, mods: [...catalog.mods, bundle, half] }
    const keys = candidates(cat, buildIndex(cat), preset, { extras: [], removed: [] }).map((c) => c.key)
    expect(keys).not.toContain('mod:bundle')
    expect(keys).toContain('mod:half')
  })
})

describe('options of a mod with versions', () => {
  it('offers what holds for one version only while the list loads that version', () => {
    const c: Catalog = { ...catalog, mods: [...catalog.mods,
      mod('cb', { packs: [{ file: 'light.pack', from: 'download', exclusiveGroup: 'v' }, { file: 'full.pack', from: 'steam', exclusiveGroup: 'v' }],
        relations: [
          { kind: 'recommends', target: { mod: 'unrelated' }, condition: 'with the full version', whenPack: 'full.pack', source: src },
          { kind: 'recommends', target: { mod: 'ui-mod' }, source: src }] }),
      mod('cb-addon', { kind: 'submod', relations: [{ kind: 'requires', target: { mod: 'cb' }, pack: 'full.pack', source: src }] })] }
    const ix = buildIndex(c)
    const tied = (variants?: Record<string, Record<string, string>>) => candidates(c, ix, preset, { extras: ['mod:cb'], removed: [], variants })
      .filter((x) => x.group === 'recommended' && x.reasons.some((r) => /cb/.test(r))).map((x) => x.key).sort()
    expect(tied()).toEqual(['mod:ui-mod']) // the first version (light) is the one an added mod loads
    expect(tied({ 'mod:cb': { v: 'full.pack' } })).toEqual(['mod:cb-addon', 'mod:ui-mod', 'mod:unrelated'])
  })
})

describe('alternatives', () => {
  it('marks other members of an exclusive group as alternatives once one is in the profile', () => {
    const cat: Catalog = {
      ...catalog,
      mods: [
        ...catalog.mods,
        mod('uuu-alarielle'), mod('uuu-morathi'),
        mod('readman', { relations: [
          { kind: 'optional', target: { mod: 'uuu-alarielle' }, exclusiveGroup: 'uuu', source: src },
          { kind: 'optional', target: { mod: 'uuu-morathi' }, exclusiveGroup: 'uuu', source: src }
        ] })
      ]
    }
    const p = { ...preset, entries: [...preset.entries, { pack: 'r.pack', from: 'steam' as const, target: { mod: 'readman' } }] }
    const list = candidates(cat, buildIndex(cat), p, { extras: ['mod:uuu-alarielle'], removed: [] })
    expect(list.find((c) => c.key === 'mod:uuu-morathi')?.alternativeTo).toEqual(['mod:uuu-alarielle'])
  })
})

describe('resolveProfile', () => {
  it('adds dependencies, keeps the base order and places extras above what they extend', () => {
    const r = resolveProfile(catalog, index, preset, { extras: ['mod:lyra', 'mod:atb-es'], removed: [] })
    expect(r.entries.map((e) => e.key)).toEqual(['mod:atb-es', 'mod:atb', 'mod:framework', 'mod:lyra', 'mod:lyra-assets'])
    expect(r.entries.find((e) => e.key === 'mod:lyra-assets')?.origin).toBe('dependency')
  })

  it('takes a requirement as met by a mod that replaces it', () => {
    const c = { ...catalog, mods: [...catalog.mods, mod('merged', { relations: [{ kind: 'supersedes', target: { mod: 'lyra-assets' }, source: src }] })] }
    const ix = buildIndex(c)
    const r = resolveProfile(c, ix, preset, { extras: ['mod:merged', 'mod:lyra'], removed: [] })
    expect(r.entries.map((e) => e.key)).not.toContain('mod:lyra-assets')
  })

  it('loads the pack a requirement names of a mod with versions', () => {
    const c = { ...catalog, mods: [...catalog.mods,
      mod('beasts', { packs: [{ file: 'light.pack', from: 'download', exclusiveGroup: 'v' }, { file: 'full.pack', from: 'steam', exclusiveGroup: 'v' }] }),
      mod('sla', { relations: [{ kind: 'requires', target: { mod: 'beasts' }, pack: 'full.pack', source: src }] })] }
    const r = resolveProfile(c, buildIndex(c), preset, { extras: ['mod:sla'], removed: [] })
    expect(r.entries.find((e) => e.key === 'mod:beasts')?.packs).toEqual(['full.pack'])
    // No other version stands in for it (dd_bst needs a resource only Community Beastmen's full version has).
    expect(r.entries.find((e) => e.key === 'mod:beasts')?.exact).toEqual(['full.pack'])
  })

  it("keeps a mod's other main packs when a requirement names one of them (CCC names ATB's campaign pack, its assets stay)", () => {
    const c = { ...catalog, mods: [...catalog.mods,
      mod('story', { packs: [{ file: 'story.pack', from: 'steam' }, { file: 'assets.pack', from: 'steam' }, { file: 'extra.pack', from: 'download', optional: true }] }),
      mod('art', { relations: [{ kind: 'requires', target: { mod: 'story' }, pack: 'story.pack', source: src }] })] }
    const r = resolveProfile(c, buildIndex(c), preset, { extras: ['mod:story', 'mod:art'], removed: [] })
    expect(r.entries.find((e) => e.key === 'mod:story')?.packs).toEqual(['story.pack', 'assets.pack'])
  })

  it('applies a requirement tied to one of its own packs when that pack is loaded', () => {
    const c = { ...catalog, mods: [...catalog.mods,
      mod('seduce', { packs: [{ file: 'cth.pack', from: 'download', optional: true, note: 'Alarielle version' }, { file: 'kat.pack', from: 'download', optional: true, note: 'Katarin version' }],
        relations: [
          { kind: 'requires', target: { mod: 'lyra-assets' }, condition: 'Alarielle version (cth)', whenPack: 'cth.pack', source: src },
          { kind: 'requires', target: { mod: 'unrelated' }, condition: 'Katarin version (kat)', whenPack: 'kat.pack', source: src }] })] }
    const r = resolveProfile(c, buildIndex(c), preset, { extras: ['mod:seduce'], removed: [] })
    expect(r.entries.map((e) => e.key)).toContain('mod:lyra-assets')
    expect(r.entries.map((e) => e.key)).not.toContain('mod:unrelated')
  })

  it('puts a reskin the player picked on top, so it beats the template mods that change the same models', () => {
    const r = resolveProfile(catalog, index, preset, { extras: ['mod:unrelated', 'mod:alarielle-skin'], removed: [] })
    expect(r.entries.map((e) => e.key)).toEqual(['mod:alarielle-skin', 'mod:atb', 'mod:framework', 'mod:unrelated'])
  })

  it('makes the version the player chose for an added mod the pack it needs, whatever else is installed', () => {
    const c: Catalog = { ...catalog, mods: [...catalog.mods, mod('cb', { packs: [
      { file: 'light.pack', from: 'download', exclusiveGroup: 'v' }, { file: 'full.pack', from: 'steam', steamId: '9', exclusiveGroup: 'v' }, { file: 'extra.pack', from: 'download', optional: true }] })] }
    const ix = buildIndex(c)
    const cb = (variants?: Record<string, Record<string, string>>) => resolveProfile(c, ix, preset, { extras: ['mod:cb'], removed: [], variants }).entries.find((e) => e.key === 'mod:cb')!
    expect([cb({ 'mod:cb': { v: 'light.pack' } }).pack, cb({ 'mod:cb': { v: 'light.pack' } }).packs]).toEqual(['light.pack', ['light.pack']])
    expect(cb({ 'mod:cb': { v: 'full.pack' } }).packs).toEqual(['full.pack'])
    expect(cb().pack).toBeUndefined() // no choice: the first installed version loads, as before
  })

  it("puts an army's look below the character looks the player picked, in either order of adding", () => {
    const c: Catalog = { ...catalog, mods: [...catalog.mods, mod('army', { kind: 'reskin', factionLook: ['high elves'] })] }
    for (const extras of [['mod:army', 'mod:alarielle-skin'], ['mod:alarielle-skin', 'mod:army']]) {
      const r = resolveProfile(c, buildIndex(c), preset, { extras, removed: [] })
      expect(r.entries.map((e) => e.key).slice(0, 3)).toEqual(['mod:alarielle-skin', 'mod:army', 'mod:atb'])
    }
  })

  it('keeps the load-order rules between added mods, whichever of them declares the rule', () => {
    // The Lin case: the translation must beat the framework, the framework must beat ATB; the framework comes in as a
    // dependency of the campaign the translation is added above, after the translation was placed.
    const c: Catalog = { ...catalog, mods: [...catalog.mods,
      mod('gf', { kind: 'framework', loadOrder: { above: [{ mod: 'atb' }], below: [{ mod: 'lin-en' }] } }),
      mod('drycha', { kind: 'campaign', relations: [{ kind: 'requires', target: { mod: 'gf' }, source: src }] }),
      mod('lin-en', { kind: 'translation', loadOrder: { above: [{ mod: 'drycha' }, { mod: 'gf' }] },
        relations: [{ kind: 'extends', target: { mod: 'drycha' }, source: src }] })] }
    const r = resolveProfile(c, buildIndex(c), preset, { extras: ['mod:drycha', 'mod:lin-en'], removed: [] })
    const keys = r.entries.map((e) => e.key)
    const at = (k: string) => keys.indexOf(`mod:${k}`)
    expect(at('lin-en')).toBeLessThan(at('gf'))
    expect(at('gf')).toBeLessThan(at('atb'))
    expect(at('lin-en')).toBeLessThan(at('drycha'))
    expect(keys.filter((k) => ['mod:atb', 'mod:framework'].includes(k))).toEqual(['mod:atb', 'mod:framework'])
  })

  it('puts an added submod above what it builds on even when its own rule would place it lower', () => {
    const c: Catalog = { ...catalog, mods: [...catalog.mods,
      mod('ui-theme', { kind: 'submod', loadOrder: { above: [{ mod: 'framework' }] }, relations: [{ kind: 'requires', target: { mod: 'atb' }, source: src }] })] }
    const keys = resolveProfile(c, buildIndex(c), preset, { extras: ['mod:ui-theme'], removed: [] }).entries.map((e) => e.key)
    expect(keys).toEqual(['mod:ui-theme', 'mod:atb', 'mod:framework'])
  })

  it('treats incompatibilities inside a tested template as notes and ignores conditional ones', () => {
    const cat: Catalog = {
      ...catalog,
      mods: [
        mod('x', { relations: [
          { kind: 'incompatible', target: { mod: 'y' }, note: 'only the old version', source: src },
          { kind: 'incompatible', target: { mod: 'z' }, condition: 'when playing as Miao', source: src }
        ] }),
        mod('y'), mod('z')
      ]
    }
    const tested = { ...preset, entries: [{ pack: 'x.pack', from: 'steam' as const, target: { mod: 'x' } }, { pack: 'y.pack', from: 'steam' as const, target: { mod: 'y' } }] }
    const r = resolveProfile(cat, buildIndex(cat), tested, { extras: ['mod:z'], removed: [] })
    expect(r.conflicts).toEqual([])
    expect(r.notes.map((n) => n.note)).toEqual(['only the old version'])
  })

  it('drops removed base entries and reports conflicts', () => {
    const r = resolveProfile(catalog, index, preset, { extras: ['mod:ascension'], removed: ['mod:atb'] })
    expect(r.entries.map((e) => e.key)).not.toContain('mod:atb')
    expect(r.conflicts).toHaveLength(1)
  })
})

describe('switching mods off in the load order', () => {
  it('leaves switched-off added mods out of what is loaded, and with them what only they needed', () => {
    const p = { extras: ['mod:lyra', 'mod:atb-es'], removed: [], off: ['mod:lyra'] }
    const loaded = resolveProfile(catalog, index, preset, activeProfile(p)).entries.map((e) => e.key)
    expect(loaded).toEqual(['mod:atb-es', 'mod:atb', 'mod:framework'])
    // the view lists everything, the switched-off ones in their places
    const all = resolveProfile(catalog, index, preset, everythingOn({ ...p, removed: ['mod:framework'] })).entries.map((e) => e.key)
    expect(all).toEqual(['mod:atb-es', 'mod:atb', 'mod:framework', 'mod:lyra', 'mod:lyra-assets'])
  })

  it('names what needs a mod before it is switched off, also through a chain', () => {
    const c = { ...catalog, mods: [...catalog.mods, mod('lyra-patch', { relations: [{ kind: 'requires', target: { mod: 'lyra' }, source: src }] })] }
    const ix = buildIndex(c)
    const loaded = resolveProfile(c, ix, preset, { extras: ['mod:lyra', 'mod:lyra-patch'], removed: [] }).entries.map((e) => e.key)
    expect(dependentsOf(ix, loaded, 'mod:lyra-assets').sort()).toEqual(['mod:lyra', 'mod:lyra-patch'])
    expect(dependentsOf(ix, loaded, 'mod:lyra')).toEqual(['mod:lyra-patch'])
    expect(dependentsOf(ix, loaded, 'mod:framework')).toEqual([])
  })

  it('also names what needs a mod only through one of its packs', () => {
    const c = { ...catalog, mods: [...catalog.mods, mod('miao', { packs: [{ file: 'miao.pack', from: 'steam' }], relations: [{ kind: 'requires', target: { mod: 'lyra-assets' }, condition: 'only with miao.pack', whenPack: 'miao.pack', source: src }] })] }
    const ix = buildIndex(c)
    expect(dependentsOf(ix, ['mod:miao', 'mod:lyra-assets'], 'mod:lyra-assets', defaultPacksOf(ix))).toEqual(['mod:miao'])
    expect(dependentsOf(ix, ['mod:miao', 'mod:lyra-assets'], 'mod:lyra-assets', () => ['other.pack'])).toEqual([])
  })

  it('keeps a mod off that a loaded mod needs when the player says so, and what only it needed with it', () => {
    const base = new Set(['mod:atb', 'mod:framework'])
    // a requirement that came along: off anyway, it does not come back, nor does what only it would need
    const c = { ...catalog, mods: [...catalog.mods.filter((m) => m.id !== 'lyra-assets'), mod('lyra-assets', { kind: 'assets', relations: [{ kind: 'requires', target: { mod: 'unrelated' }, source: src }] })] }
    const ix = buildIndex(c)
    const p0: Pick<Profile, 'extras' | 'removed' | 'off' | 'forcedOff'> = { extras: ['mod:lyra'], removed: [] }
    expect(resolveProfile(c, ix, preset, p0).entries.map((e) => e.key).sort()).toEqual(['mod:atb', 'mod:framework', 'mod:lyra', 'mod:lyra-assets', 'mod:unrelated'])
    const p1 = switched(p0, base, ['mod:lyra-assets'], false, true)
    expect(p1.forcedOff).toEqual(['mod:lyra-assets'])
    const loaded = resolveProfile(c, ix, preset, activeProfile(p1)).entries.map((e) => e.key)
    expect([...loaded].sort()).toEqual(['mod:atb', 'mod:framework', 'mod:lyra'])
    expect([...neededButOff(ix, loaded, p1.forcedOff)]).toEqual([['mod:lyra-assets', ['mod:lyra']]])
    // the view still lists it in its place
    expect(resolveProfile(c, ix, preset, everythingOn(p1)).entries.map((e) => e.key)).toContain('mod:lyra-assets')
    // switched on again it is an ordinary requirement
    const p2 = switched(p1, base, ['mod:lyra-assets'], true)
    expect(p2.forcedOff).toEqual([])
    expect(resolveProfile(c, ix, preset, activeProfile(p2)).entries.map((e) => e.key)).toContain('mod:lyra-assets')
  })

  it('switches a template mod and an added mod off anyway in their own lists', () => {
    const base = new Set(['mod:atb', 'mod:framework'])
    const c = { ...catalog, mods: [...catalog.mods, mod('fw-addon', { relations: [{ kind: 'requires', target: { mod: 'framework' }, source: src }] }),
      mod('addon2', { relations: [{ kind: 'requires', target: { mod: 'lyra' }, source: src }] })] }
    const ix = buildIndex(c)
    // a template mod an added mod needs: without "anyway" it would come back as that mod's requirement
    const plain = switched({ extras: ['mod:fw-addon'], removed: [] as string[] }, base, ['mod:framework'], false)
    expect(resolveProfile(c, ix, preset, activeProfile(plain)).entries.map((e) => e.key)).toContain('mod:framework')
    const anyway = switched<Pick<Profile, 'extras' | 'removed' | 'off' | 'forcedOff'>>({ extras: ['mod:fw-addon'], removed: [] }, base, ['mod:framework'], false, true)
    expect(anyway.removed).toEqual(['mod:framework'])
    expect(resolveProfile(c, ix, preset, activeProfile(anyway)).entries.map((e) => e.key)).not.toContain('mod:framework')
    // an added mod another added mod needs
    const added = switched<Pick<Profile, 'extras' | 'removed' | 'off' | 'forcedOff'>>({ extras: ['mod:lyra', 'mod:addon2'], removed: [] }, base, ['mod:lyra'], false, true)
    expect(added.off).toEqual(['mod:lyra'])
    const loaded = resolveProfile(c, ix, preset, activeProfile(added)).entries.map((e) => e.key)
    expect(loaded).not.toContain('mod:lyra')
    expect(neededButOff(ix, loaded, added.forcedOff).get('mod:lyra')).toEqual(['mod:addon2'])
  })
})

describe('taking mods out of a playset', () => {
  const base = new Set(['mod:atb', 'mod:framework'])
  type P = Pick<Profile, 'extras' | 'removed' | 'off' | 'forcedOff' | 'takenOut' | 'variants'>
  const p0: P = { extras: ['mod:lyra', 'mod:atb-es'], removed: [], variants: { 'mod:lyra': { g: 'a.pack' } } }
  const listed = (p: P) => resolveProfile(catalog, index, preset, everythingOn(p)).entries.map((e) => e.key).sort()
  const loaded = (p: P) => resolveProfile(catalog, index, preset, activeProfile(p)).entries.map((e) => e.key).sort()

  it('takes a template mod off the list, not only off, and puts it back', () => {
    const p1 = takeModsOut(p0, base, ['mod:framework'])
    expect(p1).toMatchObject({ removed: ['mod:framework'], takenOut: ['mod:framework'] })
    expect(listed(p1)).toEqual(['mod:atb', 'mod:atb-es', 'mod:lyra', 'mod:lyra-assets'])
    const p2 = putModsBack(p1, base, ['mod:framework'])
    expect(loaded(p2)).toEqual(loaded(p0))
    expect(p2.takenOut).toEqual([])
  })

  it('leaves it out when everything else is switched on, and lists one that is only off', () => {
    const p = switched(takeModsOut(p0, base, ['mod:framework']), base, ['mod:atb'], false)
    expect(listed(p)).toEqual(['mod:atb', 'mod:atb-es', 'mod:lyra', 'mod:lyra-assets'])
    expect(loaded(p)).not.toContain('mod:atb')
    expect(loaded(everythingOn(p))).toEqual(listed(p))
  })

  it('takes an added mod out with its chosen version, and brings it back as an added one', () => {
    const p1 = takeModsOut(p0, base, ['mod:lyra'])
    expect(p1).toMatchObject({ extras: ['mod:atb-es'], removed: [], takenOut: ['mod:lyra'], variants: {} })
    expect(listed(p1)).toEqual(['mod:atb', 'mod:atb-es', 'mod:framework'])
    expect(putModsBack(p1, base, ['mod:lyra']).extras).toEqual(['mod:atb-es', 'mod:lyra'])
  })

  it('keeps one out that a loaded mod needs when the player says so', () => {
    const p1 = takeModsOut(p0, base, ['mod:lyra-assets'], true)
    expect(p1).toMatchObject({ forcedOff: ['mod:lyra-assets'], takenOut: ['mod:lyra-assets'] })
    expect(listed(p1)).toEqual(['mod:atb', 'mod:atb-es', 'mod:framework', 'mod:lyra'])
    expect(loaded(p1)).toEqual(listed(p1))
    expect(loaded(putModsBack(p1, base, ['mod:lyra-assets']))).toContain('mod:lyra-assets')
  })

  it('forgets that it was out once it is switched off again later: then it is listed', () => {
    const back = { ...takeModsOut(p0, base, ['mod:framework']), removed: [] } // brought back by another way
    expect(listed(switched(back, base, ['mod:framework'], false))).toContain('mod:framework')
  })

  it('brings along what a mod needs of those that are off, not what the player keeps off', () => {
    const off = ['mod:lyra-assets', 'mod:framework']
    expect(withNeeds(index, ['mod:lyra'], ['mod:atb'], off, [])).toEqual(['mod:lyra', 'mod:lyra-assets'])
    expect(withNeeds(index, ['mod:lyra'], ['mod:atb'], off, ['mod:lyra-assets'])).toEqual(['mod:lyra'])
    expect(withNeeds(index, ['mod:lyra'], ['mod:atb', 'mod:lyra-assets'], [], [])).toEqual(['mod:lyra'])
  })

  it('remembers nothing for a playset that started empty', () => {
    expect(takeModsOut({ extras: ['mod:lyra'], removed: [] } as P, new Set(), ['mod:lyra'])).toEqual({ extras: [], removed: [] })
  })
})

describe('taken out and off, together', () => {
  const base = new Set(['mod:atb', 'mod:framework'])
  type P = Pick<Profile, 'extras' | 'removed' | 'off' | 'forcedOff' | 'takenOut' | 'variants'>
  const loaded = (p: P, c = catalog, pre = preset) => resolveProfile(c, buildIndex(c), pre, activeProfile(p)).entries.map((e) => e.key)

  it('switches one on again that was taken out although others need it', () => {
    const p = switched(takeModsOut({ extras: ['mod:lyra', 'mod:lyra-assets'], removed: [] } as P, new Set(), ['mod:lyra-assets'], true), new Set(), ['mod:lyra-assets'], true)
    expect(p).toMatchObject({ extras: ['mod:lyra', 'mod:lyra-assets'], forcedOff: [], takenOut: [] })
  })

  it('switches a template mod off that was added a second time', () => {
    expect(loaded(switched({ extras: ['mod:framework'], removed: [] } as P, base, ['mod:framework'], false))).toEqual(['mod:atb'])
  })

  it('puts a mod that has to be below another one below all of its packs', () => {
    // ATB's second pack loads below the framework: what has to lose to ATB goes below that one too.
    const pre = { ...preset, entries: [...preset.entries, { pack: 'atb-2.pack', from: 'steam', steamId: '1', target: { mod: 'atb' } }, { pack: 'u.pack', from: 'steam', target: { mod: 'unrelated' } }] } as typeof preset
    const c = { ...catalog, mods: [...catalog.mods, mod('low', { loadOrder: { below: [{ mod: 'atb' }] } }), mod('low2', { loadOrder: { below: [{ mod: 'atb' }], above: [{ mod: 'unrelated' }] } })] } as Catalog
    expect(loaded({ extras: ['mod:low'], removed: [] }, c, pre)).toEqual(['mod:atb', 'mod:framework', 'mod:low', 'mod:unrelated'])
    expect(loaded({ extras: ['mod:low2'], removed: [] }, c, pre)).toEqual(['mod:atb', 'mod:framework', 'mod:low2', 'mod:unrelated'])
  })
})
