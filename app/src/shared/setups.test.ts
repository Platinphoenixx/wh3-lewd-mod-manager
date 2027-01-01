import { describe, expect, it } from 'vitest'
import { unitNames, type PickOne } from './suggest'
import type { Catalog, Mod, Preset } from '@catalog/schema'
import { buildIndex } from './match'
import { setTranslator } from './text'
import {
  byMaker, communityOf, farFromNotes, topPlaysets, playsetScore, rankPlaysets, turnsPlayed, favouriteOf, guidedProfile, lateListOf, listAuthor, offeredTiers, officialTiers, setupDiff, setupFromProfile, stepsFor, subjectsOf, suggestedFor, tiersFor, voteLine, profileName, type Subject } from './setups'

function mod(id: string, extra: Partial<Mod> = {}): Mod {
  return {
    id, name: id, authors: [], kind: 'units', summary: '', tags: [], sources: {}, packs: [{ file: `${id}.pack`, from: 'steam' }], relations: [],
    curation: { lastChecked: '2026-11-03', confidence: 'high' }, images: [{ url: `https://img/${id}.png`, kind: 'cover', source: 'steam' }], ...extra
  }
}
const list = (id: string, playAs: string[], mods: string[], extra: Partial<Preset> = {}): Preset => ({
  id, name: id, playAs, phase: 'early', origin: 'tested', source: { type: 'discord' },
  entries: mods.map((m) => ({ pack: `${m}.pack`, from: 'steam' as const, target: { mod: m } })), ...extra
})

const src = { type: 'loverslab' as const }
const catalog: Catalog = {
  schemaVersion: 1, generatedAt: '', sources: [], tiers: [], notes: [], campaignGuides: [], external: [],
  mods: [
    mod('miao-progression', { kind: 'progression', playAs: [{ character: 'Miao Ying' }], tags: ['cathay'] }),
    mod('miao-story', { kind: 'campaign', playAs: [{ character: 'Miao Ying' }] }),
    mod('camera', { kind: 'utility', tags: ['general'] }),
    mod('miao-skin-a', { kind: 'reskin', playAs: [{ character: 'Miao Ying' }] }),
    mod('miao-skin-b', { kind: 'reskin', playAs: [{ character: 'Miao Ying' }] }),
    mod('cathay-units', { tags: ['cathay'] }),
    mod('nkari-campaign', { kind: 'campaign', playAs: [{ character: "N'Kari" }] }),
    mod('daemon-units', { tags: ['slaanesh'], relations: [{ kind: 'recommends', target: { mod: 'nkari-campaign' }, source: src }] })
  ],
  presets: [
    list('miao-early', ['Miao Ying'], ['miao-progression', 'miao-story', 'camera'], { launchTest: { result: 'main menu', game: '9.0.4', date: '2026-11-02' } }),
    list('miao-late', ['Miao Ying'], ['miao-progression', 'miao-story', 'camera', 'cathay-units'], { phase: 'late' }),
    list('miao-guide', ['Miao'], ['miao-progression'], { origin: 'guide', phase: 'any' }),
    list('daemons', ["N'kari", 'Dechala'], ['nkari-campaign'], { theme: 'Daemons of Slaanesh' })
  ]
}
const index = buildIndex(catalog)
const subjects = subjectsOf(catalog, index)
const miao = subjects.find((s) => s.name === 'Miao Ying')!

describe('guided setups', () => {
  it('groups lists by character (spellings joined) and by theme', () => {
    expect(subjects.map((s) => [s.kind, s.name])).toEqual([['character', 'Miao Ying'], ['theme', 'Daemons of Slaanesh']])
    expect(miao.presets.map((p) => p.id)).toEqual(['miao-early', 'miao-late', 'miao-guide'])
    expect(subjects[1].characters).toEqual(["N'Kari", 'Dechala'])
  })

  it('names the lords a character list also plays that have no lists of their own', () => {
    const c: Catalog = { ...catalog, presets: [list('azazel', ['Azazel', 'Archaon', 'Miao Ying', 'Any other lord'], ['camera']), ...catalog.presets] }
    const azazel = subjectsOf(c, buildIndex(c)).find((s) => s.name === 'Azazel')!
    expect(azazel.kind).toBe('character')
    expect(azazel.alsoAs).toEqual(['Archaon'])
    expect(miao.alsoAs).toBeUndefined()
  })

  it('pictures a character with a mod about her, story mods first', () => {
    expect(miao.coverMods[0]).toBe('miao-progression')
  })

  it('offers the guide as Essentials and the tested early list as the recommended Full campaign', () => {
    const tiers = tiersFor(catalog, index, miao)
    expect(tiers.map((t) => [t.id, t.preset.id, t.recommended])).toEqual([
      ['essentials', 'miao-guide', false], ['full', 'miao-early', true], ['extended', 'miao-early', false]
    ])
    expect(tiers[1].proof).toBe('Played as it is by its author · launch-tested with game 9.0.4')
    expect(tiers[0].tested).toBe(false) // the guide has no launch test here
    expect(tiers[2].extras).toContain('mod:cathay-units')
    expect(lateListOf(miao)?.id).toBe('miao-late')
    // Shown in the player's language, stored in English: a playset's name stays the same everywhere and when shared.
    setTranslator((s, vars) => `[de] ${vars ? s.replace(/\{(\w+)\}/g, (_m, k: string) => String(vars[k])) : s}`)
    try {
      const shown = tiersFor(catalog, index, miao).find((x) => x.id === 'full')!
      expect(shown.name).toBe('[de] Full campaign')
      expect(profileName(miao.name, shown.en ?? shown.name)).toBe('Miao Ying – Full campaign')
    } finally {
      setTranslator((s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m)) : s))
    }
  })

  it('takes a general gameplay mod into a size only when players of the list want it, not because it fits the faction', () => {
    const c: Catalog = { ...catalog, mods: [...catalog.mods,
      mod('cathay-guns', { tags: ['general', 'cathay'] }), // fits the faction, rearms it: the editor offers it, no size takes it
      mod('cathay-look', { kind: 'reskin', tags: ['general', 'cathay'] }), // only a look: fitting is enough
      mod('miao-qol', { kind: 'utility', tags: ['general'], playAs: [{ character: 'Miao Ying' }] }) // made for her
    ] }
    const ix = buildIndex(c)
    const sized = tiersFor(c, ix, subjectsOf(c, ix).find((s) => s.name === 'Miao Ying')!).flatMap((t) => t.extras)
    expect(sized).not.toContain('mod:cathay-guns')
    expect(sized).toEqual(expect.arrayContaining(['mod:cathay-look', 'mod:miao-qol']))
    expect(suggestedFor(c, ix, c.presets[0]).general.map((x) => x.key)).toContain('mod:cathay-guns')
  })

  it('asks for the character’s look first and ends with quality of life and the review', () => {
    const picks = suggestedFor(catalog, index, miao.presets[0]).picks
    const stagePick = (character: string, extra: object) => ({ pick: [{ key: 'mod:x', mod: { name: 'x' }, reasons: [] }], note: `They all change how ${character} looks`, look: character, score: 1, ...extra }) as unknown as PickOne
    const staged = { character: 'Miao Ying', stages: 8, key: 'mod:s', by: 'S', campaign: true }
    const own = stepsFor(miao, [stagePick('Miao Ying', { stage: staged })], false)[0]
    expect(own).toMatchObject({ question: 'Miao Ying already changes as she falls', subtitle: 'Her campaign changes it by stage', kind: 'pick' })
    const single = stepsFor(miao, [{ ...stagePick('Miao Ying', {}), note: 'It changes how Miao Ying looks' }], false)[0]
    expect(single.question).toBe('How should Miao Ying look?')
    const steps = stepsFor(miao, picks, true)
    expect(steps.map((s) => s.title)).toEqual(["Miao Ying's look", 'Quality of life', 'Review and install'])
    expect(steps[0].groups[0].pick.map((p) => p.key).sort()).toEqual(['mod:miao-skin-a', 'mod:miao-skin-b'])
  })

  it('makes a profile from the size, the choices and what the player dropped', () => {
    const tier = tiersFor(catalog, index, miao).find((t) => t.id === 'full')!
    const picks = suggestedFor(catalog, index, tier.preset).picks
    const p = guidedProfile(tier, { [picks[0].pick[0].key]: 'mod:miao-skin-b' }, picks, new Set(['mod:camera']), 'Miao Ying – Full campaign')
    expect(p.presetId).toBe('miao-early')
    expect(p.extras).toEqual(['mod:miao-skin-b'])
    expect(p.removed).toEqual(['mod:camera'])
    expect(p.declined).toEqual(['mod:miao-skin-a'])
  })
})

describe('shared setups', () => {
  const shared = (id: string, votes?: { up: number; down: number }, mods = ['miao-progression', 'miao-story', 'miao-skin-a']): Preset =>
    list(id, ['Miao Ying'], mods, { origin: 'community', phase: 'any', source: { type: 'community', author: 'anonymous', date: '2026-11-03' },
      community: { base: 'miao-early' }, ...(votes ? { votes } : {}) })
  const cat: Catalog = { ...catalog, presets: [...catalog.presets, shared('few', { up: 2, down: 0 }), shared('many', { up: 40, down: 4 }), shared('bad', { up: 1, down: 6 })] }
  const subject = subjectsOf(cat, buildIndex(cat)).find((s) => s.name === 'Miao Ying')!

  it('lists them by how sure it is that they work: many good votes before a few', () => {
    expect(communityOf(subject).map((p) => p.id)).toEqual(['many', 'few', 'bad'])
    expect(favouriteOf(communityOf(subject))?.id).toBe('many')
    const p = (id: string, up: number, down: number) => ({ ...cat.presets.find((x) => x.id === 'many')!, id, votes: { up, down } })
    expect(favouriteOf([p('nine', 9, 0)])).toBeUndefined() // too few players yet
    expect(favouriteOf([p('disputed', 12, 15)])).toBeUndefined() // more said it did not work
    expect(favouriteOf([p('sure', 11, 0), p('popular', 30, 6)])?.id).toBe('popular') // the most players who said it worked
    expect(voteLine({ up: 40, down: 4 })).toBe('▲ 91% of 44 players')
  })

  it("puts what a mod author shared first, whatever its votes (the build makes it theirs: managedBy)", () => {
    const withMaker: Catalog = { ...cat, presets: [...cat.presets, { ...shared('maker'), managedBy: ['kerberos'] }] }
    const s = subjectsOf(withMaker, buildIndex(withMaker)).find((x) => x.name === 'Miao Ying')!
    expect(communityOf(s).map((p) => p.id)).toEqual(['maker', 'many', 'few', 'bad'])
    expect(byMaker(s.presets.find((p) => p.id === 'maker')!)).toBe(true)
    expect(byMaker(s.presets.find((p) => p.id === 'many')!)).toBe(false)
  })

  it('keeps shared setups out of the sizes', () => {
    expect(tiersFor(cat, buildIndex(cat), subject).some((t) => t.preset.origin === 'community')).toBe(false)
  })

  it('shows what a setup adds to and leaves out of its template', () => {
    expect(setupDiff(cat.presets.find((p) => p.id === 'many')!, catalog.presets[0])).toEqual({ added: ['mod:miao-skin-a'], dropped: ['mod:camera'] })
  })

  it('shares a profile as its mod list in load order, own packs by name only', () => {
    const s = setupFromProfile(catalog, index, catalog.presets[0], { extras: ['mod:miao-skin-b', 'pack:my_tweaks.pack'], removed: ['mod:camera'] },
      { name: 'Mine', game: '9.0.4' })
    expect(s.base).toBe('miao-early')
    expect(s.entries.map((e) => e.mod).sort()).toEqual(['miao-progression', 'miao-skin-b', 'miao-story'])
    expect(s.own).toEqual(['my_tweaks.pack'])
    // An added mod names no pack in the profile: its own pack file is shared, never its name.
    expect(s.entries.find((e) => e.mod === 'miao-skin-b')?.pack).toBe('miao-skin-b.pack')
  })

  it('shares only what is switched on, in the order the player dragged it to', () => {
    const order = (p: Parameters<typeof setupFromProfile>[3]) => setupFromProfile(catalog, index, catalog.presets[0], p, { name: 'Mine' })
    const off = order({ extras: ['mod:miao-skin-b', 'pack:my_tweaks.pack'], removed: [], off: ['mod:miao-skin-b', 'pack:my_tweaks.pack'] })
    expect(off.entries.map((e) => e.mod)).not.toContain('miao-skin-b')
    expect(off.own).toEqual([])
    const plain = order({ extras: [], removed: [] }).entries.map((e) => e.mod)
    const last = plain[plain.length - 1]
    const moved = order({ extras: [], removed: [], moved: { [`mod:${last}`]: `mod:${plain[0]}` } }).entries.map((e) => e.mod)
    expect(moved[0]).toBe(last)
  })

  it('says where the mods the catalog does not know stand: pinned, placed by their files, dragged, next to each other', () => {
    const order = (p: Parameters<typeof setupFromProfile>[3], disk?: Parameters<typeof setupFromProfile>[5]) => {
      const s = setupFromProfile(catalog, index, catalog.presets[0], p, { name: 'Mine' }, disk)
      const all: string[] = []
      s.entries.forEach((e, i) => { s.own.forEach((o, j) => { if (s.ownAt![j] === i) all.push(o) }); all.push(e.mod!) })
      s.own.forEach((o, j) => { if (s.ownAt![j] === s.entries.length) all.push(o) })
      expect(all).toHaveLength(s.entries.length + s.own.length)
      return all
    }
    const [a, b] = ['steamId:123456789', 'pack:my_tweaks.pack']
    const plain = order({ extras: [a, b], removed: [] })
    const mods = plain.filter((k) => !/Workshop item|my_tweaks/.test(k))
    expect(plain).toEqual([...mods, 'Workshop item 123456789', 'my_tweaks.pack']) // nothing known about them: at the bottom
    // An imported list pins its own mods to what stood below them.
    expect(order({ extras: [a, b], removed: [], pins: { [a]: b, [b]: `mod:${mods[1]}` } })).toEqual([mods[0], 'Workshop item 123456789', 'my_tweaks.pack', ...mods.slice(1)])
    // Dragged in the load order.
    expect(order({ extras: [a, b], removed: [], moved: { [b]: `mod:${mods[0]}` } })[0]).toBe('my_tweaks.pack')
    // A small pack that changes a file of a bigger one goes above it, as the editor shows it.
    const disk = { paths: (k: string) => [k], facts: { packs: Object.fromEntries([a, ...mods.map((m) => `mod:${m}`)].map((k) => [k, { files: k === a ? 1 : 9, dependencies: [] }])), overlaps: [{ a, b: `mod:${mods[1]}`, count: 1 }] } } as unknown as Parameters<typeof setupFromProfile>[5]
    expect(order({ extras: [a], removed: [] }, disk)).toEqual([mods[0], 'Workshop item 123456789', ...mods.slice(1)])
    expect(setupFromProfile(catalog, index, catalog.presets[0], { extras: [], removed: [] }, { name: 'Mine' }).ownAt).toBeUndefined()
  })
})

describe('lords in the game\'s own campaign', () => {
  const look = (id: string, extra: Partial<Mod> = {}) => mod(id, { kind: 'reskin', tags: ['wood elves', 'sisters of twilight'], summary: 'Sisters of Twilight reskin', ...extra })
  const vcat: Catalog = {
    ...catalog,
    mods: [
      look('sis-a'), look('sis-b'),
      mod('endo-we', { kind: 'reskin', tags: ['wood elves'], factionLook: ['wood elves'] }),
      mod('zeta-we', { kind: 'reskin', tags: ['wood elves'], factionLook: ['wood elves'] }),
      mod('events', { kind: 'utility' }),
      mod('alarielle-campaign', { kind: 'campaign', playAs: [{ character: 'Alarielle' }] })
    ],
    presets: [{
      id: 'vanilla-sisters', name: 'Sisters of Twilight', playAs: ['Sisters of Twilight'], phase: 'any', origin: 'vanilla', factions: ['wood elves'],
      dlc: 'The Twisted & The Twilight', source: { type: 'wiki' }, entries: [],
      recommends: [{ target: { mod: 'events' }, note: 'works in any campaign' }, { target: { mod: 'endo-we' }, note: 'its army look' }],
      avoid: [{ target: { mod: 'alarielle-campaign' }, note: 'breaks Wood Elf campaigns' }]
    }]
  }
  const vindex = buildIndex(vcat)
  const sisters = subjectsOf(vcat, vindex)[0]

  it('is a subject of its own with the faction it leads', () => {
    expect([sisters.name, sisters.vanilla, sisters.factions]).toEqual(['Sisters of Twilight', true, ['Wood Elves']])
  })

  it('offers Looks, the recommended Lewd add-ons (what the setup names) and nothing it avoids', () => {
    const tiers = tiersFor(vcat, vindex, sisters)
    expect(tiers.map((t) => [t.id, t.name, t.recommended, t.extras])).toEqual([
      ['essentials', 'Looks', false, []], ['extended', 'Lewd add-ons', true, ['mod:events']]
    ])
    expect(tiers[0].size).toBe(2) // one look for the twins, one for the army
    const all = suggestedFor(vcat, vindex, vcat.presets[0])
    expect([...all.lewd, ...all.general].map((s) => s.key)).not.toContain('mod:alarielle-campaign')
  })

  it("asks for the lord's look and the army's look; the Looks size asks nothing else", () => {
    const s = suggestedFor(vcat, vindex, vcat.presets[0])
    const army = s.picks.find((g) => /army looks$/.test(g.note))!
    expect([army.note, army.preselect, army.pick.map((x) => x.key)]).toEqual(['They all change how the Wood Elves army looks', 'mod:endo-we', ['mod:endo-we', 'mod:zeta-we']])
    const steps = stepsFor(sisters, s.picks, true, true)
    expect(steps.map((x) => x.title)).toEqual(["Sisters of Twilight's look", "Your army's look", 'Review and install'])
    expect(stepsFor(sisters, s.picks, true).map((x) => x.title)).toContain('Quality of life')
  })

  it('offers what works with every faction in Everything only, an army pack without a faction tag as an army look, and English texts with a mod in another language', () => {
    const c: Catalog = { ...vcat, mods: [...vcat.mods,
      mod('angel', { tags: ['all factions'] }),
      mod('summon', { tags: ['chinese', 'all factions'] }),
      mod('summon-en', { kind: 'translation', tags: ['english'], relations: [{ kind: 'extends', target: { mod: 'summon' }, source: src }] }),
      mod('summon-ko', { kind: 'translation', tags: ['korean'], relations: [{ kind: 'extends', target: { mod: 'summon' }, source: src }] }),
      // Its tags name no faction; it holds the single pack too, so the two are marked incompatible.
      mod('combined', { kind: 'reskin', tags: ['general'], factionLook: ['empire', 'wood elves'], relations: [{ kind: 'incompatible', target: { mod: 'endo-we' }, source: src }] })
    ] }
    const ix = buildIndex(c)
    const sub = subjectsOf(c, ix)[0]
    const tiers = tiersFor(c, ix, sub)
    expect(tiers.map((t) => [t.id, t.extras])).toEqual([
      ['essentials', []], ['extended', ['mod:events']], ['everything', ['mod:events', 'mod:angel', 'mod:summon', 'mod:summon-en']]
    ])
    const s = suggestedFor(c, ix, c.presets[0])
    expect(s.lewd.find((x) => x.key === 'mod:angel')).toMatchObject({ fits: true, anyFaction: true, reasons: ['Works with every faction'] })
    const army = s.picks.find((g) => /army looks$/.test(g.note))!
    expect([army.note, army.pick.map((x) => x.key)]).toEqual(['They all change how the Wood Elves army looks', ['mod:endo-we', 'mod:combined', 'mod:zeta-we']])
    expect(stepsFor(sub, s.picks, true, true).map((x) => x.title)).toEqual(["Sisters of Twilight's look", "Your army's look", 'Review and install'])
  })

  it('puts reskins of single units into the army choice: together where their units differ, apart where they share one', () => {
    const c: Catalog = { ...vcat, mods: [
      ...vcat.mods.map((m) => (m.id === 'endo-we' ? { ...m, units: ['wef_glade_guard', 'wef_wardancer'] } : m.id === 'zeta-we' ? { ...m, units: ['wef_dryad'] } : m)),
      mod('guards', { kind: 'reskin', tags: ['wood elves'], units: ['wef_glade_guard', 'wef_glade_guard_ror'] }),
      mod('dancers', { kind: 'reskin', tags: ['wood elves'], units: ['wef_wardancer'] }),
      mod('lords', { kind: 'reskin', tags: ['wood elves'], units: ['wef_glade_lord'] })
    ] }
    const ix = buildIndex(c)
    const army = suggestedFor(c, ix, c.presets[0]).picks.find((g) => /army looks$/.test(g.note))!
    expect(army.pick.map((x) => x.key).sort()).toEqual(['mod:dancers', 'mod:endo-we', 'mod:guards', 'mod:zeta-we'])
    expect(army.multi).toBe(true)
    expect(army.clash?.['mod:guards']?.['mod:endo-we']).toBe('Not with endo-we: both replace the Glade Guard model')
    expect(army.clash?.['mod:guards']?.['mod:dancers']).toBeUndefined() // other units: they go together
    // Two army packs whose unit models are known and differ do not exclude each other either.
    expect(army.clash?.['mod:zeta-we']?.['mod:endo-we']).toBeUndefined()
    // A reskin of units nobody else dresses stays a suggestion of its own.
    expect(suggestedFor(c, ix, c.presets[0]).lewd.map((x) => x.key)).toContain('mod:lords')
    expect(unitNames(['cth_dragon_guard_halberd', 'cth_jade_warrior_ror', 'cth_peasant_archer'])).toBe('Dragon Guard Halberd and Jade Warrior (and 1 more) models')
  })

  it("says whose look stays when no look is picked and the army pack dresses the lord too", () => {
    const c: Catalog = { ...vcat, mods: vcat.mods.map((m) => (m.id === 'endo-we' ? { ...m, alsoLooks: ['Sisters of Twilight'] } : m)) }
    const ix = buildIndex(c)
    const look = (extras: string[]) => suggestedFor(c, ix, c.presets[0], { extras, removed: [] }).picks.find((g) => /Sisters of Twilight looks$/.test(g.note))!
    expect(look(['mod:endo-we']).kept).toBe('endo-we')
    expect(look([]).kept).toBeUndefined() // not in the list yet: Play asks the army's look in its own step
  })

  it("leaves out a look the army pack holds, and one made of the game's own models once something else dresses her", () => {
    const c: Catalog = { ...vcat, mods: [...vcat.mods.map((m) => (m.id === 'endo-we' ? { ...m, alsoLooks: ['Sisters of Twilight'], contains: ['sis-a'] } : m)),
      mod('sis-base', { kind: 'reskin', tags: ['wood elves', 'sisters of twilight'], summary: 'Sisters of Twilight models', baseModels: ['Sisters of Twilight'] })] }
    const ix = buildIndex(c)
    const look = (extras: string[]) => suggestedFor(c, ix, c.presets[0], { extras, removed: [] }).picks.find((g) => /Sisters of Twilight looks$/.test(g.note))
    expect(look([])!.pick.map((x) => x.key).sort()).toEqual(['mod:sis-a', 'mod:sis-b', 'mod:sis-base'])
    expect(look(['mod:endo-we'])!.pick.map((x) => x.key)).toEqual(['mod:sis-b'])
  })

  it('lets the player pick several options of a choice, except those that clash, and says why', () => {
    const c: Catalog = { ...vcat, mods: [...vcat.mods,
      mod('aux', { tags: ['wood elves'], relations: [{ kind: 'incompatible', target: { mod: 'zeta-we' }, source: src }] })] }
    const ix = buildIndex(c)
    const army = suggestedFor(c, ix, c.presets[0]).picks.find((g) => /army looks$/.test(g.note))!
    expect([army.multi, army.pick.map((x) => x.key), army.preselects]).toEqual([true, ['mod:endo-we', 'mod:zeta-we', 'mod:aux'], ['mod:endo-we']])
    expect(army.clash!['mod:zeta-we']).toEqual({ 'mod:endo-we': 'Not with endo-we: both dress the same units', 'mod:aux': 'Not with aux: they do not work together' })
    expect(army.clash!['mod:aux']).toEqual({ 'mod:zeta-we': 'Not with zeta-we: they do not work together' })
    const tier = tiersFor(c, ix, subjectsOf(c, ix)[0])[1]
    const p = guidedProfile(tier, { [army.pick[0].key]: ['mod:endo-we', 'mod:aux'] }, [army], new Set(), 'x')
    expect([p.extras.filter((k) => k !== 'mod:events'), p.declined]).toEqual([['mod:endo-we', 'mod:aux'], ['mod:zeta-we']])
    const looks = suggestedFor(c, ix, c.presets[0]).picks.find((g) => /Sisters of Twilight looks$/.test(g.note))!
    expect(looks.multi).toBeUndefined() // two looks of one character never go together
  })

  it('keeps a mod the catalog marks for suggestions only out of every size', () => {
    const c: Catalog = { ...vcat, mods: [...vcat.mods, mod('skills', { tags: ['wood elves', 'sisters of twilight'], suggestOnly: 'by choice' })] }
    const ix = buildIndex(c)
    expect(tiersFor(c, ix, subjectsOf(c, ix)[0]).flatMap((t) => t.extras)).not.toContain('mod:skills')
    expect(suggestedFor(c, ix, c.presets[0]).lewd.map((x) => x.key)).toContain('mod:skills') // the editor still offers it
  })

  it('writes down the usual version of an added mod with versions', () => {
    const cb = mod('cb', { packs: [{ file: 'light.pack', from: 'download', exclusiveGroup: 'v' }, { file: 'full.pack', from: 'steam', exclusiveGroup: 'v' }] })
    const c: Catalog = { ...vcat, mods: [...vcat.mods, cb] }
    const tier = { ...tiersFor(vcat, vindex, sisters)[1], extras: ['mod:events', 'mod:cb'] }
    expect(guidedProfile(tier, {}, [], new Set(), 'x', buildIndex(c)).variants).toEqual({ 'mod:cb': { v: 'light.pack' } })
  })
})

describe('profileName', () => {
  it('puts the character before the size once', () => {
    expect(profileName('Alarielle', 'Full campaign')).toBe('Alarielle – Full campaign')
    expect(profileName('Alarielle', 'Alarielle – Everything')).toBe('Alarielle – Everything')
    expect(profileName('Miao Ying', 'Extended', 'Lin AllInOne')).toBe('Miao Ying – Extended + Lin AllInOne')
  })
})

describe('ranking shared playsets', () => {
  const p = (id: string, extra: Partial<Preset> = {}): Preset => ({ id, name: id, origin: 'community', entries: [], source: { type: 'community', date: '2026-12-01' }, ...extra } as Preset)
  it('reads how far a sharer played', () => {
    expect(turnsPlayed('turn 100 corruption stage 3 Morathi')).toBe(100)
    expect(turnsPlayed('160 turns')).toBe(160)
    expect(turnsPlayed('Finished the campaign')).toBe(200)
    expect(turnsPlayed('stage 4')).toBeNull()
  })
  it('puts what players vouch for first: votes, users, an hour without a crash, how far it was played', () => {
    const list = [p('none'), p('far', { community: { far: 'turn 100' } }), p('voted', { votes: { up: 3, down: 0 }, uses: 12 }), p('bad', { votes: { up: 0, down: 2 } })]
    expect(rankPlaysets(list).map((x) => x.id)).toEqual(['voted', 'far', 'none', 'bad'])
    expect(playsetScore(p('ran'), 8)).toBeGreaterThan(playsetScore(p('far', { community: { far: 'turn 100' } })))
  })
  it('lists one shared twice only once, where more speaks for it', () => {
    const packs = (...x: string[]) => x.map((pack) => ({ pack })) as Preset['entries']
    const list = [p('a', { name: 'Mine', entries: packs('x', 'y') }), p('b', { name: 'Mine', entries: packs('x', 'y'), uses: 3 }), p('c', { name: 'Mine', entries: packs('y', 'x') }), p('d', { name: 'Other', entries: packs('x', 'y') })]
    expect(rankPlaysets(list).map((x) => x.id)).toEqual(['b', 'c', 'd'])
  })
  it('shows the start page the best of each character, a maker\'s first', () => {
    const subject = (key: string, presets: Preset[]) => ({ key, name: key, presets }) as unknown as Subject
    const both = p('both', { votes: { up: 4, down: 0 } })
    const subjects = [
      subject('A', [p('template', { origin: 'tested' }), p('a1', { votes: { up: 9, down: 0 } }), p('a2', { votes: { up: 8, down: 0 } })]),
      subject('B', [p('b1'), both]), subject('C', [both]), subject('D', [p('only', { origin: 'tested' })]), subject('E', [p('made', { managedBy: ['x'] })])]
    expect(topPlaysets(subjects, 3).map((x) => [x.subject.key, x.preset.id])).toEqual([['E', 'made'], ['A', 'a1'], ['B', 'both']])
    expect(topPlaysets(subjects, 1)).toHaveLength(1)
  })
  it("offers the official list of a campaign's author as a size, not among the community's", () => {
    const entries = ['x', 'y'].map((m) => ({ pack: `${m}.pack`, target: { mod: m } })) as Preset['entries']
    const official = p('official', { official: true, managedBy: ['x'], votes: { up: 30, down: 0 }, entries, description: 'All of it.' })
    const s = { key: 'P', name: 'P', presets: [p('template', { origin: 'tested' }), p('shared'), official] } as unknown as Subject
    expect(officialTiers(s)).toMatchObject([{ id: 'official', name: 'official', size: 2, extras: [], lines: ['All of it.'], recommended: false }])
    expect(officialTiers({ ...s, presets: [{ ...official, pitch: 'One line', recommended: true }] })).toMatchObject([{ lines: ['One line'], recommended: true }])
    // Mods the catalog does not know yet count; two packs of one mod are one.
    expect(officialTiers({ ...s, presets: [{ ...official, entries: [...entries, { pack: 'x2.pack', target: { mod: 'x' } } as Preset['entries'][number]], community: { own: ['Workshop item 1'] } }] })[0].size).toBe(3)
    expect(communityOf(s).map((x) => x.id)).toEqual(['shared'])
    expect(topPlaysets([s], 3).map((x) => x.preset.id)).toEqual(['shared'])
    expect(byMaker(official)).toBe(false)
  })
  it("says whose list a size is, when they keep it up to date themselves", () => {
    const c = { authors: [{ id: 'dust', name: 'MrDustV', names: ['MrDustV'] }, { id: 'kerb', name: 'Kerberos', names: ['Kerberos', 'Kerberos 2'] }] } as unknown as Catalog
    const tier = (author: string, extra: Partial<Preset> = {}, extras: string[] = []) => ({ extras, preset: p('x', { origin: 'tested', managedBy: ['dust', 'kerb'], source: { type: 'discord', author }, ...extra }) }) as unknown as Parameters<typeof listAuthor>[1]
    expect(listAuthor(c, tier('MrDustV'))).toBe('MrDustV')
    expect(listAuthor(c, tier('mrdustv / Kerberos 2'))).toBe('MrDustV & Kerberos')
    expect(listAuthor(c, tier('MrDustV / Somebody'))).toBeNull() // one of them has no key
    expect(listAuthor(c, tier('MrDustV', {}, ['mod:a']))).toBeNull() // the app's own bigger size
    expect(listAuthor(c, tier('MrDustV', { managedBy: undefined }))).toBeNull()
    expect(listAuthor(c, tier('MrDustV', { origin: 'guide' }))).toBeNull()
  })
  it('takes the turn out of what the sharer wrote', () => {
    expect(farFromNotes('Played to turn 100, all stages work')).toBe('turn 100')
    expect(farFromNotes('160 turns without a crash')).toBe('160 turns')
    expect(farFromNotes('works with 120 mods')).toBeUndefined()
    expect(farFromNotes()).toBeUndefined()
  })
})

describe('sizes and lists players tried', () => {
  it('counts a size as tried when it was played or launch-tested as it is, or ran without a crash', async () => {
    const { triedTier, triedSetup, triedAlternative } = await import('./setups')
    expect([triedTier({ tested: true }, 0), triedTier({ tested: false }, 5), triedTier({ tested: false }, 0)]).toEqual([true, true, false])
    const p = (id: string, up: number, down: number) => ({ id, votes: { up, down } }) as unknown as Preset
    expect([triedSetup(p('a', 3, 0), 0), triedSetup(p('b', 3, 3), 0), triedSetup(p('c', 0, 1), 5), triedSetup({ votes: undefined }, 0)]).toEqual([true, false, true, false])
    expect(triedAlternative([p('x', 1, 0), p('y', 7, 0), p('z', 9, 0)], () => 0)?.id).toBe('y')
    expect(triedAlternative([p('x', 1, 0)], () => 0)).toBeUndefined()
  })
})
