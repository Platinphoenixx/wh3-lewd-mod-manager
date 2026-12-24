import type { Catalog } from '@catalog/schema'
import { targetFor, targetKey, type CatalogIndex } from './match'
import { baseKeys, EMPTY_ID, EMPTY_PRESET, type Profile } from './profile'
import { isOwnKey } from './own'
import { characterNames } from './setups'

/**
 * Mod lists from other launchers, turned into a profile: the template that matches best becomes the
 * base, the rest are switched-on extras (catalog mods) or own mods (packs the catalog does not know).
 */

export interface ImportedMod {
  pack: string
  steamId?: string
  /** The catalog entry the list's own app loads it for (Play with friends: the host's), when that is known. */
  key?: string
}

export interface ImportSource {
  id: string
  /** "CA launcher – current mod list", "WH3 Mod Manager – preset 'X'", a .twmods file name… */
  label: string
  mods: ImportedMod[]
}

const fileOf = (p: string) => p.replace(/^.*[\\/]/, '')
const workshopIdOf = (p: string) => /[\\/]1142710[\\/](\d+)[\\/]/.exec(p)?.[1]

/** A .twmods profile exported by the CA launcher: one `mod_lookup_key://…/<pack>` line per active mod. */
export function parseTwmods(text: string): ImportedMod[] {
  const out: ImportedMod[] = []
  for (const line of text.split(/\r?\n/)) {
    const m = /^mod_lookup_key:\/\/[0-9a-f]+@(.+)$/.exec(line.trim())
    if (!m) continue
    const s = /^steam_workshop:\d+\/(\d+)@\d+\/(.+)$/.exec(m[1])
    out.push(s ? { pack: s[2], steamId: s[1] } : { pack: fileOf(m[1]) })
  }
  return out
}

/** The CA launcher's current list (…/The Creative Assembly/Launcher/20190104-moddata.dat), active mods only. */
export function parseCaModdata(json: string): ImportedMod[] {
  const list = JSON.parse(json) as { packfile?: string; active?: boolean; game?: string; order?: number }[]
  return list
    .filter((m) => m.active && (m.game ?? 'warhammer3') === 'warhammer3' && m.packfile)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
    .map((m) => ({ pack: fileOf(m.packfile!), steamId: workshopIdOf(m.packfile!) }))
}

/**
 * Presets of the WH3 Mod Manager (…/wh3mm/config.json): the current list and every named preset. Up to its version 2.32
 * the lists sit in `gameToCurrentPreset`/`gameToPresets` with full mod records (`isEnabled: true`, Workshop id, path);
 * from 2.33 (`configVersion: 3`) in `games.wh3.currentPreset`/`presets`, and a mod is only `{ name }` – enabled unless
 * it says `isEnabled: false` – so its Workshop id comes from the installed packs (`withWorkshopIds`).
 */
export function parseWh3mm(json: string): ImportSource[] {
  type Mm = { name: string; path?: string; workshopId?: string; isEnabled?: boolean; loadOrder?: number | null }
  type Preset = { name?: string; mods?: Mm[] }
  type Rule = { before: string; after: string; subjectPackName?: string }
  const c = JSON.parse(json) as {
    gameToCurrentPreset?: { wh3?: Preset }; gameToPresets?: { wh3?: Preset[] }
    games?: { wh3?: { currentPreset?: Preset; presets?: Preset[]; loadOrderRules?: Rule[] } }
    alwaysEnabledModNames?: string[]; canDisableAlwaysEnabledMods?: boolean
  }
  const slim = !!c.games?.wh3
  const current = slim ? c.games!.wh3!.currentPreset : c.gameToCurrentPreset?.wh3
  const presets = (slim ? c.games!.wh3!.presets : c.gameToPresets?.wh3) ?? []
  const enabled = (m: Mm) => (slim ? m.isEnabled !== false : !!m.isEnabled)
  // Its array is in no particular order. As it does itself: mods load by name – by character code, so "TLA" comes before "_hv" and "cheat" –,
  // its user's rules move the mod they are about, and one with a `loadOrder` (its place among the mods that are on) goes there.
  const inOrder = (list: Mm[]) => {
    const free = list.filter((m) => m.loadOrder == null).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
    byRules(free, c.games?.wh3?.loadOrderRules ?? [])
    const fixed = list.filter((m) => m.loadOrder != null).sort((a, b) => a.loadOrder! - b.loadOrder!)
    const out: Mm[] = []
    while (free.length || fixed.length) {
      if (fixed.length && (!free.length || fixed[0].loadOrder! <= out.length)) out.push(fixed.shift()!)
      else out.push(free.shift()!)
    }
    return out
  }
  const mods = (p: Preset, always: string[] = []) => {
    const seen = new Set<string>()
    const on = (p.mods ?? []).filter((m) => m?.name && enabled(m) && !seen.has(m.name) && !!seen.add(m.name))
    // Mods set to "always enabled" are on with every preset, whether it names them or not.
    const plus = always.filter((name) => !seen.has(name)).map((name): Mm => ({ name }))
    return inOrder([...on, ...plus]).map((m) => ({ pack: m.name, steamId: m.workshopId || (m.path ? workshopIdOf(m.path) : undefined) }))
  }
  const out: ImportSource[] = []
  if (current) out.push({ id: 'wh3mm:current', label: 'WH3 Mod Manager – current mod list', mods: mods(current) })
  const always = c.canDisableAlwaysEnabledMods ? [] : c.alwaysEnabledModNames ?? []
  for (const [i, p] of presets.entries()) {
    if (!p) continue
    out.push({ id: `wh3mm:${i}`, label: `WH3 Mod Manager – preset “${p.name || i + 1}”`, mods: p.mods?.length ? mods(p, always) : [] })
  }
  return out.filter((s) => s.mods.length)
}

/** Its users' rules ("A loads before B"): the mod a rule is about moves next to the other one when it stands on the wrong side. */
function byRules(list: { name: string }[], rules: { before: string; after: string; subjectPackName?: string }[]): void {
  const at = (name: string) => list.findIndex((m) => m.name.toLowerCase() === name.toLowerCase())
  for (let round = 0; round <= rules.length; round++) {
    let changed = false
    for (const r of rules) {
      if (!r?.before || !r.after) continue
      const [b, a] = [at(r.before), at(r.after)]
      if (b < 0 || a < 0 || b < a) continue
      const movesDown = r.subjectPackName?.toLowerCase() === r.after.toLowerCase()
      const [m] = list.splice(movesDown ? a : b, 1)
      list.splice(movesDown ? at(r.before) + 1 : at(r.after), 0, m)
      changed = true
    }
    if (!changed) return
  }
}

/**
 * The list the WH3 Mod Manager last started the game with (`used_mods.txt` in the game's folder, `my_mods.txt` when it could not write that):
 * exactly what the game got, in its order, also with rules mods bring along. Packs it made itself for that start are left out (`its`: the
 * names its config knows).
 */
export function parseUsedMods(text: string, its?: Set<string>): ImportSource | null {
  const names = [...new Set([...text.matchAll(/^\s*mod\s+"([^"]+)"\s*;/gim)].map((m) => m[1]))].filter((n) => !its || its.has(n.toLowerCase()))
  return names.length ? { id: 'wh3mm:used', label: 'WH3 Mod Manager – last game start', mods: names.map((pack) => ({ pack, steamId: undefined })) } : null
}

/** Every pack name in its config, on or off (lower case). */
export function wh3mmNames(json: string): Set<string> {
  return new Set([...json.matchAll(/"([^"\\/]+\.pack)"/gi)].map((m) => m[1].toLowerCase()))
}

/**
 * Gives a listed pack without Workshop id the id of the installed Workshop item that holds a pack of that name (the WH3
 * Mod Manager's newer lists name packs only), so the profile counts it as that item. A name two items share stays as it is.
 */
export function withWorkshopIds(sources: ImportSource[], installed: { file: string; source: string; steamId?: string }[]): ImportSource[] {
  const ids = new Map<string, Set<string>>()
  for (const p of installed) {
    if (p.source !== 'workshop' || !p.steamId) continue
    const k = p.file.toLowerCase()
    ids.set(k, (ids.get(k) ?? new Set()).add(p.steamId))
  }
  return sources.map((s) => ({
    ...s,
    mods: s.mods.map((m) => {
      const found = m.steamId ? undefined : ids.get(m.pack.toLowerCase())
      return found?.size === 1 ? { ...m, steamId: [...found][0] } : m
    })
  }))
}

/** Profile key for an imported mod: its catalog mod when known, else an own-mod key. */
export function keyForImported(index: CatalogIndex, m: ImportedMod): string {
  // A pack several entries name (a mod and the bundle that carries it) stays with the entry the other app loads it for.
  if (m.key?.startsWith('mod:') && index.mods.has(m.key.slice(4))) return m.key
  const t = targetFor(index, { file: m.pack, source: m.steamId ? 'workshop' : 'data', steamId: m.steamId, path: '', size: 0, mtime: 0 })
  return t ? targetKey(t) : m.steamId ? `steamId:${m.steamId}` : `pack:${m.pack}`
}

/**
 * Everything of a profile that an imported list decides: the list as it was played (its load order, its exact packs; own mods are
 * pinned to their place in it), on no template – it is the player's own list, not a template's with theirs stapled on (a player
 * report, 2026-12-20). The closest template only says whom it plays (`playAs`), unless `loose` (a friend's list) asks for nothing.
 */
export function importPlan(catalog: Catalog, index: CatalogIndex, source: { label: string; mods: ImportedMod[] }, at = new Date().toISOString(), loose = false) {
  const order: string[] = []
  const packs: Record<string, string[]> = {}
  for (const m of source.mods) {
    const k = keyForImported(index, m)
    if (!order.includes(k)) order.push(k)
    if (!isOwnKey(k)) packs[k] = [...(packs[k] ?? []), m.pack]
  }
  const pins: Record<string, string | null> = {}
  order.forEach((k, i) => { if (isOwnKey(k)) pins[k] = order[i + 1] ?? null })
  const near = loose ? undefined : profileFromImport(catalog, index, source.mods)
  const playAs = near?.playAs ?? catalog.presets.find((p) => p.id === near?.presetId)?.playAs
  return { presetId: EMPTY_ID, extras: order, removed: [] as string[], ...(playAs?.length ? { playAs } : {}), pins, imported: { source: source.label, at, order, packs, files: source.mods.map((m) => m.pack) } }
}

/**
 * An imported playset made before imports stood on their own: it was put on the closest template, whose mods the list does not have
 * stood switched off in it, and "Switch all on" or a change by the template's makers would have brought them in. It becomes the
 * list it is: its mods (also template mods the player switched on since) as its own, switched-off ones off, no template.
 */
export function asOwnList<P extends Pick<Profile, 'presetId' | 'extras' | 'removed' | 'off' | 'imported' | 'playAs' | 'templateSeen' | 'templateKept'>>(catalog: Catalog, profile: P): P {
  if (!profile.imported || profile.presetId === EMPTY_ID) return profile
  const preset = catalog.presets.find((p) => p.id === profile.presetId) ?? catalog.collections?.find((p) => p.id === profile.presetId)
  if (!preset) return profile
  const removed = new Set(profile.removed)
  const listed = new Set(profile.imported.order)
  const kept = baseKeys(preset).filter((k) => !removed.has(k))
  const { templateSeen: _seen, templateKept: _kept, ...rest } = profile
  const off = [...(profile.off ?? []), ...profile.removed.filter((k) => listed.has(k))]
  return {
    ...rest, presetId: EMPTY_ID, extras: [...new Set([...kept, ...profile.extras])], removed: [],
    ...(off.length ? { off: [...new Set(off)] } : {}),
    ...(profile.playAs?.length || preset.playAs.length ? { playAs: profile.playAs?.length ? profile.playAs : preset.playAs } : {})
  } as unknown as P
}

/**
 * The profile for an imported list: based on the template that shares the most mods with it
 * (Jaccard similarity), with the template's other mods removed and the rest added as extras.
 * The template shows which mods the list builds on; the character it plays can be another one: a campaign or submod the
 * list adds that makes the player someone the template does not play (a "play as" pack on top of another character's
 * campaign) sets `playAs`, when it names exactly one such character.
 */
export function profileFromImport(catalog: Catalog, index: CatalogIndex, mods: ImportedMod[]): { presetId: string; extras: string[]; removed: string[]; playAs?: string[] } {
  const keys = [...new Set(mods.map((m) => keyForImported(index, m)))]
  const wanted = new Set(keys)
  let best = EMPTY_PRESET // a list that shares no mod with any template builds on nothing
  let bestScore = 0
  for (const p of catalog.presets) {
    const base = new Set(baseKeys(p))
    const shared = [...base].filter((k) => wanted.has(k)).length
    const score = shared / (base.size + wanted.size - shared || 1)
    if (score > bestScore) [best, bestScore] = [p, score]
  }
  // A handful of mods that are in many lists says nothing about whose campaign it is (a small list made by hand).
  if (bestScore < 0.1) best = EMPTY_PRESET
  const base = baseKeys(best)
  const extras = keys.filter((k) => !base.includes(k))
  const canon = characterNames(catalog)
  const own = new Set(best.playAs.flatMap((c) => c.split(/\s*[/,]\s*/)).map(canon))
  const others = new Set(extras.flatMap((k) => {
    const m = k.startsWith('mod:') ? index.mods.get(k.slice(4)) : undefined
    if (!m || (m.kind !== 'campaign' && m.kind !== 'submod')) return []
    return (m.playAs ?? []).flatMap((p) => p.character.split(/\s*[/,]\s*/)).map(canon).filter((c) => !/^(any|all)\b/i.test(c) && !own.has(c))
  }))
  return {
    presetId: best.id, extras, removed: [...new Set(base.filter((k) => !wanted.has(k)))],
    ...(others.size === 1 ? { playAs: [...others] } : {})
  }
}
