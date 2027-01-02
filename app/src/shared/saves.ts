import type { InstalledPack } from './api'
import { matchInstalled, type CatalogIndex } from './match'
import { ownKeyOf } from './own'
import type { ResolvedEntry } from './profile'

/**
 * Continue campaign on the start page (mocks/cc1–cc3): each save of the game says which packs it was made with (main/saves.ts), so the app knows
 * the playset it belongs to and what changed since. Mods are compared, not packs: another version of a mod or a repair is no other mod.
 */

export interface SaveGame {
  /** The file's name, as the game wants it to load it. */
  file: string
  /** When it was written (ms). */
  at: number
  turn: number
  /** The faction as the game shows it, in its language. */
  faction: string
  /** What the player called it, or the game: "Auto-save", "Quick Save". Empty when it is only the faction's name. */
  name: string
  /** The leader's portrait, a path in the game's packs. */
  portrait?: string
  /** The same for all saves of one campaign. */
  campaign: string
  /** What was loaded when it was written: the pack and its folder (a Workshop item's number, "data"). `needed`: another of them brings it along. */
  packs: { file: string; folder: string; needed?: true }[]
}

/** The app's own packs (repairs, rules, the script guard) and the game's map are no mods. */
const NO_MOD = /^!*wh3lmm_|^wh3_main_[a-z_]+\.pack$/i

/** `mods`: for each pack the keys it can stand for (a Workshop item counts for every mod that names it). `also`: the keys of packs another one brings along. */
export interface SaveMods { mods: string[][]; also: string[]; /** The names of the packs themselves, lower case. */ files?: Set<string> }
/** A mod's pack without what a rule takes out of it (main/modrules.ts) is that mod. */
const RULED = /^wh3lmm_without_/i
export function modsOfSave(index: CatalogIndex, save: Pick<SaveGame, 'packs'>): SaveMods {
  const needed = new Set<string>()
  const packs = save.packs.map((p) => (RULED.test(p.file) ? { file: p.file.replace(RULED, ''), folder: 'data', needed: true as const } : p)).filter((p) => !NO_MOD.test(p.file) && p.folder !== 'campaigns').map((p): InstalledPack => {
    if (p.needed) needed.add(`${p.folder}/${p.file}`)
    const steamId = /^\d{6,12}$/.test(p.folder) ? p.folder : undefined
    return { file: p.file, source: steamId ? 'workshop' : 'data', ...(steamId ? { steamId } : {}), path: `${p.folder}/${p.file}`, size: 0, mtime: 0 }
  })
  const by = new Map(packs.map((p) => [p.path, [] as string[]]))
  for (const [key, own] of matchInstalled(index, packs).known) for (const p of own) by.get(p.path)?.push(key)
  const all = packs.map((p) => ({ path: p.path, keys: [...by.get(p.path)!, ownKeyOf(p)] }))
  return { mods: all.filter((p) => !needed.has(p.path)).map((p) => p.keys), also: all.filter((p) => needed.has(p.path)).flatMap((p) => p.keys), files: new Set(packs.map((p) => p.file.toLowerCase())) }
}

export interface SaveFit { added: string[]; gone: string[]; /** Of `gone`: mods that are still there, but of which only some files load now. */ part?: string[]; /** 0–1: how much of both lists is the same. */ alike: number }
/** A mod of which others need only some files: the packs that are the rest of it, and whether the playset loads them. */
export type Part = { rest: string[]; on: boolean }
/** A playset as its saves are compared with: the mods it would start with now. `parts`: of which mods only some files may load. */
export interface Loaded { loaded: Set<string>; parts?: Map<string, Part> }
/** The mods of a resolved playset others need only some files of (ATB, whose assets Azazel's Realm needs): with the campaign itself on or off it is another game. `here`: the packs on this PC, lower case. */
export function partsOf(index: CatalogIndex, entries: Pick<ResolvedEntry, 'key' | 'needed' | 'packs'>[], here?: Set<string>): Map<string, Part> {
  return new Map(entries.flatMap((e) => {
    const low = (l: string[]) => l.map((f) => f.toLowerCase())
    const files = low(e.needed?.files ?? [])
    const rest = files.length ? low((index.mods.get(e.key.slice(4))?.packs ?? []).filter((p) => !p.optional && !p.exclusiveGroup).map((p) => p.file)).filter((f) => !files.includes(f)) : []
    return rest.length ? [[e.key, { rest, on: rest.some((f) => (!e.packs || low(e.packs).includes(f)) && (!here || here.has(f))) }] as const] : []
  }))
}

export function fitOf(save: SaveMods, loaded: Set<string>, parts?: Map<string, Part>): SaveFit {
  const has = new Set([...save.mods.flat(), ...save.also])
  const added = [...loaded].filter((k) => !has.has(k)), gone = [...new Set(save.mods.filter((keys) => !keys.some((k) => loaded.has(k))).map((keys) => keys[0]))]
  const both = loaded.size - added.length
  const all = both + added.length + gone.length
  // The mod is in both, but all of it only in one: said, though it is the same playset (of two that differ only in this, the other one is).
  const part: string[] = []
  let differ = 0
  for (const [k, { rest, on }] of parts ?? []) {
    if (!loaded.has(k) || !has.has(k) || !save.files || rest.some((f) => save.files!.has(f)) === on) continue
    ;(on ? added : gone).push(k)
    if (!on) part.push(k)
    differ++
  }
  return { added, gone, ...(part.length ? { part } : {}), alike: all ? both / all - differ / 1000 : 0 }
}

/** Below this a save counts as made with other mods. */
const ALIKE = 0.75
/** The playset a save belongs to: the one with most of the same mods; of equals the first (the one used last). */
export function playsetOf(save: SaveMods, playsets: ({ id: string } & Loaded)[]): { id: string; fit: SaveFit } | null {
  let best: { id: string; fit: SaveFit } | null = null
  for (const p of playsets) {
    const fit = fitOf(save, p.loaded, p.parts)
    if (fit.alike >= ALIKE && (!best || fit.alike > best.fit.alike)) best = { id: p.id, fit }
  }
  return best
}

/**
 * Each save's playset. All saves of a campaign belong to one: the playset it was played with from the app (`certain`: campaign → playset), else the
 * one the campaign's newest save that is like one belongs to; mods may have come and gone in the later ones.
 */
export function assignSaves<S extends Pick<SaveGame, 'campaign' | 'at'>>(saves: { save: S; mods: SaveMods }[], playsets: ({ id: string } & Loaded)[], certain: Record<string, string> = {}): Map<S, { id: string; fit: SaveFit }> {
  const of = new Map<string, string | null>()
  for (const { save, mods } of [...saves].sort((a, b) => b.save.at - a.save.at)) {
    if (of.get(save.campaign)) continue
    const known = Object.hasOwn(certain, save.campaign) ? certain[save.campaign] : undefined
    of.set(save.campaign, playsets.some((p) => p.id === known) ? known! : playsetOf(mods, playsets)?.id ?? null)
  }
  return new Map(saves.flatMap(({ save, mods }) => {
    const p = playsets.find((x) => x.id === of.get(save.campaign))
    return p ? [[save, { id: p.id, fit: fitOf(mods, p.loaded, p.parts) }] as const] : []
  }))
}

/** What "Other saves" lists: the last ones of this campaign, and the newest of each other one. Newest first, those no playset fits at the end. */
export function shownSaves<S extends Pick<SaveGame, 'campaign' | 'at'>>(saves: S[], campaign: string | undefined, usable: (s: S) => boolean = () => true, own = 4, all = 8): S[] {
  const n = new Map<string, number>()
  return [...saves].sort((a, b) => b.at - a.at).filter((s) => {
    const k = (n.get(s.campaign) ?? 0) + 1
    n.set(s.campaign, k)
    return k <= (s.campaign === campaign ? own : 1)
  }).sort((a, b) => Number(usable(b)) - Number(usable(a))).slice(0, all)
}
