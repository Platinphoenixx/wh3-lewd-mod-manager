import { describe, expect, it } from 'vitest'
import type { Catalog, Mod } from '@catalog/schema'
import { buildIndex } from './match'
import { rowFile, archivesFor, catalogPackName, downloadHints, hintsLeft, installSourceFor, missingOnPage, neededParts, packsToFetch, missingPacks, packHints, pickDownloads, wantedPacks, discordServerOf, isResource, shouldHoldPack } from './install'

function mod(id: string, sources: Mod['sources']): Mod {
  return { id, name: id, authors: [], kind: 'units', summary: '', tags: [], sources, packs: [], relations: [], curation: { lastChecked: '', confidence: 'high' } }
}

const catalog = {
  schemaVersion: 1, generatedAt: '', sources: [], tiers: [], notes: [], presets: [], campaignGuides: [],
  external: [{ id: 'ext-mct', name: 'MCT', steamId: '2927955021' }],
  mods: [
    mod('both', { steam: [{ id: '111' }], loverslab: { fileId: '1', url: 'https://www.loverslab.com/files/file/1-x/', category: 'mods' } }),
    mod('ll', { loverslab: { fileId: '2', url: 'https://www.loverslab.com/files/file/2-x/', category: 'mods' } }),
    mod('dc', { discord: [{ channel: 'x', messageUrl: 'https://discord.com/channels/1/2/3' }] }),
    mod('nx', { nexus: { modId: '22', url: 'https://www.nexusmods.com/totalwarwarhammer3/mods/22' }, discord: [{ channel: 'x', messageUrl: 'https://discord.com/channels/1/2/4' }] }),
    mod('nothing', {}),
    mod('gone', { steam: [{ id: '333', removed: true }], loverslab: { fileId: '3', url: 'https://www.loverslab.com/files/file/3-x/', category: 'mods' } })
  ]
} as unknown as Catalog
const index = buildIndex(catalog)

describe('installSourceFor', () => {
  it('prefers Steam, then LoversLab, then Nexus, then Discord', () => {
    expect(installSourceFor(catalog, index, { key: 'mod:nx' })).toEqual({ kind: 'nexus', url: 'https://www.nexusmods.com/totalwarwarhammer3/mods/22?tab=files' })
    expect(installSourceFor(catalog, index, { key: 'mod:both' })).toEqual({ kind: 'steam', id: '111' })
    expect(installSourceFor(catalog, index, { key: 'mod:ll' })).toEqual({ kind: 'loverslab', url: 'https://www.loverslab.com/files/file/2-x/' })
    expect(installSourceFor(catalog, index, { key: 'mod:dc' })).toEqual({ kind: 'discord', url: 'https://discord.com/channels/1/2/3' })
    expect(installSourceFor(catalog, index, { key: 'mod:nothing' })).toEqual({ kind: 'manual', url: undefined })
  })

  it('takes a download the template loads from data from LoversLab, even when the mod is on Steam', () => {
    expect(installSourceFor(catalog, index, { key: 'mod:both', from: 'download' })).toEqual({ kind: 'loverslab', url: 'https://www.loverslab.com/files/file/1-x/' })
  })

  it('skips Workshop items that were removed from Steam', () => {
    expect(installSourceFor(catalog, index, { key: 'mod:gone' })).toEqual({ kind: 'loverslab', url: 'https://www.loverslab.com/files/file/3-x/' })
  })

  it('uses the Workshop id a template gives and resolves externals', () => {
    expect(installSourceFor(catalog, index, { key: 'mod:ll', steamId: '999', from: 'steam' })).toEqual({ kind: 'steam', id: '999' })
    expect(installSourceFor(catalog, index, { key: 'external:ext-mct' })).toEqual({ kind: 'steam', id: '2927955021' })
  })

  it('fetches a pack posted somewhere else from there, not from the mod page', () => {
    const soil = { ...mod('soil', { loverslab: { fileId: '4', url: 'https://www.loverslab.com/files/file/4-x/', category: 'mods' } }),
      packs: [{ file: '@Soil_Miao.pack', from: 'download' }, { file: '@Soil_Kislev.pack', from: 'download', url: 'https://discord.com/channels/1/2/5' }] } as Mod
    const c = { ...catalog, mods: [...catalog.mods, soil] } as Catalog
    const ix = buildIndex(c)
    expect(installSourceFor(c, ix, { key: 'mod:soil', pack: '@Soil_Kislev.pack', from: 'download' })).toEqual({ kind: 'discord', url: 'https://discord.com/channels/1/2/5' })
    expect(installSourceFor(c, ix, { key: 'mod:soil', pack: '@Soil_Miao.pack', from: 'download' })).toEqual({ kind: 'loverslab', url: 'https://www.loverslab.com/files/file/4-x/' })
  })

  it('gets an added mod from where the version it loads is: the first of a pick-one group, not the Steam one', () => {
    const cb = { ...mod('cb', { steam: [{ id: '347' }], loverslab: { fileId: '5', url: 'https://www.loverslab.com/files/file/5-x/', category: 'mods' } }),
      packs: [{ file: 'cb_light.pack', from: 'download', exclusiveGroup: 'v', url: 'https://drive.google.com/file/d/x/view' },
        { file: 'cb_full.pack', from: 'steam', steamId: '347', exclusiveGroup: 'v' }] } as Mod
    const both = { ...mod('both2', { steam: [{ id: '348' }] }), packs: [{ file: 'a.pack', from: 'steam', steamId: '348' }] } as Mod
    const c = { ...catalog, mods: [...catalog.mods, cb, both] } as Catalog
    const ix = buildIndex(c)
    expect(installSourceFor(c, ix, { key: 'mod:cb' })).toEqual({ kind: 'manual', url: 'https://drive.google.com/file/d/x/view' })
    expect(installSourceFor(c, ix, { key: 'mod:both2' })).toEqual({ kind: 'steam', id: '348' })
  })

  it('keeps a template entry that is a download as a download', () => {
    expect(installSourceFor(catalog, index, { key: 'mod:ll', steamId: '999', from: 'download' })).toEqual({ kind: 'loverslab', url: 'https://www.loverslab.com/files/file/2-x/' })
  })
})

describe('LoversLab file choice', () => {
  const cards = {
    ...mod('cards', {}),
    packs: [
      { file: '@female_unit_cards.pack', from: 'download' as const, archive: '@female_unit_cards_1_5' },
      { file: '@female_unit_cards_nsfw.pack', from: 'download' as const, archive: '@female_unit_cards_nsfw_1_5' },
      { file: 'shared.pack', from: 'download' as const }
    ]
  }
  const rows = [
    { name: '@female_unit_cards_1_5.7z', href: 'a' },
    { name: '@female_unit_cards_nsfw_1_5.7z', href: 'b' }
  ]

  it('finds the download of the packs a template wants', () => {
    expect(archivesFor(cards, ['@Female_Unit_Cards_NSFW.pack'])).toEqual(['@female_unit_cards_nsfw_1_5'])
    expect(pickDownloads(rows, archivesFor(cards, ['@female_unit_cards_nsfw.pack']))).toEqual([rows[1]])
  })

  it('leaves the choice to the player when it is not clear', () => {
    expect(archivesFor(cards)).toBeUndefined() // no template pack: variants are the player's choice
    expect(archivesFor(cards, ['shared.pack'])).toBeUndefined() // pack without a known download
    expect(pickDownloads(rows, undefined)).toBeNull()
    expect(pickDownloads(rows, ['other'])).toBeNull()
    expect(pickDownloads([rows[0]], undefined)).toEqual([rows[0]]) // a single file needs no choice
  })

  it('takes the newest of several uploads of the same file', () => {
    const at = (r: string, date?: string, name = 'khalida_corruption.zip') => ({ name, href: `https://www.loverslab.com/files/file/52142-x/?do=download&r=${r}&confirm=1`, date })
    const old = at('2000010', '2026-10-12T08:00:00Z')
    const fresh = at('2000007', '2026-10-16T07:52:26Z')
    const other = at('2000099', '2026-11-01T00:00:00Z', 'readme.zip')
    expect(pickDownloads([old, fresh, other], ['khalida_corruption'])).toEqual([fresh]) // by date
    const [a, b] = [at('999'), at('1000')]
    expect(pickDownloads([b, a], ['khalida_corruption'])).toEqual([b]) // no dates: by the file's number, not as text
    expect(pickDownloads([old, at('2000011')], ['khalida_corruption'])).toMatchObject([{ href: expect.stringContaining('r=2000011&') }]) // one date only
    expect(pickDownloads([a, a], ['khalida_corruption'])).toBeNull()
    expect(pickDownloads([a, at('1001', undefined, 'khalida_corruption.pack')], ['khalida_corruption'])).toBeNull()
    // LoversLab's list with size and date in the same line as the name (seen 2026-12-14)
    const withSize = (r: string, day: string) => at(r, undefined, `khalida_corruption.zip 72.68 MB / October ${day}`)
    expect(pickDownloads([withSize('1001', '12'), withSize('1002', '16')], ['khalida_corruption'])).toMatchObject([{ href: expect.stringContaining('r=1002') }])
    expect(missingOnPage([withSize('1001', '12'), withSize('1002', '16')], ['khalida_corruption'])).toBe(false)
    expect(rowFile('Lewd Pack v1.2.7z 3 MB')).toBe('Lewd Pack v1.2.7z')
    expect(rowFile('some_mod.pack')).toBe('some_mod.pack')
    expect(rowFile('  Main file  ')).toBe('Main file')
  })

  it('says a file is missing on the page only when it is', () => {
    const twice = [{ name: 'x.zip', href: 'a' }, { name: 'x.zip', href: 'b' }]
    expect(missingOnPage(twice, ['x'])).toBe(false)
    expect(missingOnPage(twice, ['x', 'y'])).toBe(true)
    expect(missingOnPage(twice, undefined)).toBe(false)
  })

  const vassals = {
    ...mod('vassals', {
      downloads: [
        { name: '@n_SlaaneshVassals.pack', url: 'https://www.loverslab.com/files/file/1-x/?do=download', description: 'Version for Slaanesh factions' },
        { name: '@n_SlaaneshVassals_Non_Slaanesh_Factions.pack', url: 'https://www.loverslab.com/files/file/1-x/?do=download', description: 'Version for all other factions' }
      ]
    }),
    packs: [
      { file: '@n_SlaaneshVassals.pack', from: 'download' as const, optional: true },
      { file: '@n_SlaaneshVassals_Non_Slaanesh_Factions.pack', from: 'download' as const, optional: true }
    ]
  }

  it('treats a pack offered directly on the page as its own download', () => {
    expect(archivesFor(vassals, ['@n_SlaaneshVassals_Non_Slaanesh_Factions.pack'])).toEqual(['@n_slaaneshvassals_non_slaanesh_factions'])
  })

  it('tells the download window which file the profile uses and what the others are', () => {
    expect(downloadHints(vassals, ['@n_SlaaneshVassals_Non_Slaanesh_Factions.pack'])).toEqual([
      { name: '@n_SlaaneshVassals.pack', note: 'Version for Slaanesh factions', wanted: false },
      { name: '@n_SlaaneshVassals_Non_Slaanesh_Factions.pack', note: 'Version for all other factions', wanted: true }
    ])
    expect(downloadHints(vassals).every((h) => !h.wanted)).toBe(true)
  })

  it("picks the version for the profile's character when the template names no file", () => {
    const seduce = {
      ...mod('seduce', {}),
      packs: [
        { file: 'tdw_cth_seduce.pack', from: 'download' as const, note: "Miao Ying version; needs Lazy's Miao progression" },
        { file: 'tdw_kat_seduce.pack', from: 'download' as const, note: "Katarin version; needs Lazy's Corrupted Katarin" },
        { file: 'tdw_mor_seduce.pack', from: 'download' as const, note: 'Morathi version; needs Morathi Ascension' }
      ]
    }
    expect(wantedPacks(seduce, undefined, ['Miao'])).toEqual(['tdw_cth_seduce.pack'])
    expect(wantedPacks(seduce, 'Corrupted Chars can Seduce', ['Katarin'])).toEqual(['tdw_kat_seduce.pack'])
    expect(wantedPacks(seduce, 'tdw_mor_seduce.pack', ['Miao'])).toEqual(['tdw_mor_seduce.pack']) // the template wins
    expect(wantedPacks(seduce, undefined, ['Alarielle'])).toBeUndefined()
    expect(wantedPacks(seduce, undefined, [])).toBeUndefined()
  })

  it('names the packs a Nexus mod needs: template packs, else the base and the usual variant', () => {
    const parts = {
      ...mod('parts', {}),
      packs: [
        { file: 'base.pack', from: 'download' as const },
        { file: 'skin_a.pack', from: 'download' as const, exclusiveGroup: 'skin' },
        { file: 'skin_b.pack', from: 'download' as const, exclusiveGroup: 'skin' },
        { file: 'armour.pack', from: 'download' as const, optional: true, exclusiveGroup: 'armour' },
        { file: 'sword.pack', from: 'download' as const, optional: true }
      ]
    }
    expect(packHints(parts).filter((h) => h.wanted).map((h) => h.name)).toEqual(['base.pack', 'skin_a.pack'])
    expect(packHints(parts, ['Skin_B.pack']).filter((h) => h.wanted).map((h) => h.name)).toEqual(['skin_b.pack'])
  })
})

describe('missingPacks', () => {
  it('asks an imported list only for the packs it names', () => {
    const series = { id: 's', packs: ['a', 'b', 'c'].map((x) => ({ file: `${x}.pack`, from: 'steam', steamId: x })) } as unknown as Mod
    expect(missingPacks(series, ['a.pack'], [{ file: 'a.pack' }], [], true)).toEqual([])
    expect(missingPacks(series, ['a.pack', 'b.pack'], [{ file: 'a.pack' }], [], true).map((p) => p.file)).toEqual(['b.pack'])
    expect(missingPacks(series, undefined, [{ file: 'a.pack' }], [], true)).toHaveLength(2)
  })
  const atb = {
    ...mod('atb', {}),
    packs: [
      { file: 'kerb_Alarielle_Temptations_Bloom_steam.pack', from: 'steam' as const, steamId: '3644437727' },
      { file: 'kerberos_mod_assets.pack', from: 'steam' as const, steamId: '3566908399' },
      { file: 'kerb_alar_colorblind_patch.pack', from: 'download' as const, optional: true },
      { file: 'stage_a.pack', from: 'download' as const, exclusiveGroup: 'stage' },
      { file: 'stage_b.pack', from: 'download' as const, exclusiveGroup: 'stage' }
    ]
  }

  it('finds the required packs that are not installed', () => {
    const lack = missingPacks(atb, 'kerb_Alarielle_Temptations_Bloom_steam.pack', [{ file: 'kerberos_mod_assets.pack' }, { file: 'stage_b.pack' }])
    expect(lack.map((p) => [p.file, p.steamId])).toEqual([['kerb_Alarielle_Temptations_Bloom_steam.pack', '3644437727']])
    expect(missingPacks(atb, undefined, [{ file: 'kerb_alarielle_temptations_bloom_steam.pack' }, { file: 'kerberos_mod_assets.pack' }]).map((p) => p.file)).toEqual(['stage_a.pack'])
    expect(missingPacks(atb, undefined, [{ file: 'kerb_Alarielle_Temptations_Bloom_steam.pack' }, { file: 'kerberos_mod_assets.pack' }, { file: 'stage_a.pack' }])).toEqual([])
  })

  it('counts another installed version of a named pick-one pack (Ensign Loi from Steam instead of LoversLab)', () => {
    const loi = {
      ...mod('loi', {}),
      packs: [
        { file: '@@All_Loi_Variant_selector_steam.pack', from: 'steam' as const, steamId: '3503458514', exclusiveGroup: 'loi' },
        { file: '@@All_Loi_Variant_selector.pack', from: 'download' as const, exclusiveGroup: 'loi' }
      ]
    }
    expect(missingPacks(loi, '@@All_Loi_Variant_selector.pack', [{ file: '@@All_Loi_Variant_selector_steam.pack' }])).toEqual([])
    expect(missingPacks(loi, '@@All_Loi_Variant_selector.pack', []).map((p) => p.file)).toEqual(['@@All_Loi_Variant_selector.pack'])
  })

  it('does not count another version of a pack a mod in the profile needs exactly (Community Beastmen full, not Light)', () => {
    const cb = { ...mod('cb', {}), packs: [
      { file: 'community_beastmen_light.pack', from: 'download' as const, exclusiveGroup: 'v' },
      { file: 'new_community_beastmen.pack', from: 'steam' as const, steamId: '3476784883', exclusiveGroup: 'v' }] }
    const light = [{ file: 'community_beastmen_light.pack' }]
    expect(missingPacks(cb, 'new_community_beastmen.pack', light)).toEqual([])
    expect(missingPacks(cb, 'new_community_beastmen.pack', light, ['new_community_beastmen.pack']).map((p) => p.file)).toEqual(['new_community_beastmen.pack'])
    expect(missingPacks(cb, 'new_community_beastmen.pack', [...light, { file: 'new_community_beastmen.pack' }], ['new_community_beastmen.pack'])).toEqual([])
  })
})

describe('catalogPackName', () => {
  const packs = [{ file: '@Soil_Kislev_Corrupted_Units.pack' }, { file: '!xu_a.pack' }, { file: '!!!xu_a.pack' }, { file: 'plain.pack' }]
  it('gives a Discord download back the leading "@" or "!" Discord dropped', () => {
    expect(catalogPackName('Soil_Kislev_Corrupted_Units.pack', packs)).toBe('@Soil_Kislev_Corrupted_Units.pack')
    expect(catalogPackName('@soil_kislev_corrupted_units.pack', packs)).toBe('@soil_kislev_corrupted_units.pack')
  })
  it('keeps the name when it is the catalog name, unknown, or ambiguous', () => {
    expect(catalogPackName('plain.pack', packs)).toBe('plain.pack')
    expect(catalogPackName('other.pack', packs)).toBe('other.pack')
    expect(catalogPackName('xu_a.pack', packs)).toBe('xu_a.pack')
  })
})

describe('packsToFetch', () => {
  const soboro = {
    ...mod('soboro', {}),
    packs: [
      { file: 'base.pack', from: 'download', archive: 'base' }, { file: 'st1.pack', from: 'download', archive: 'st1' }, { file: 'st2.pack', from: 'download', archive: 'st2' },
      { file: 'miao.pack', from: 'download', exclusiveGroup: 'who', note: 'Miao Ying version' }, { file: 'kat.pack', from: 'download', exclusiveGroup: 'who', note: 'Katarin version' }
    ]
  } as Mod
  it('asks for every missing file of a page at once, with the profile version of a pick-one group', () => {
    expect(packsToFetch(soboro, 'st1.pack', ['st1.pack', 'st2.pack', 'miao.pack'], ['Katarin'])).toEqual(['st1.pack', 'st2.pack', 'kat.pack'])
    expect(archivesFor(soboro, packsToFetch(soboro, 'st1.pack', ['st1.pack', 'st2.pack']))).toEqual(['st1', 'st2'])
  })
  it('falls back to the template pack without a list of missing files', () => {
    expect(packsToFetch(soboro, 'st2.pack', undefined)).toEqual(['st2.pack'])
  })
})

describe('a mod installed in part', () => {
  const m = { id: 'x', packs: [
    { file: 'skin_a.pack', from: 'download', exclusiveGroup: 'skin', note: 'Skin' }, { file: 'skin_b.pack', from: 'download', exclusiveGroup: 'skin', note: 'Skin' },
    { file: 'hair_a.pack', from: 'download', exclusiveGroup: 'hair', note: 'Hair' }, { file: 'hair_b.pack', from: 'download', exclusiveGroup: 'hair', note: 'Hair' },
    { file: 'base.pack', from: 'download' }, { file: 'weapon.pack', from: 'download', optional: true }
  ] } as unknown as Mod

  it('says which parts are still needed, also when only one file is missing', () => {
    expect(neededParts(m, missingPacks(m, undefined, [{ file: 'skin_a.pack' }, { file: 'base.pack' }]).map((p) => p.file))).toEqual(['Hair (one of 2)'])
    expect(neededParts(m, ['skin_a.pack', 'hair_a.pack', 'base.pack'])).toEqual(['Skin (one of 2)', 'Hair (one of 2)', 'base.pack'])
    expect(neededParts(undefined, ['free.pack'])).toEqual(['free.pack'])
    expect(neededParts(m, undefined)).toEqual([])
  })

  it('a download window counts another version of a part as done, and only that', () => {
    const hints = packHints(m, ['skin_a.pack', 'hair_a.pack'])
    expect(hintsLeft(hints, new Set()).map((h) => h.name)).toEqual(['skin_a.pack', 'hair_a.pack'])
    expect(hintsLeft(hints, new Set(['skin_b.pack'])).map((h) => h.name)).toEqual(['hair_a.pack'])
    expect(hintsLeft(hints, new Set(['skin_a.pack', 'skin_a.pack'])).map((h) => h.name)).toEqual(['hair_a.pack'])
    expect(hintsLeft(hints, new Set(['skin_b.pack', 'hair_b.pack']))).toEqual([])
  })
})

describe('Discord posts', () => {
  it('names the server of a post and how to join it', () => {
    expect(discordServerOf('https://discord.com/channels/965342581745668136/1004257551283662848/1437802218748379136')?.invite).toBe('https://discord.gg/W4qkrNwUMk')
    expect(discordServerOf('https://discord.com/channels/1/2/3')).toBeNull()
  })
})

describe('an archive without a pack', () => {
  const audio = [{ from: 'download', archive: 'Corrupted_Miao_Audio_Overhaul' }, { from: 'download', archive: 'Corrupted_Miao_Moans' }]
  it('is a broken source when the catalog names it', () => {
    expect(shouldHoldPack('corrupted_miao_moans.7z', audio)).toBe(true)
    expect(shouldHoldPack('anything.zip', [{ from: 'download' }])).toBe(true)
  })
  it('is none when the page offers other files too, or holds no mod at all', () => {
    expect(shouldHoldPack('example lines.7z', audio)).toBe(false)
    expect(shouldHoldPack('Valkia_V0.915__.7z', [])).toBe(false)
    expect(shouldHoldPack('x.zip', [{ from: 'steam' }])).toBe(false)
  })
  it('knows files for modders by their tag', () => {
    expect([isResource({ tags: ['modder-resource'] }), isResource({ tags: [] }), isResource(undefined)]).toEqual([true, false, false])
  })
})
