import type { InstalledPack } from './api'
import { matchInstalled, type CatalogIndex } from './match'
import { ownKeyOf } from './own'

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
export interface SaveMods { mods: string[][]; also: string[] }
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
  return { mods: all.filter((p) => !needed.has(p.path)).map((p) => p.keys), also: all.filter((p) => needed.has(p.path)).flatMap((p) => p.keys) }
}

export interface SaveFit { added: string[]; gone: string[]; /** 0–1: how much of both lists is the same. */ alike: number }
/** `loaded`: the mods the playset would start with now. */
export function fitOf(save: SaveMods, loaded: Set<string>): SaveFit {
  const has = new Set([...save.mods.flat(), ...save.also])
  const added = [...loaded].filter((k) => !has.has(k)), gone = [...new Set(save.mods.filter((keys) => !keys.some((k) => loaded.has(k))).map((keys) => keys[0]))]
  const both = loaded.size - added.length
  return { added, gone, alike: both + added.length + gone.length ? both / (both + added.length + gone.length) : 0 }
}

/** Below this a save counts as made with other mods. */
const ALIKE = 0.75
/** The playset a save belongs to: the one with most of the same mods; of equals the first (the one used last). */
export function playsetOf(save: SaveMods, playsets: { id: string; loaded: Set<string> }[]): { id: string; fit: SaveFit } | null {
  let best: { id: string; fit: SaveFit } | null = null
  for (const p of playsets) {
    const fit = fitOf(save, p.loaded)
    if (fit.alike >= ALIKE && (!best || fit.alike > best.fit.alike)) best = { id: p.id, fit }
  }
  return best
}

/**
 * Each save's playset. All saves of a campaign belong to one: the playset it was played with from the app (`certain`: campaign → playset), else the
 * one the campaign's newest save that is like one belongs to; mods may have come and gone in the later ones.
 */
export function assignSaves<S extends Pick<SaveGame, 'campaign' | 'at'>>(saves: { save: S; mods: SaveMods }[], playsets: { id: string; loaded: Set<string> }[], certain: Record<string, string> = {}): Map<S, { id: string; fit: SaveFit }> {
  const of = new Map<string, string | null>()
  for (const { save, mods } of [...saves].sort((a, b) => b.save.at - a.save.at)) {
    if (of.get(save.campaign)) continue
    const known = Object.hasOwn(certain, save.campaign) ? certain[save.campaign] : undefined
    of.set(save.campaign, playsets.some((p) => p.id === known) ? known! : playsetOf(mods, playsets)?.id ?? null)
  }
  return new Map(saves.flatMap(({ save, mods }) => {
    const p = playsets.find((x) => x.id === of.get(save.campaign))
    return p ? [[save, { id: p.id, fit: fitOf(mods, p.loaded) }] as const] : []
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
