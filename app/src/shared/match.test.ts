import { describe, expect, it } from 'vitest'
import type { Catalog, Mod } from '@catalog/schema'
import type { InstalledPack } from './api'
import { buildIndex, copyOrigin, matchInstalled, presetStatus, staleDataPacks, staleFor, targetFor } from './match'

function mod(id: string, extra: Partial<Mod> = {}): Mod {
  return {
    id, name: id, authors: [], kind: 'campaign', summary: '', tags: [], sources: {}, packs: [], relations: [],
    curation: { lastChecked: '2026-10-31', confidence: 'high' }, ...extra
  }
}

const catalog: Catalog = {
  schemaVersion: 1, generatedAt: '', sources: [], tiers: [], notes: [], campaignGuides: [],
  external: [{ id: 'ext-mct', name: 'MCT', steamId: '2927955021' }],
  mods: [
    mod('ll-42028', {
      sources: { steam: [{ id: '3644437727' }] },
      packs: [{ file: 'Alarielle_Temptation_Bloom.pack', from: 'steam', steamId: '3644437727' }],
      cleanup: { staleDataPacks: ['Alarielle_Temptation_Bloom*.pack'], note: 'moved to Steam' }
    }),
    mod('ll-23876', { packs: [{ file: 'MiaoYingCorrupted_Compendium.pack', from: 'download' }], sources: { steam: [{ id: '3705392682' }] } }),
    mod('steam-3472332568', { kind: 'collection', sources: { steam: [{ id: '3644437727' }] } })
  ],
  presets: [{
    id: 'p', name: 'P', playAs: ['Alarielle'], phase: 'early', origin: 'tested', source: { type: 'discord' },
    entries: [
      { pack: 'groovy_mct.pack', steamId: '2927955021', from: 'steam', target: { external: 'ext-mct' } },
      { pack: 'Alarielle_Temptation_Bloom.pack', steamId: '3644437727', from: 'steam', target: { mod: 'll-42028' } },
      { pack: 'MiaoYingCorrupted_Compendium.pack', from: 'download', target: { mod: 'll-23876' } }
    ]
  }]
}

const pack = (file: string, source: InstalledPack['source'], steamId?: string): InstalledPack =>
  ({ file, source, steamId, path: `${source}/${file}`, size: 1, mtime: 0 })

describe('match', () => {
  const index = buildIndex(catalog)

  it('maps Workshop items to mods and externals, but not to collections', () => {
    expect(index.bySteamId.get('3644437727')).toEqual({ mod: 'll-42028' })
    expect(index.bySteamId.get('2927955021')).toEqual({ external: 'ext-mct' })
  })

  it('groups installed packs by mod and reports unknown ones', () => {
    const { known, unknown } = matchInstalled(index, [
      pack('Alarielle_Temptation_Bloom.pack', 'workshop', '3644437727'),
      pack('something_else.pack', 'workshop', '123')
    ])
    expect([...known.keys()]).toEqual(['mod:ll-42028'])
    expect(unknown.map((p) => p.file)).toEqual(['something_else.pack'])
  })

  it('recognises packs the app installed for a mod even when the catalog has no pack name', () => {
    const { known } = matchInstalled(index, [{ ...pack('(X)_Unnamed.pack', 'data'), modId: 'll-23876' }])
    expect([...known.keys()]).toEqual(['mod:ll-23876'])
  })

  it('counts a Workshop file for every mod that lists it, a download only for the mod it was installed for', () => {
    const shared: Catalog = {
      ...catalog,
      mods: [
        mod('ll-23966', { packs: [{ file: 'zli_katarin_reskins.pack', from: 'steam' }] }),
        mod('steam-3471883808', { sources: { steam: [{ id: '3471883808' }] }, packs: [{ file: 'zli_katarin_reskins.pack', from: 'steam', steamId: '3471883808' }] }),
        mod('steam-3820276885', { packs: [{ file: 'alivia_dryad.pack', from: 'steam', steamId: '3820276885' }] }),
        mod('steam-3404717872', { sources: { steam: [{ id: '3404717872' }] }, packs: [{ file: 'alivia_dryad.pack', from: 'steam', steamId: '3404717872' }] }),
        mod('ll-32374', { packs: [{ file: 'soil_corrupted_units_asset.pack', from: 'download' }] }),
        mod('ll-48415', { packs: [{ file: 'soil_corrupted_units_asset.pack', from: 'download' }] })
      ],
      presets: []
    }
    const workshop: InstalledPack = { file: 'zli_katarin_reskins.pack', source: 'workshop', steamId: '3471883808', path: 'W:/3471883808/zli_katarin_reskins.pack', size: 1, mtime: 0 }
    const old: InstalledPack = { file: 'soil_corrupted_units_asset.pack', source: 'data', path: 'D:/data/soil_corrupted_units_asset.pack', size: 1, mtime: 0, modId: 'll-32374' }
    const oldUpload: InstalledPack = { file: 'alivia_dryad.pack', source: 'workshop', steamId: '3404717872', path: 'W:/3404717872/alivia_dryad.pack', size: 1, mtime: 0 }
    const { known } = matchInstalled(buildIndex(shared), [workshop, old, oldUpload])
    expect([...known.keys()].sort()).toEqual(['mod:ll-23966', 'mod:ll-32374', 'mod:steam-3404717872', 'mod:steam-3471883808'])
  })

  it('marks preset entries installed, missing, or installed in another version', () => {
    const status = presetStatus(index, catalog.presets[0], [
      pack('groovy_mct.pack', 'workshop', '2927955021'),
      pack('MiaoYingCorrupted_Compendium_workshop.pack', 'workshop', '3705392682')
    ])
    expect(status.map((s) => s.state)).toEqual(['installed', 'missing', 'other-version'])
  })

  it("leaves the player's own repaired copy of a Workshop pack that stops the game alone", () => {
    const steam = { file: 'fixed.pack', source: 'workshop', steamId: '9', path: 'w/fixed.pack', size: 1, mtime: 1 } as const
    const mine = { file: 'Fixed.pack', source: 'data', path: 'd/fixed.pack', size: 1, mtime: 1 } as const
    expect(staleDataPacks(index, [{ ...steam, old: 'repairable' }, mine])).toEqual([])
    expect(staleDataPacks(index, [steam, mine])).toHaveLength(1)
    expect(staleDataPacks(index, [{ ...steam, old: 'repairable' }, { ...mine, old: 'repairable' }])).toHaveLength(1)
  })

  it('warns about data packs that shadow a Workshop copy', () => {
    const warnings = staleDataPacks(index, [
      pack('Alarielle_Temptation_Bloom.pack', 'workshop', '3644437727'),
      pack('Alarielle_Temptation_Bloom.pack', 'data'),
      pack('Alarielle_Temptation_Bloom_Assets.pack', 'data'),
      pack('unrelated.pack', 'data')
    ])
    expect(warnings.map((w) => w.pack.file)).toEqual(['Alarielle_Temptation_Bloom.pack', 'Alarielle_Temptation_Bloom_Assets.pack'])
  })

  it('warns about a pack merged into a mod installed from a download, not about the mod’s own pack', () => {
    const cat: Catalog = { ...catalog, presets: [], mods: [
      mod('ll-46165', { packs: [{ file: 'new_community_beastmen.pack', from: 'download' }], cleanup: { staleDataPacks: ['endo_matched_updated.pack'], note: 'merged' } }),
      mod('ll-23876', { packs: [{ file: 'MiaoYingCorrupted_Compendium.pack', from: 'download' }], sources: { steam: [{ id: '3705392682' }] },
        cleanup: { staleDataPacks: ['MiaoYingCorrupted_Compendium.pack'], note: 'old LL file' } })
    ] }
    const cb = { ...pack('new_community_beastmen.pack', 'data'), modId: 'll-46165' }
    const old = pack('endo_matched_updated.pack', 'data')
    const lazyLL = { ...pack('MiaoYingCorrupted_Compendium.pack', 'data'), modId: 'll-23876' }
    expect(staleDataPacks(buildIndex(cat), [cb, old, lazyLL]).map((w) => w.pack.file)).toEqual(['endo_matched_updated.pack'])
  })

  it('names for a list only the old copies of its own mods (Gorak: the LoversLab Compendium next to the Workshop one)', () => {
    const cat: Catalog = { ...catalog, presets: [], mods: [
      mod('ll-23876', { packs: [{ file: 'MiaoYingCorrupted_Compendium_workshop.pack', from: 'steam', steamId: '3705392682' }], sources: { steam: [{ id: '3705392682' }] },
        cleanup: { staleDataPacks: ['MiaoYingCorrupted_Compendium.pack'], note: 'old LL file' } }),
      mod('ll-42028', { packs: [{ file: 'Alarielle_Temptation_Bloom.pack', from: 'steam', steamId: '3644437727' }], cleanup: { staleDataPacks: ['Alarielle_Temptation_Bloom*.pack'], note: 'moved to Steam' } })
    ] }
    const ix = buildIndex(cat)
    const packs = [
      pack('MiaoYingCorrupted_Compendium_workshop.pack', 'workshop', '3705392682'),
      pack('MiaoYingCorrupted_Compendium.pack', 'data'),
      pack('Alarielle_Temptation_Bloom.pack', 'workshop', '3644437727'),
      pack('Alarielle_Temptation_Bloom_Assets.pack', 'data')
    ]
    expect(staleFor(ix, packs, ['mod:ll-23876'], []).map((w) => w.pack.file)).toEqual(['MiaoYingCorrupted_Compendium.pack'])
    expect(staleFor(ix, packs, [], ['alarielle_temptation_bloom_assets.pack']).map((w) => w.pack.file)).toEqual(['Alarielle_Temptation_Bloom_Assets.pack'])
    expect(staleFor(ix, packs, ['mod:other'], [])).toEqual([])
  })

  it('leaves the download of a list\'s mod alone when a mod the list does not load has a Workshop file of the same name', () => {
    const cat: Catalog = { ...catalog, presets: [], mods: [
      mod('ll-39307', { packs: [{ file: 'EFT.pack', from: 'download' }] }),
      mod('ll-28211', { sources: { steam: [{ id: '3364484013' }] }, packs: [{ file: 'EFT.pack', from: 'steam', steamId: '3364484013' }] })
    ] }
    const ix = buildIndex(cat)
    const packs = [pack('EFT.pack', 'data'), pack('EFT.pack', 'workshop', '3364484013')]
    expect(staleFor(ix, packs, ['mod:ll-39307'], ['eft.pack'])).toEqual([])
    // The list loads the original: the data copy stands in for its Workshop file, so ▶ Play asks.
    expect(staleFor(ix, packs, ['mod:ll-28211'], ['eft.pack']).map((w) => w.pack.source)).toEqual(['data'])
    expect(staleFor(ix, packs, ['mod:ll-39307', 'mod:ll-28211'], ['eft.pack']).map((w) => w.pack.source)).toEqual(['data'])
  })

  it('takes a pack name several mods list as the current main pack, not a superseded or optional copy', () => {
    const cat: Catalog = { ...catalog, presets: [], mods: [
      mod('nx-2', { status: 'superseded', packs: [{ file: 'PleasurePikes.pack', from: 'download' }] }),
      mod('nx-195', { packs: [{ file: 'PleasurePikes.pack', from: 'download' }] }),
      mod('ll-32374', { packs: [{ file: 'soil_corrupted_units_asset.pack', from: 'download', optional: true }] }),
      mod('ll-48415', { packs: [{ file: 'soil_corrupted_units_asset.pack', from: 'download' }] })
    ] }
    const ix = buildIndex(cat)
    expect(ix.byPack.get('pleasurepikes.pack')).toEqual({ mod: 'nx-195' })
    expect(ix.byPack.get('soil_corrupted_units_asset.pack')).toEqual({ mod: 'll-48415' })
  })

  it('recognises a pack whose leading "!" or "@" differs from the catalog name', () => {
    const cat: Catalog = { ...catalog, presets: [], mods: [mod('dc-orc', { packs: [{ file: 'OrcMatched_mod02.pack', from: 'download' }] })] }
    const { known } = matchInstalled(buildIndex(cat), [pack('!!!OrcMatched_mod02.pack', 'data')])
    expect([...known.keys()]).toEqual(['mod:dc-orc'])
  })

  it('reads the original name out of a copy\'s name', () => {
    expect(copyOrigin('endo_wok_dark_elf_reskin_merged - Kopie.pack')).toBe('endo_wok_dark_elf_reskin_merged.pack')
    expect(copyOrigin('x - Copy (2).pack')).toBe('x.pack')
    expect(copyOrigin('x - Kopie - Kopie.pack')).toBe('x.pack')
    expect(copyOrigin('@n_SlaaneshVictories(1).pack')).toBe('@n_SlaaneshVictories.pack')
    expect(copyOrigin('endo_def_lords_heroes_reskin (2).pack')).toBe('endo_def_lords_heroes_reskin.pack')
    expect(copyOrigin('[LIG]Hellebron(19).pack')).toBe('[LIG]Hellebron.pack')
    expect(copyOrigin('Warrior of Nehekhara.pack')).toBeUndefined()
    expect(copyOrigin('soil_v2(2024).pack')).toBeUndefined()
  })

  it('knows a copy as the original\'s mod, unless the hashes said it is another file', () => {
    const cat: Catalog = {
      ...catalog, presets: [], mods: [
        mod('ll-36630', { packs: [{ file: '@n_SlaaneshVictories.pack', from: 'download' }] }),
        mod('nx-339', { packs: [{ file: '[LIG]Hellebron(19).pack', from: 'download' }] }),
        mod('nx-1', { packs: [{ file: '[LIG]Hellebron.pack', from: 'download' }] })
      ]
    }
    const ix = buildIndex(cat)
    expect(targetFor(ix, pack('@n_SlaaneshVictories(1).pack', 'data'))).toEqual({ mod: 'll-36630' })
    expect(targetFor(ix, pack('n_SlaaneshVictories - Kopie.pack', 'data'))).toEqual({ mod: 'll-36630' })
    expect(targetFor(ix, { ...pack('@n_SlaaneshVictories(1).pack', 'data'), copyOf: '@n_SlaaneshVictories.pack' })).toEqual({ mod: 'll-36630' })
    expect(targetFor(ix, { ...pack('@n_SlaaneshVictories(1).pack', 'data'), notCopy: true })).toBeUndefined()
    // The exact name wins over the copy rule.
    expect(targetFor(ix, pack('[LIG]Hellebron(19).pack', 'data'))).toEqual({ mod: 'nx-339' })
  })

  it('does not warn about a working re-upload the app installed over a Workshop item with the same file name', () => {
    const cat: Catalog = { ...catalog, presets: [], mods: [
      mod('ll-46165', { packs: [{ file: 'community_beastmen_light.pack', from: 'download' }] }),
      mod('steam-3698534641', { sources: { steam: [{ id: '3698534641' }] }, packs: [{ file: 'community_beastmen_light.pack', from: 'steam', steamId: '3698534641' }] })
    ] }
    const ws = pack('community_beastmen_light.pack', 'workshop', '3698534641')
    const byHand = pack('community_beastmen_light.pack', 'data')
    expect(staleDataPacks(buildIndex(cat), [ws, { ...byHand, modId: 'll-46165' }])).toEqual([])
    expect(staleDataPacks(buildIndex(cat), [ws, byHand])).toHaveLength(1)
  })
})

describe('a Workshop item two entries name', () => {
  // Rotate Lords: templates named it as a placeholder, a player's suggestion made it a catalog mod with the same item.
  it('is installed for both', () => {
    const c: Catalog = {
      schemaVersion: 1, generatedAt: '', sources: [], tiers: [], notes: [], campaignGuides: [], presets: [],
      external: [{ id: 'ext-rotate-lords', name: 'Rotate Lords', steamId: '2793127003' }],
      mods: [{ id: 'steam-2793127003', name: 'Rotate Lords and Heroes', authors: [], kind: 'utility', summary: '', tags: [],
        sources: { steam: [{ id: '2793127003' }] }, packs: [], relations: [], curation: { lastChecked: '', confidence: 'low' } } as Mod]
    }
    const pack: InstalledPack = { file: 'levie_model_rotate.pack', source: 'workshop', steamId: '2793127003', path: 'w/2793127003/levie_model_rotate.pack', size: 1, mtime: 0 }
    const { known, unknown } = matchInstalled(buildIndex(c), [pack])
    expect(unknown).toEqual([])
    expect([...known.keys()].sort()).toEqual(['external:ext-rotate-lords', 'mod:steam-2793127003'])
  })
})
