import { describe, expect, it } from 'vitest'
import type { InstalledPack } from './api'
import type { Mod } from '@catalog/schema'
import { buildModList, editionsLeftOut, pickVariants, planLaunch, variantGroups, variantLabels } from './launch'

const ws = (file: string, id: string): InstalledPack => ({ file, source: 'workshop', steamId: id, path: `E:\\Steam\\workshop\\content\\1142710\\${id}\\${file}`, size: 1, mtime: 0 })
const data = (file: string): InstalledPack => ({ file, source: 'data', path: `E:\\Game\\data\\${file}`, size: 1, mtime: 0 })

describe('whole editions of a mod', () => {
  const mod = { id: 'tw3', packs: [
    { file: '@reskin1.pack', from: 'download' }, { file: 'lod.pack', from: 'download', optional: true },
    { file: '@all.pack', from: 'download', optional: true, exclusiveGroup: 'edition' }, { file: '@original.pack', from: 'download', optional: true, exclusiveGroup: 'edition' }
  ] } as unknown as Mod
  const have = mod.packs.map((p) => ({ file: p.file, source: 'data', path: `/data/${p.file}`, size: 1, mtime: 1 })) as InstalledPack[]
  const plan = (chosen?: Record<string, string>, leave = true) => planLaunch([{ key: 'mod:tw3', name: 'TW3', groups: variantGroups(mod), chosen, leaveOut: leave ? editionsLeftOut(mod, chosen) : undefined }], () => have).packs.map((p) => p.file)
  it('stay out when the mod only comes along, unless the player chose one', () => {
    expect(plan()).toEqual(['@reskin1.pack', 'lod.pack'])
    expect(plan({ edition: '@original.pack' })).toEqual(['@reskin1.pack', 'lod.pack', '@original.pack'])
  })
  it('load as before when the player added the mod itself', () => {
    expect(plan(undefined, false)).toEqual(['@reskin1.pack', 'lod.pack', '@all.pack'])
  })
})

describe("the player's own repaired copy", () => {
  const old: InstalledPack = { ...ws('yinyin.pack', '29'), old: 'repairable' }
  it('is loaded instead of the Workshop file that stops the game, so nothing is left to repair', () => {
    const p = planLaunch([{ key: 'mod:yin', name: 'Yin-Yin' }], () => [old, data('yinyin.pack')])
    expect(p.packs.map((x) => x.source)).toEqual(['data'])
    expect(p.text).toBe('mod "yinyin.pack";\n')
    // Both old, or only the Workshop's: as before.
    expect(planLaunch([{ key: 'mod:yin', name: 'Yin-Yin' }], () => [old, { ...data('yinyin.pack'), old: 'repairable' }]).packs).toHaveLength(2)
    expect(planLaunch([{ key: 'mod:yin', name: 'Yin-Yin' }], () => [old]).packs).toEqual([old])
  })
})

describe('buildModList', () => {
  it('lists workshop folders, then packs in priority order', () => {
    expect(buildModList([ws('!!framework.pack', '1'), data('local.pack'), ws('reskin.pack', '2')])).toBe(
      [
        'add_working_directory "E:/Steam/workshop/content/1142710/1";',
        'add_working_directory "E:/Steam/workshop/content/1142710/2";',
        'mod "!!framework.pack";',
        'mod "local.pack";',
        'mod "reskin.pack";',
        ''
      ].join('\n')
    )
  })

  it('keeps only the first of two packs with the same name', () => {
    expect(buildModList([data('a.pack'), ws('A.pack', '9')])).toContain('mod "a.pack";\n')
    expect(buildModList([data('a.pack'), ws('A.pack', '9')])).not.toContain('mod "A.pack"')
    // A campaign save to load right away comes last; a name that would end the quotes is left out.
    expect(buildModList([data('a.pack')], undefined, '北方诸省; 2.save')).toBe('mod "a.pack";\ngame_startup_mode campaign_load "北方诸省; 2.save";\n')
    expect(buildModList([data('a.pack')], undefined, 'a"b.save')).toBe('mod "a.pack";\n')
  })
})

describe('planLaunch', () => {
  it('collects installed packs in entry order and reports missing entries', () => {
    const installed: Record<string, InstalledPack[]> = { 'mod:a': [ws('a.pack', '1')], 'mod:c': [data('c.pack')] }
    const plan = planLaunch(
      [{ key: 'mod:a', name: 'A' }, { key: 'mod:b', name: 'B' }, { key: 'mod:c', name: 'C' }],
      (k) => installed[k] ?? []
    )
    expect(plan.packs.map((p) => p.file)).toEqual(['a.pack', 'c.pack'])
    expect(plan.missing).toEqual(['B'])
  })

  it('loads every pack a template names for one mod', () => {
    const azr = [data('@@Compendium_Play_as_Azazel_Overwrite.pack'), ws("kerb_Azazel's_Realm_steam.pack", '3643871692'), data('azr_other_variant.pack')]
    const plan = planLaunch([{ key: 'mod:azr', name: 'AZR', pack: '@@Compendium_Play_as_Azazel_Overwrite.pack', packs: ['@@Compendium_Play_as_Azazel_Overwrite.pack', "kerb_Azazel's_Realm_steam.pack"] }], () => azr)
    expect(plan.packs.map((p) => p.file)).toEqual(['@@Compendium_Play_as_Azazel_Overwrite.pack', "kerb_Azazel's_Realm_steam.pack"])
  })

  it('uses only the pack a template names when a mod has several installed (variants)', () => {
    const variants = [data('@@ A Loi variant.pack'), data('@@ B Loi variant.pack')]
    const plan = planLaunch([{ key: 'mod:loi', name: 'Loi', pack: '@@ B Loi variant.pack' }], () => variants)
    expect(plan.packs.map((p) => p.file)).toEqual(['@@ B Loi variant.pack'])
  })

  it('never loads another version for a pack a mod needs exactly: the entry is missing instead', () => {
    const groups = new Map([['v', ['community_beastmen_light.pack', 'new_community_beastmen.pack']]])
    const entry = { key: 'mod:cb', name: 'Community Beastmen', pack: 'new_community_beastmen.pack', packs: ['new_community_beastmen.pack'], groups }
    const light = [data('community_beastmen_light.pack')]
    expect(planLaunch([entry], () => light).packs.map((p) => p.file)).toEqual(['community_beastmen_light.pack'])
    const strict = planLaunch([{ ...entry, exact: ['new_community_beastmen.pack'] }], () => light)
    expect(strict.packs).toEqual([])
    expect(strict.missing).toEqual(['Community Beastmen'])
    const both = planLaunch([{ ...entry, exact: ['new_community_beastmen.pack'] }], () => [...light, ws('new_community_beastmen.pack', '3476784883')])
    expect(both.packs.map((p) => p.file)).toEqual(['new_community_beastmen.pack'])
  })
})

describe('pickVariants', () => {
  const groups = new Map([['futa', ['@Legion.pack', '@Legion (no futa).pack']]])
  const both = [data('@Legion (no futa).pack'), data('@Legion.pack'), data('@reskin1.pack')]

  it('loads one pack per pick-one group, the first in catalog order by default', () => {
    expect(pickVariants(both, groups).map((p) => p.file)).toEqual(['@Legion.pack', '@reskin1.pack'])
  })

  it("keeps the player's choice when it is installed", () => {
    expect(pickVariants(both, groups, { futa: '@legion (no futa).pack' }).map((p) => p.file)).toEqual(['@Legion (no futa).pack', '@reskin1.pack'])
    expect(pickVariants([data('@Legion.pack')], groups, { futa: '@Legion (no futa).pack' }).map((p) => p.file)).toEqual(['@Legion.pack'])
  })

  it('is used by planLaunch for mods without an exact template pack', () => {
    const plan = planLaunch([{ key: 'mod:x', name: 'X', groups, chosen: { futa: '@Legion (no futa).pack' } }], () => both)
    expect(plan.packs.map((p) => p.file)).toEqual(['@Legion (no futa).pack', '@reskin1.pack'])
  })
})

describe('variantLabels', () => {
  const mod = (packs: { file: string; note?: string }[]) => ({ packs }) as unknown as Mod
  const hair = ['2_Morathi_hair_white.pack', '2_Morathi_hair_red.pack', '2_Morathi_hair_blood.pack']

  it('tells versions apart by their file names when they share one note, and names the part', () => {
    const { caption, label } = variantLabels(mod(hair.map((file) => ({ file, note: 'Hair' }))), hair)
    expect(caption).toBe('Hair')
    expect(hair.map(label)).toEqual(['White', 'Red', 'Blood'])
  })

  it('keeps what differs inside a name', () => {
    const skins = ['1_Morathi_fresh_skin.pack', '1_Morathi_fresh_skin_wet.pack', '1_Morathi_amber_skin.pack']
    expect(skins.map(variantLabels(mod(skins.map((file) => ({ file, note: 'Skin' }))), skins).label)).toEqual(['Fresh skin', 'Fresh skin wet', 'Amber skin'])
  })

  it('takes notes that already name each version', () => {
    const files = ['a.pack', 'b.pack']
    const v = variantLabels(mod([{ file: 'a.pack', note: 'Katarin version' }, { file: 'b.pack', note: 'Miao version' }]), files)
    expect(v.caption).toBe('Version')
    expect(files.map(v.label)).toEqual(['Katarin version', 'Miao version'])
  })

  it('works without notes and falls back to the file name when nothing tells them apart', () => {
    expect(['x_one.pack', 'x_two.pack'].map(variantLabels(undefined, ['x_one.pack', 'x_two.pack']).label)).toEqual(['One', 'Two'])
    expect(variantLabels(undefined, ['a.pack', 'A.pack']).label('a.pack')).toBe('a.pack')
  })
})

describe('packs a list names', () => {
  const at = (file: string, x: object = {}) => ({ file, path: `D:/${file}`, source: 'workshop', size: 1, mtime: 1, ...x }) as never
  const names = (packs: string[], here: string[], groups?: Map<string, string[]>) => planLaunch([{ key: 'mod:m', name: 'M', packs, groups }], () => here.map((f) => at(f))).packs.map((p) => p.file)

  it('load in its order, however they were found on disk', () => {
    expect(names(['over.pack', 'Main.pack', 'x.pack'], ['main.pack', 'x.pack', 'other.pack', 'over.pack'])).toEqual(['over.pack', 'main.pack', 'x.pack'])
  })

  it('take the installed version where the named one is not here, in its place', () => {
    const g = new Map([['hair', ['hair1.pack', 'hair2.pack', 'hair3.pack']]])
    expect(names(['hair1.pack', 'skin.pack'], ['skin.pack', 'hair3.pack', 'hair2.pack'], g)).toEqual(['hair2.pack', 'skin.pack'])
    expect(names(['hair1.pack', 'skin.pack'], ['skin.pack', 'hair2.pack', 'hair1.pack'], g)).toEqual(['hair1.pack', 'skin.pack'])
  })
})
