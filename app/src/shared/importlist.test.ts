import { describe, expect, it } from 'vitest'
import type { Catalog, Mod } from '@catalog/schema'
import { buildIndex } from './match'
import { asOwnList, importPlan, parseCaModdata, parseTwmods, parseUsedMods, parseWh3mm, profileFromImport, wh3mmNames, withWorkshopIds } from './importlist'
import { EMPTY_PRESET, resolveProfile, type Profile } from './profile'
import { planLaunch } from './launch'
import { listedFiles } from './apart'
import { setupFromProfile } from './setups'

function mod(id: string, extra: Partial<Mod> = {}): Mod {
  return { id, name: id, authors: [], kind: 'units', summary: '', tags: [], sources: {}, packs: [], relations: [], curation: { lastChecked: '', confidence: 'high' }, ...extra }
}

const catalog = {
  schemaVersion: 1, generatedAt: '', sources: [], tiers: [], notes: [], campaignGuides: [], external: [],
  mods: [mod('atb', { sources: { steam: [{ id: '111' }] } }), mod('fw', { packs: [{ file: 'fw.pack', from: 'download' }] }), mod('other')],
  presets: [
    { id: 'a', name: 'A', playAs: [], phase: 'early', origin: 'tested', source: { type: 'discord' }, entries: [
      { pack: 'atb.pack', from: 'steam', steamId: '111', target: { mod: 'atb' } }, { pack: 'fw.pack', from: 'download', target: { mod: 'fw' } }] },
    { id: 'b', name: 'B', playAs: [], phase: 'early', origin: 'tested', source: { type: 'discord' }, entries: [
      { pack: 'other.pack', from: 'download', target: { mod: 'other' } }] }
  ]
} as unknown as Catalog
const index = buildIndex(catalog)

describe('mod list import', () => {
  it('reads CA launcher profiles and the current launcher list', () => {
    expect(parseTwmods('# TW Mod Profile\nmod_lookup_key://ab12@steam_workshop:1142710/111@1700000000/atb.pack\nmod_lookup_key://cd34@game_dir:data/mine.pack\n'))
      .toEqual([{ pack: 'atb.pack', steamId: '111' }, { pack: 'mine.pack' }])
    expect(parseCaModdata(JSON.stringify([
      { packfile: 'E:/S/steamapps/workshop/content/1142710/111/atb.pack', active: true, order: 2, game: 'warhammer3' },
      { packfile: 'D:/game/data/fw.pack', active: true, order: 1, game: 'warhammer3' },
      { packfile: 'D:/game/data/off.pack', active: false, order: 3, game: 'warhammer3' }
    ]))).toEqual([{ pack: 'fw.pack', steamId: undefined }, { pack: 'atb.pack', steamId: '111' }])
  })

  it('reads the WH3 Mod Manager current list and presets, enabled mods only', () => {
    const cfg = { gameToCurrentPreset: { wh3: { mods: [{ name: 'a.pack', workshopId: '5', isEnabled: true }, { name: 'b.pack', isEnabled: false }] } },
      gameToPresets: { wh3: [{ name: 'Mine', mods: [{ name: 'c.pack', path: 'X:\\w\\1142710\\777\\c.pack', isEnabled: true }] }] } }
    const s = parseWh3mm(JSON.stringify(cfg))
    expect(s.map((x) => x.label)).toEqual(['WH3 Mod Manager – current mod list', 'WH3 Mod Manager – preset “Mine”'])
    expect(s[0].mods).toEqual([{ pack: 'a.pack', steamId: '5' }])
    expect(s[1].mods).toEqual([{ pack: 'c.pack', steamId: '777' }])
  })

  it('reads the WH3 Mod Manager 2.33+ config (configVersion 3): enabled unless isEnabled is false', () => {
    const cfg = { configVersion: 3, games: { wh3: {
      currentPreset: { name: '', mods: [{ name: 'off.pack', isEnabled: false }, { name: 'b.pack' }, { name: 'a.pack' }] },
      presets: [{ name: 'On Last Game Launch', mods: [{ name: 'c.pack' }, { name: 'd.pack', isEnabled: false }] }]
    }, wh2: { currentPreset: { mods: [{ name: 'wh2.pack' }] } } } }
    const s = parseWh3mm(JSON.stringify(cfg))
    expect(s.map((x) => x.label)).toEqual(['WH3 Mod Manager – current mod list', 'WH3 Mod Manager – preset “On Last Game Launch”'])
    expect(s[0].mods).toEqual([{ pack: 'a.pack', steamId: undefined }, { pack: 'b.pack', steamId: undefined }])
    expect(s[1].mods.map((m) => m.pack)).toEqual(['c.pack'])
  })

  it('gives packs without Workshop id the id of the one installed item that holds them', () => {
    const src = [{ id: 'x', label: 'x', mods: [{ pack: 'A.pack' }, { pack: 'twice.pack' }, { pack: 'own.pack' }, { pack: 'b.pack', steamId: '9' }] }]
    const installed = [
      { file: 'a.pack', source: 'workshop', steamId: '1' }, { file: 'twice.pack', source: 'workshop', steamId: '2' },
      { file: 'twice.pack', source: 'workshop', steamId: '3' }, { file: 'own.pack', source: 'data' }, { file: 'b.pack', source: 'workshop', steamId: '4' }
    ]
    expect(withWorkshopIds(src, installed)[0].mods).toEqual([{ pack: 'A.pack', steamId: '1' }, { pack: 'twice.pack' }, { pack: 'own.pack' }, { pack: 'b.pack', steamId: '9' }])
  })

  it('orders the WH3 Mod Manager list by name, a mod with a load order at its place', () => {
    const cfg = { gameToCurrentPreset: { wh3: { mods: [
      { name: 'z.pack', isEnabled: true }, { name: '!b.pack', isEnabled: true }, { name: 'C.pack', isEnabled: true }, { name: 'y.pack', isEnabled: true, loadOrder: 0 }
    ] } } }
    expect(parseWh3mm(JSON.stringify(cfg))[0].mods.map((m) => m.pack)).toEqual(['y.pack', '!b.pack', 'C.pack', 'z.pack'])
  })

  it('keeps an imported list as it was played: its order, its packs, nothing pulled in, on no template', () => {
    const cat = { ...catalog, presets: catalog.presets.map((p) => (p.id === 'a' ? { ...p, playAs: ['Ala'] } : p)), mods: [...catalog.mods, mod('needs', { packs: [{ file: 'needs.pack', from: 'download' }], relations: [{ kind: 'requires', target: { mod: 'other' }, source: { type: 'inferred' } }] }),
      mod('fresh', { packs: [{ file: 'fresh.pack', from: 'download' }], relations: [{ kind: 'requires', target: { mod: 'other' }, source: { type: 'inferred' } }] })] } as Catalog
    const idx = buildIndex(cat)
    const plan = importPlan(cat, idx, { label: 'x', mods: [{ pack: 'needs.pack' }, { pack: 'mine.pack' }, { pack: 'fw.pack' }, { pack: 'x.pack', steamId: '111' }] }, 'now')
    expect(plan.presetId).toBe('empty')
    expect(plan.removed).toEqual([])
    expect(plan.playAs).toEqual(['Ala']) // the closest list only says whom it plays
    expect(plan.imported.order).toEqual(['mod:needs', 'pack:mine.pack', 'mod:fw', 'mod:atb'])
    expect(plan.imported.packs['mod:atb']).toEqual(['x.pack'])
    expect(plan.pins).toEqual({ 'pack:mine.pack': 'mod:fw' })
    const preset = EMPTY_PRESET
    const r = resolveProfile(cat, idx, preset, plan)
    expect(r.entries.map((e) => e.key)).toEqual(['mod:needs', 'mod:fw', 'mod:atb'])
    expect(r.entries[2].packs).toEqual(['x.pack'])
    // What the player adds later is completed as usual and leaves the list's order alone.
    const later = resolveProfile(cat, idx, preset, { ...plan, extras: [...plan.extras, 'mod:fresh'] })
    expect(later.entries.map((e) => e.key)).toEqual(expect.arrayContaining(['mod:fresh', 'mod:other']))
    expect(later.entries.filter((e) => plan.imported.order.includes(e.key)).map((e) => e.key)).toEqual(['mod:needs', 'mod:fw', 'mod:atb'])
  })

  it('bases the profile on the closest template and keeps unknown packs as own mods', () => {
    const r = profileFromImport(catalog, index, [{ pack: 'x.pack', steamId: '111' }, { pack: 'fw.pack' }, { pack: 'mine.pack' }])
    expect(r).toEqual({ presetId: 'a', removed: [], extras: ['pack:mine.pack'] })
    // Template mods that are not in the list are switched off.
    expect(profileFromImport(catalog, index, [{ pack: 'atb.pack', steamId: '111' }])).toEqual({ presetId: 'a', removed: ['mod:fw'], extras: [] })
  })

  it("takes the character a 'play as' mod in the list makes the player, not the template's", () => {
    const cat = {
      ...catalog,
      mods: [
        mod('atb', { kind: 'campaign', playAs: [{ character: 'Alarielle' }], packs: [{ file: 'atb.pack', from: 'download' }] }),
        mod('fw', { packs: [{ file: 'fw.pack', from: 'download' }] }),
        mod('miao-prog', { kind: 'progression', playAs: [{ character: 'Miao Ying' }], packs: [{ file: 'prog.pack', from: 'download' }] }),
        mod('as-miao', { kind: 'submod', playAs: [{ character: 'Miao Ying' }], packs: [{ file: 'as_miao.pack', from: 'download' }] }),
        mod('nkari-look', { kind: 'reskin', playAs: [{ character: "N'Kari" }], packs: [{ file: 'nk.pack', from: 'download' }] })
      ],
      presets: [{ id: 'alarielle', name: 'Alarielle', playAs: ['Alarielle'], phase: 'early', origin: 'tested', source: { type: 'discord' }, entries: [
        { pack: 'atb.pack', from: 'download', target: { mod: 'atb' } }, { pack: 'fw.pack', from: 'download', target: { mod: 'fw' } },
        { pack: 'prog.pack', from: 'download', target: { mod: 'miao-prog' } }] }]
    } as unknown as Catalog
    const idx = buildIndex(cat)
    const list = [{ pack: 'atb.pack' }, { pack: 'fw.pack' }, { pack: 'prog.pack' }, { pack: 'nk.pack' }]
    // The template's own Miao progression and a look for someone else do not make the list a Miao Ying list ...
    expect(profileFromImport(cat, idx, list).playAs).toBeUndefined()
    // ... a pack that makes the player Miao Ying in ATB does.
    const r = profileFromImport(cat, idx, [...list, { pack: 'as_miao.pack' }])
    expect(r).toMatchObject({ presetId: 'alarielle', playAs: ['Miao Ying'] })
    // ... but not a play-as overwrite: players switch those on for the wrong campaign (Mod.onlyFor).
    const bound = { ...cat, mods: cat.mods.map((m) => (m.id === 'as-miao' ? { ...m, onlyFor: ['Miao Ying'] } : m)) } as Catalog
    expect(profileFromImport(bound, buildIndex(bound), [...list, { pack: 'as_miao.pack' }]).playAs).toBeUndefined()
  })

  it('turns a playset imported onto a template before into the list it is', () => {
    const cat = { ...catalog, presets: catalog.presets.map((p) => (p.id === 'b' ? { ...p, playAs: ['Bee'], entries: [...p.entries, { pack: 'fw.pack', from: 'download', target: { mod: 'fw' } }, { pack: 'atb.pack', from: 'steam', steamId: '111', target: { mod: 'atb' } }] } : p)) } as Catalog
    // The list had fw and atb; "other" was the template's and stood switched off; the player switched atb off and added "fresh".
    const old = { presetId: 'b', extras: ['pack:mine.pack', 'mod:fresh'], removed: ['mod:other', 'mod:atb'], templateSeen: '2026-12-01',
      imported: { source: 'x', at: '', order: ['mod:fw', 'pack:mine.pack', 'mod:atb'], packs: {} } } as unknown as Profile
    expect(asOwnList(cat, old)).toEqual({ presetId: 'empty', extras: ['mod:fw', 'pack:mine.pack', 'mod:fresh'], removed: [], off: ['mod:atb'], playAs: ['Bee'],
      imported: old.imported })
    const mine = { ...old, presetId: 'empty' } as Profile
    expect(asOwnList(cat, mine)).toBe(mine)
    expect(asOwnList(cat, { ...old, imported: undefined })).toEqual({ ...old, imported: undefined })
  })
})

describe('the order of the WH3 Mod Manager', () => {
  // A player's list as it stands on their screenshot, 2026-12-23; six mods have a place of their own.
  const shown = ['groovy_mct', '!b_mixer', '!!!!!MinorTierFiveFourAll', 'li_miaoying_progression_workshop', 'kerberos_mod_assets', '!!!!Chop_Menubar_5_Chopped', '!!li_progression_framework_workshop', '!BSE_Compilation_Chop', 'kerb_Azazel\'s_Realm_steam', '!Readman_Alarielle_AAA', '!Readman_Alarielle_BBB', '!Readman_Alarielle_TTT', '!alshua_cultists_slaanesh_reskin', '!audio_mixer', '!better_recruitment_ui', '!dust_atb_play_as_miao_override', '!max_traits', '400_percent_more_ammo', '@Soil_Corrupted_Units_Merged_Workshop', '@z_confederation_penalty', 'Autoresolve_redone', 'Lin_Corrupted_Fay', 'Lin_Generic_Framework', 'MiaoYingCorrupted_Compendium_workshop', 'QueBatAutResv1', 'Seu_Reborn_workshop', 'Slaanesh Cult Building Slaanesh Corruption 50', 'TLA_upgrade_brt', 'WH3_Tech-tree_Combination_decky', '_hv_reskin_lod', 'cheat_menu_90', 'corrupted_landmarks', 'cpecific_traits_manager', 'kerb_Alarielle_Temptations_Bloom_steam', 'kerb_Alarielle_corrupted_wef_units', 'li_katarin_first', '@com_4SP_dump_jz', 'li_katarin_progression_workshop', 'li_morathi_first', 'li_morathi_progression_workshop', 'li_morathi_second', 'magic_item_drop_100', 'ngshmod_global_progression_standard', 'pj_console', 'player_technology_benefits_x2', 'sar_skills_unlock', 'sm0_recruit_defeated', 'tdw_corrupted_buildings_merged_workshop', 'twwh3-memreader', 'van_devtools', 'zli_katarin_reskins', 'zli_miaoying_reskins', 'zli_morathi_reskins'].map((n) => n + '.pack')
  const fixed = [0, 1, 3, 4, 8, 36]
  const entries = shown.map((name, i) => (fixed.includes(i) ? { name, loadOrder: i } : { name })).reverse()
  const config = (x: object) => JSON.stringify({ configVersion: 3, ...x })
  const packs = (s?: { mods: { pack: string }[] } | null) => s?.mods.map((m) => m.pack)

  it('is by character code, capitals before "_" and small letters, with the fixed places among the mods that are on', () => {
    const off = [{ name: '!!!!aaa.pack', isEnabled: false }, { name: 'zzz.pack', isEnabled: false }]
    expect(packs(parseWh3mm(config({ games: { wh3: { currentPreset: { mods: [...off, ...entries] } } } }))[0])).toEqual(shown)
  })

  it('takes a missing place, two on one place and a place past the end as it does', () => {
    const mods = [{ name: 'c.pack', loadOrder: null }, { name: 'z.pack', loadOrder: 1 }, { name: 'y.pack', loadOrder: 1 }, { name: 'a.pack' }, { name: 'x.pack', loadOrder: 99 }]
    expect(packs(parseWh3mm(config({ games: { wh3: { currentPreset: { mods } } } }))[0])).toEqual(['a.pack', 'y.pack', 'z.pack', 'c.pack', 'x.pack'])
  })

  it('follows its own rules, moving the mod a rule is about', () => {
    const loadOrderRules = [{ before: 'd.pack', after: 'b.pack', subjectPackName: 'd.pack' }, { before: 'e.pack', after: 'a.pack', subjectPackName: 'a.pack' }, { before: 'gone.pack', after: 'a.pack', subjectPackName: 'a.pack' }]
    const mods = ['a', 'b', 'c', 'd', 'e'].map((n) => ({ name: `${n}.pack` }))
    expect(packs(parseWh3mm(config({ games: { wh3: { currentPreset: { mods }, loadOrderRules } } }))[0])).toEqual(['d.pack', 'b.pack', 'c.pack', 'e.pack', 'a.pack'])
    // Fixed places go in afterwards; several rules move each mod as little as they must (both checked against its own code).
    const order = (list: object[], rules: object[]) => packs(parseWh3mm(config({ games: { wh3: { currentPreset: { mods: list }, loadOrderRules: rules } } }))[0])!.map((x) => x[0]).join('')
    expect(order([{ name: 'a.pack' }, { name: 'b.pack', loadOrder: 0 }, { name: 'c.pack' }, { name: 'd.pack' }], [{ before: 'd.pack', after: 'b.pack', subjectPackName: 'd.pack' }])).toBe('badc')
    expect(order(mods.slice(0, 4), [{ before: 'c.pack', after: 'a.pack', subjectPackName: 'c.pack' }, { before: 'd.pack', after: 'a.pack', subjectPackName: 'a.pack' }])).toBe('bdca')
  })

  it('has mods set to "always enabled" on in every preset, and a name only once', () => {
    const wh3 = { currentPreset: { mods: [{ name: 'b.pack' }, { name: 'cheat.pack', isEnabled: false }] }, presets: [{ name: 'P', mods: [{ name: 'b.pack' }, { name: 'b.pack' }] }, { name: 'empty', mods: [] }] }
    const s = parseWh3mm(config({ games: { wh3 }, alwaysEnabledModNames: ['cheat.pack', 'uninstalled.pack'] }))
    expect(s.map(packs)).toEqual([['b.pack'], ['b.pack', 'cheat.pack']])
    expect(packs(parseWh3mm(config({ games: { wh3 }, alwaysEnabledModNames: ['cheat.pack'], canDisableAlwaysEnabledMods: true }))[1])).toEqual(['b.pack'])
  })

  it('reads the list of its last start, without the packs it made for it', () => {
    const json = config({ games: { wh3: { currentPreset: { mods: [{ name: 'B.pack' }, { name: "kerb_Azazel's.pack" }] } } } })
    const text = 'add_working_directory "D:\\w\\1";\nmod "kerb_Azazel\'s.pack";\r\n  MOD "B.pack";\nmod "B.pack";\nadd_working_directory "whmm_flows";\nmod "made.pack";'
    expect(packs(parseUsedMods(text, wh3mmNames(json)))).toEqual(["kerb_Azazel's.pack", 'B.pack'])
    expect(parseUsedMods('', new Set())).toBeNull()
  })
})

describe('a list in which packs of one mod stand apart', () => {
  // A player's list, 2026-12-23: ATB's assets at the top, ATB itself far below the pack that has to win over it.
  const cat = { ...catalog, presets: [], mods: [
    mod('atb', { packs: [{ file: 'atb.pack', from: 'steam', steamId: '1' }, { file: 'assets.pack', from: 'steam', steamId: '2' }], sources: { steam: [{ id: '1' }, { id: '2' }] } }),
    mod('override', { kind: 'submod', packs: [{ file: 'dust.pack', from: 'download' }], relations: [{ kind: 'requires', target: { mod: 'atb' }, source: { type: 'discord' } }] }), mod('skin', { packs: [{ file: 'skin.pack', from: 'download' }] })
  ] } as unknown as Catalog
  const ix = buildIndex(cat)
  const files = ['assets.pack', 'mine.pack', 'dust.pack', 'atb.pack', 'skin.pack']
  const p = { id: 'p', name: 'p', createdAt: '', updatedAt: '', ...importPlan(cat, ix, { label: 'x', mods: files.map((pack) => ({ pack })) }) } as Profile
  const packsFor = (key: string) => (key === 'pack:mine.pack' ? ['mine.pack'] : ix.mods.get(key.slice(4))!.packs.map((x) => x.file))
    .map((file) => ({ file, path: `D:/data/${file}`, source: 'data' as const, size: 1, mtime: 1 }))
  const rows = ['mod:atb', 'pack:mine.pack', 'mod:override', 'mod:skin']
  const start = (order: string[], moved?: Profile['moved']) =>
    planLaunch(order.map((key) => ({ key, name: key, packs: p.imported!.packs[key] })), packsFor, listedFiles(EMPTY_PRESET, p), moved).packs.map((x) => x.file)

  it('starts with every pack where it was played', () => {
    expect(p.imported!.order).toEqual(rows)
    expect(start(rows)).toEqual(files)
  })

  it('keeps a mod together where the player drags it', () => {
    expect(start(['pack:mine.pack', 'mod:atb', 'mod:override', 'mod:skin'], { 'mod:atb': 'mod:override' })).toEqual(['mine.pack', 'assets.pack', 'atb.pack', 'dust.pack', 'skin.pack'])
  })

  it('is shared in that order, the unknown pack in its place', () => {
    const s = setupFromProfile(cat, ix, EMPTY_PRESET, p, { name: 'x' })
    expect(s.entries.map((e) => e.pack)).toEqual(['assets.pack', 'dust.pack', 'atb.pack', 'skin.pack'])
    expect([s.own, s.ownAt]).toEqual([['mine.pack'], [1]])
  })
})

describe('own mods of an imported list', () => {
  const cat = { ...catalog, presets: [], mods: ['a', 'b', 'd', 'e'].map((id) => mod(id, { packs: [{ file: `${id}.pack`, from: 'download' }] })) } as unknown as Catalog
  const ix = buildIndex(cat)
  const plan = (files: string[]) => ({ id: 'p', name: 'p', createdAt: '', updatedAt: '', ...importPlan(cat, ix, { label: 'x', mods: files.map((pack) => ({ pack })) }) }) as Profile

  it('keep their place when the mod below them is switched off', () => {
    const s = setupFromProfile(cat, ix, EMPTY_PRESET, { ...plan(['a.pack', 'own1.pack', 'own2.pack', 'b.pack', 'd.pack', 'e.pack']), off: ['mod:b'] }, { name: 'x' })
    expect([s.entries.map((e) => e.pack), s.own, s.ownAt]).toEqual([['a.pack', 'd.pack', 'e.pack'], ['own1.pack', 'own2.pack'], [1, 1]])
  })
})
