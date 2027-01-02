import { asksForFiles, cleanFiles, startPick } from '@shared/modfiles'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { Catalog } from '@catalog/schema'
import type { InstalledPack } from '@shared/api'
import { buildIndex, staleFor, targetKey } from '@shared/match'
import { installSourceFor, missingPacks } from '@shared/install'
import { baseKeys, candidates, conflictsIn, missingDependencies, resolveProfile, templateOf } from '@shared/profile'
import { isPickOne, suggestForProfile } from '@shared/suggest'
import { wrongCharacter } from '@shared/onlyfor'
import { guidedProfile, offeredTiers, stepsFor, subjectOf, subjectsOf, suggestedFor, tiersFor } from '@shared/setups'

/**
 * Sanity checks on the real catalog/catalog.json: what a player gets from a template must work as it is.
 * Run after every catalog build (curator/build_catalog.py).
 */
const catalog: Catalog = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../catalog/catalog.json'), 'utf8'))
const index = buildIndex(catalog)
const mods = new Map(catalog.mods.map((m) => [m.id, m]))
const outdated = (id: string) => ['superseded', 'abandoned'].includes(mods.get(id)?.status ?? '')
const fresh = { extras: [], removed: [] }

describe('Play coverage', () => {
  // Communities with their own setup must stay reachable from Play (curator/manual.json "playCoverage"): a whole
  // community (Beastmen, Greenskins) once fell through because none of its mods was in a template.
  const coverage: Record<string, string[] | string> = JSON.parse(readFileSync(resolve(import.meta.dirname, '../../../curator/manual.json'), 'utf8')).playCoverage ?? {}
  it('every listed community has a template with one of its mods, and a Play subject for it', () => {
    const subjects = subjectsOf(catalog, index)
    const missing = Object.entries(coverage).filter(([k]) => !k.startsWith('_')).flatMap(([name, ids]) => {
      const p = catalog.presets.find((x) => x.origin !== 'community' && x.entries.some((e) => e.target && 'mod' in e.target && (ids as string[]).includes(e.target.mod)))
      return p && subjects.some((s) => s.presets.includes(p)) ? [] : [name]
    })
    expect(missing).toEqual([])
  })
})

describe("Soil's units, the TDW buildings and Pulvis (Workshop, 2026-12-19)", () => {
  const SOIL = 'dc-soil-merged-pack-azazel-miao-elf-corrupted-units', TDW = 'dc-tdw-corrupted-buildings-merged'
  const ids = (p: (typeof catalog.presets)[number]) => p.entries.map((e) => (e.target && 'mod' in e.target ? e.target.mod : ''))
  it('every list with Azazel\'s Realm and one of the two loads both, and none of the packs they replaced', () => {
    const wrong = catalog.presets.filter((p) => {
      const has = ids(p)
      const old = has.some((i) => ['ll-32374', 'dc-soil-elf-corrupted-units'].includes(i)) || (has.includes(SOIL) && has.includes('ll-48415'))
      return has.includes('ll-27930') && (old || has.includes(SOIL) !== has.includes(TDW))
    })
    expect(wrong.map((p) => p.id)).toEqual([])
  })
  it('finds the old packs in the data folder for a list that has them', () => {
    const at = (file: string) => ({ file, path: `data/${file}`, source: 'data' }) as InstalledPack
    const left = ['@Soil_Corrupted_Units_Merged.pack', '@Soil_Miaoying_Corrupted_Units.pack', 'tdw_corrupted_buildings_merged.pack']
    // Katarin's lists without Azazel's Realm still load these two: no playset may ask to move them away.
    const katarin = ['@Soil_Kislev_Corrupted_Units.pack', 'soil_corrupted_units_asset.pack']
    const now = [SOIL, TDW].flatMap((id) => mods.get(id)!.packs.map((p) => ({ file: p.file, path: `workshop/${p.file}`, source: 'workshop', steamId: p.steamId }) as InstalledPack))
    const found = staleFor(index, [...now, ...[...left, ...katarin, 'tdw_cth_seduce.pack'].map(at)], [`mod:${SOIL}`, `mod:${TDW}`], []).map((w) => w.pack.file)
    // With only the old ones there, the new packs are still to be installed: nothing counts the old file as the mod.
    expect(missingPacks(mods.get(SOIL), '@Soil_Corrupted_Units_Merged_Workshop.pack', left.map(at)).map((p) => p.steamId)).toEqual(['3858945327'])
    expect(found.sort()).toEqual([...left].sort())
  })
  it('Pulvis is a character of his own: his campaign alone, or MrDustV\'s whole list in its order', () => {
    const s = subjectsOf(catalog, index).find((x) => x.name === 'Pulvis Libinde')!
    expect([s.kind, s.depth, s.alsoAs]).toEqual(['character', 'full', ['Melvina', 'Anziana']])
    const tiers = tiersFor(catalog, index, s)
    expect(tiers.map((t) => [t.id, t.recommended]).slice(0, 2)).toEqual([['essentials', false], ['full', true]])
    const full = resolveProfile(catalog, index, tiers[1].preset, fresh)
    expect(full.conflicts).toEqual([])
    expect(full.entries[0].key).toBe('mod:dc-dust-pulvis-atb-azr-compat')
    expect(full.entries).toHaveLength(30) // 32 packs of 30 mods: nothing is pulled in on top
    // MrDustV asks to play it as it is first: clicking on through the choices adds nothing.
    const { picks } = suggestedFor(catalog, index, tiers[1].preset, fresh)
    expect(picks.length).toBeGreaterThan(3)
    expect(guidedProfile(tiers[1], {}, picks, new Set(), 'x').extras).toEqual([])
    for (const t of tiers) expect(t.preset.managedBy).toEqual(['mrdustv'])
  })
})

describe('catalog', () => {
  it('no mod needs its own translation (a player of another language could not switch the translation off)', () => {
    const wrong = catalog.mods.flatMap((m) => (m.kind === 'translation' ? [] : (m.relations ?? [])
      .filter((r) => r.kind === 'requires' && !r.condition && 'mod' in r.target && mods.get(r.target.mod)?.kind === 'translation')
      .map((r) => `${m.id} requires ${'mod' in r.target ? r.target.mod : ''}`)))
    expect(wrong).toEqual([])
  })
  it('campaign guides carry the fields the app reads', () => {
    // Community setups once rode along here without dlc/notes and blanked the Play page of Greenskins.
    const bad = catalog.campaignGuides.filter((g) => !Array.isArray(g.dlc) || !Array.isArray(g.notes) || !Array.isArray(g.entries))
    expect(bad.map((g) => g.character)).toEqual([])
  })

  it('relations point at known mods, never at a collection or the mod itself', () => {
    const bad = catalog.mods.flatMap((m) => m.relations.flatMap((r) => {
      if (!('mod' in r.target)) return []
      const t = mods.get(r.target.mod)
      return !t || t.kind === 'collection' || t.id === m.id ? [`${m.id} ${r.kind} ${r.target.mod}`] : []
    }))
    expect(bad).toEqual([])
  })

  it('templates name current mods and their packs, each pack once', () => {
    const bad: string[] = []
    for (const p of catalog.presets) {
      const packs = p.entries.map((e) => e.pack.toLowerCase())
      for (const [i, e] of p.entries.entries()) {
        if (packs.indexOf(packs[i]) !== i) bad.push(`${p.id}: ${e.pack} twice`)
        if (!e.target || !('mod' in e.target)) continue
        const m = mods.get(e.target.mod)
        if (!m) { bad.push(`${p.id}: unknown mod ${e.target.mod}`); continue }
        if (outdated(m.id)) bad.push(`${p.id}: ${m.id} is ${m.status}`)
        // A mod made only of pick-one packs keeps one entry without an exact pack (the player's choice applies); so does
        // a Workshop mod whose packs the catalog does not know yet (the launch takes what its Workshop folder has).
        const onlyChoices = m.packs.length === 0 || m.packs.every((x) => x.optional || x.exclusiveGroup)
        if (!m.packs.some((x) => x.file.toLowerCase() === packs[i]) && !(onlyChoices && e.pack === m.name)) bad.push(`${p.id}: ${e.pack} is no pack of ${m.id}`)
      }
    }
    expect(bad).toEqual([])
  })

  // "Open the post" once led only to a busy channel, where nobody found the file (a player's report, 2026-12-24).
  it('a file that is only on Discord is linked to its post, not just to the channel', () => {
    const bad = new Set<string>()
    const check = (id: string, pack?: string, from?: 'steam' | 'download', steamId?: string): void => {
      const src = installSourceFor(catalog, index, { key: `mod:${id}`, pack, from, steamId })
      if (src.kind === 'discord' && !/\/channels\/\d+\/\d+\/\d+/.test(src.url)) bad.add(`${id}: ${pack ?? 'the mod'} -> ${src.url}`)
    }
    for (const m of catalog.mods) {
      // Nothing to install where every pack is optional (the overview of the translations forum).
      if (outdated(m.id) || m.packs.every((p) => p.optional && !p.exclusiveGroup)) continue
      check(m.id)
      for (const p of m.packs) check(m.id, p.file, p.from, p.steamId)
    }
    for (const p of catalog.presets) for (const e of p.entries) if (e.target && 'mod' in e.target) check(e.target.mod, e.pack, e.from, e.steamId)
    expect([...bad]).toEqual([])
  })
  it('templates contain everything their mods strictly need and nothing that conflicts', () => {
    const bad: string[] = []
    // Setups players shared are as they played them; only our own templates must be complete.
    for (const p of catalog.presets.filter((x) => x.origin !== 'community')) {
      const keys = baseKeys(p)
      for (const [k, by] of missingDependencies(index, keys, new Set(keys))) bad.push(`${p.id}: ${by} needs ${k}`)
      for (const c of resolveProfile(catalog, index, p, fresh).conflicts) bad.push(`${p.id}: ${c.a} conflicts with ${c.b}`)
    }
    expect(bad).toEqual([])
  })

  it('a choice selected at first replaces nothing in the template and conflicts with nothing', () => {
    const bad: string[] = []
    for (const p of catalog.presets) {
      const s = suggestForProfile(catalog, index, p, fresh, candidates(catalog, index, p, fresh))
      for (const g of [...s.lewd, ...s.general].filter(isPickOne)) {
        const pre = g.pick.find((x) => x.key === g.preselect)
        if (!pre) continue
        if (pre.replaces) bad.push(`${p.id}: ${pre.key} replaces ${pre.replaces.join(', ')}`)
        // Only the choice's own conflicts: a list players shared may hold conflicting mods already (it runs for them).
        if (conflictsIn(index, [...baseKeys(p), pre.key]).some((c) => c.a === pre.key || c.b === pre.key)) bad.push(`${p.id}: ${pre.key} conflicts`)
      }
    }
    expect(bad).toEqual([])
  }, 30_000)
  it('small collections stand apart from the playsets and name current mods', () => {
    expect(catalog.presets.filter((p) => p.kind === 'collection').map((p) => p.id)).toEqual([])
    const bad = (catalog.collections ?? []).flatMap((p) => p.entries.flatMap((e) => (e.target && 'mod' in e.target && !index.mods.has(e.target.mod) ? [`${p.id}: ${e.target.mod}`] : [])))
    expect(bad).toEqual([])
  })
  it('no size of a list with a corruption mod brings Total Warmaidens III along', () => {
    const bad: string[] = []
    for (const s of subjectsOf(catalog, index)) for (const t of tiersFor(catalog, index, s)) {
      if (!t.preset.avoid?.some((a) => 'mod' in a.target && a.target.mod === 'nx-22')) continue
      if (resolveProfile(catalog, index, t.preset, { extras: t.extras, removed: [] }).entries.some((e) => e.key === 'mod:nx-22')) bad.push(`${s.name}: ${t.id}`)
    }
    expect(bad).toEqual([])
  })
  it('what a mod needs only files of has those files, and the mods named for all of it exist', () => {
    const parts = catalog.mods.flatMap((m) => m.relations.filter((r) => r.files?.length).map((r) => ({ m, r })))
    expect(parts.length).toBeGreaterThan(0)
    for (const { m, r } of parts) {
      const target = index.mods.get((r.target as { mod: string }).mod)
      for (const f of r.files!) expect(target?.packs.some((p) => p.file === f), `${m.id}: ${f}`).toBe(true)
      for (const id of r.wholeWith ?? []) expect(index.mods.has(id), `${m.id}: ${id}`).toBe(true)
    }
  })
  it('no size and no list of the catalog\'s own brings a play-as pack for another character (Mod.onlyFor)', () => {
    const bad: string[] = []
    const forOther = (playAs: string[], key: string) => !!wrongCharacter(key.startsWith('mod:') ? index.mods.get(key.slice(4)) : undefined, playAs)
    for (const p of catalog.presets) if (p.origin !== 'community') for (const e of p.entries) if (e.target && forOther(p.playAs, targetKey(e.target))) bad.push(`${p.id}: ${targetKey(e.target)}`)
    for (const s of subjectsOf(catalog, index)) for (const t of tiersFor(catalog, index, s)) {
      for (const e of resolveProfile(catalog, index, t.preset, { extras: t.extras, removed: [] }).entries) if (forOther(t.preset.playAs, e.key)) bad.push(`${s.name} ${t.id}: ${e.key}`)
    }
    expect(bad).toEqual([])
  })
  it('looks by stage name real mods and a character someone plays or meets', () => {
    const bad: string[] = []
    for (const m of catalog.mods) {
      for (const s of m.stageLooks ?? []) {
        for (const id of [...(s.exempt ?? []), ...(s.partly ?? [])]) if (!catalog.mods.some((x) => x.id === id)) bad.push(`${m.id}: ${id} is no mod`)
        const c = s.character.toLowerCase()
        if (!catalog.mods.some((x) => x.kind === 'reskin' && ((x.playAs ?? []).some((p) => p.character.toLowerCase() === c) || x.tags.some((t) => t.toLowerCase() === c)))) bad.push(`${m.id}: no look for ${s.character}`)
      }
    }
    expect(bad).toEqual([])
    expect(catalog.mods.filter((m) => m.stageLooks?.length).length).toBeGreaterThan(0)
  })

  it("every lord in the game's own campaign needs no mod and gets a choice of looks", () => {
    const bad: string[] = []
    for (const s of subjectsOf(catalog, index).filter((x) => x.vanilla)) {
      const p = s.presets.find((x) => x.origin === 'vanilla')!
      if (p.entries.length) bad.push(`${s.name}: the template has mods`)
      if (!p.factions?.length || !p.dlc) bad.push(`${s.name}: no faction or DLC`)
      const steps = stepsFor(s, suggestedFor(catalog, index, p).picks, false, true)
      if (!steps.some((x) => x.kind === 'pick')) bad.push(`${s.name}: no look to choose`)
    }
    expect(bad).toEqual([])
    expect(subjectsOf(catalog, index).some((x) => x.vanilla && x.name === 'Sisters of Twilight')).toBe(true)
  })

  it('the start page groups subjects by how much lewd content their lists bring', () => {
    const depth = Object.fromEntries(subjectsOf(catalog, index).map((s) => [s.name, s.depth]))
    expect([depth.Alarielle, depth['Miao Ying'], depth['Daemons of Slaanesh']]).toEqual(['full', 'full', 'full'])
    expect([depth.Drycha, depth["Lin's Corrupted Ascension"], depth.Imrik]).toEqual(['story', 'story', 'story'])
    expect([depth.Beastmen, depth.Greenskins]).toEqual(['faction', 'faction'])
    expect([depth['Sisters of Twilight'], depth.Shenzoo]).toEqual(['looks', 'none'])
  })

  it('every character and theme has a recommended size, and no size brings a conflict', () => {
    const bad: string[] = []
    for (const s of subjectsOf(catalog, index)) {
      const tiers = tiersFor(catalog, index, s)
      if (!tiers.some((t) => t.recommended)) bad.push(`${s.name}: no recommended size`)
      for (const t of tiers) {
        const r = resolveProfile(catalog, index, t.preset, { extras: t.extras, removed: [] })
        for (const c of r.conflicts) bad.push(`${s.name} ${t.id}: ${c.a} x ${c.b}`)
        // What the setup's community says runs against its point never gets in, not even through a dependency.
        const avoid = new Set((t.preset.avoid ?? []).map((x) => targetKey(x.target)))
        for (const e of r.entries) if (avoid.has(e.key)) bad.push(`${s.name} ${t.id}: ${e.key} is not for this setup`)
        const steps = stepsFor(s, suggestedFor(catalog, index, t.preset, { extras: t.extras, removed: [] }).picks, true)
        if (steps[steps.length - 1].kind !== 'review') bad.push(`${s.name} ${t.id}: no review step`)
      }
    }
    expect(bad).toEqual([])
  }, 60_000) // every size of every character: a few seconds here, longer on a slower build machine
})

describe('an imported list, on no template', () => {
  it('belongs to the character it plays, whatever list it was like', () => {
    const subjects = subjectsOf(catalog, index)
    for (const p of catalog.presets) {
      if (!p.playAs.length) continue
      const s = subjectOf(subjects, { presetId: 'empty', playAs: p.playAs })
      const its = subjects.find((x) => x.presets.includes(p))!
      // A theme's list ("Beastmen") can belong to its first character's own page when there is one.
      expect(s?.key, p.id).toBe(its.kind === 'character' ? its.key : s && s.key !== its.key ? s.key : its.key)
      expect(s, p.id).toBeDefined()
    }
    expect(subjectOf(subjects, { presetId: 'empty' })).toBeUndefined()
  })
})

describe('official lists', () => {
  it("stand above the sizes of their character, without Everything where the official list is bigger", () => {
    for (const s of subjectsOf(catalog, index).filter((x) => x.presets.some((p) => p.official))) {
      const offered = offeredTiers(catalog, index, s)
      expect(offered[0].id).toBe('official')
      expect(offered.some((x) => x.id === 'full' || x.id === 'essentials')).toBe(true)
      expect(offered.filter((x) => x.id === 'everything' && x.size < offered[0].size)).toEqual([])
    }
  })
  it('names every file a player can pick, and its rules point at files the mod has', () => {
    for (const m of catalog.mods.filter((x) => !['superseded', 'abandoned'].includes(x.status ?? ''))) {
      const files = new Set(m.packs.map((p) => p.file))
      for (const p of m.packs) {
        for (const f of [...(p.onlyWith ?? []), ...(p.notWith ?? [])]) expect(files.has(f), `${m.id}: ${p.file} names ${f}`).toBe(true)
        if (p.optional && !p.hidden && asksForFiles(m)) expect(p.label ?? p.note, `${m.id}: ${p.file} has no name`).toBeTruthy()
      }
      // What is picked at first can load together.
      const start = startPick(m, [], [])
      expect(cleanFiles(m, start.files, start.variants), m.id).toEqual(start.files)
    }
  })
})

describe('templates that were taken back', () => {
  it('are in no list, but the playsets on them keep their character', () => {
    const gone = catalog.presets.filter((p) => p.retired)
    expect(gone.length).toBeGreaterThan(0)
    const subjects = subjectsOf(catalog, index)
    expect(subjects.flatMap((s) => s.presets).filter((p) => p.retired)).toEqual([])
    for (const p of gone) {
      expect(p.playAs).toEqual([]) // apps before 1.7.0 would offer it
      expect(templateOf(catalog, p.id)!.playAs).toEqual(p.retiredAs ?? [])
      if (p.retiredAs) expect(subjectOf(subjects, { presetId: p.id })?.characters).toContain(p.retiredAs[0])
    }
  })
  it('every list stands for a character or a theme', () => {
    expect(catalog.presets.filter((p) => !p.retired && !p.playAs.length && !p.theme).map((p) => p.id)).toEqual([])
  })
})

it("Khalida's Corruption takes in no other campaign by itself", () => {
  const s = subjectsOf(catalog, index).find((x) => x.name === "Khalida's corruption")!
  for (const t of offeredTiers(catalog, index, s)) {
    const keys = resolveProfile(catalog, index, t.preset, { extras: t.extras, removed: [] }).entries.map((e) => e.key)
    expect(keys.filter((k) => ['mod:ll-27930', 'mod:ll-42028', 'mod:ll-32374'].includes(k))).toEqual([])
  }
})
