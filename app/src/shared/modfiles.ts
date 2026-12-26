import type { FileGroup, Mod, PackRef } from '@catalog/schema'
import { targetKey, type CatalogIndex } from './match'
import { wantedPacks } from './install'
import type { Profile } from './profile'

/**
 * The files of a mod the player picks: its optional ones (an extra, a patch, a whole edition next to the main pack) and, with them, the
 * versions of its pick-one groups. `Profile.files` holds the optional files picked for a mod, by their catalog names. A mod without an
 * entry there loads as it always did: its main packs, and whatever else of it is installed.
 */

const low = (s: string) => s.toLowerCase()
const has = (list: Iterable<string>, file: string) => [...list].some((x) => low(x) === low(file))

/** One pick-one group as the choice shows it. */
export interface FileChoice extends FileGroup {
  /** One of them is always loaded; otherwise none is a choice too. */
  required: boolean
  options: PackRef[]
}

/** What there is to pick of a mod. Broken, outdated and doubled files (`hidden`) are left out, except those in `keep` (loaded now). */
export function fileChoices(mod: Mod | undefined, keep: string[] = []): { groups: FileChoice[]; extras: PackRef[] } {
  const packs = mod?.packs ?? []
  const offered = (p: PackRef) => !p.hidden || has(keep, p.file)
  const groups: FileChoice[] = []
  for (const group of new Set(packs.flatMap((p) => (p.exclusiveGroup ? [p.exclusiveGroup] : [])))) {
    const all = packs.filter((p) => p.exclusiveGroup === group)
    const required = all.some((p) => !p.optional)
    const options = all.filter(offered)
    if (options.length < (required ? 2 : 1)) continue
    groups.push({ ...(mod?.fileGroups?.find((g) => g.group === group) ?? { group, label: '' }), required, options })
  }
  return { groups, extras: packs.filter((p) => p.optional && !p.exclusiveGroup && offered(p)) }
}

/** Whether a mod has optional files a player can pick. */
export const hasFileChoices = (mod: Mod | undefined): boolean => !!mod?.packs.some((p) => p.optional && !p.hidden)

/** Whether the app asks when the player adds the mod: it comes in versions, or it is nothing but files to pick from. */
export function asksForFiles(mod: Mod | undefined): boolean {
  if (!hasFileChoices(mod)) return false
  const { groups, extras } = fileChoices(mod)
  return groups.length > 0 || (extras.length > 1 && mod!.packs.every((p) => p.optional))
}

export interface FilePick {
  /** The optional files. */
  files: string[]
  /** The version of each group one of which is always loaded: group → file. */
  variants: Record<string, string>
}

/** What is picked at first: what the app would load anyway, the files their author advises, and of files made one per character the playset's. */
export function startPick(mod: Mod, installed: string[] = [], characters: string[] = []): FilePick {
  const variants: Record<string, string> = {}
  const mine = wantedPacks(mod, undefined, characters) ?? []
  for (const g of fileChoices(mod).groups) {
    if (!g.required) continue
    variants[g.group] = (g.options.find((p) => has(installed, p.file)) ?? g.options.find((p) => has(mine, p.file)) ?? g.options[0]).file
  }
  const loose = mod.packs.every((p) => p.optional)
  const files = mod.packs.filter((p) => p.optional && !p.hidden && (p.recommended || (loose && has(mine, p.file)))).map((p) => p.file)
  return { files: cleanFiles(mod, files, variants), variants }
}

/** Two files of a mod that must not load together: versions of one group, or one says so (`notWith`). */
const apart = (a: PackRef, b: PackRef) =>
  (!!a.exclusiveGroup && a.exclusiveGroup === b.exclusiveGroup) || has(a.notWith ?? [], b.file) || has(b.notWith ?? [], a.file)

/**
 * The picked optional files that can load together, the last one picked first in question: of two that exclude each other the later one
 * stays, and a file goes with the one it only works with. `fixed`: files that load whatever is picked (a pack another mod needs exactly).
 */
export function cleanFiles(mod: Mod, files: string[], variants: Record<string, string> = {}, fixed: string[] = []): string[] {
  const ref = (f: string) => mod.packs.find((p) => low(p.file) === low(f))
  const held = fixed.flatMap((f) => ref(f) ?? [])
  let out: PackRef[] = []
  for (const f of files) {
    const p = ref(f)
    if (!p?.optional || out.includes(p) || held.some((h) => h !== p && apart(h, p))) continue
    out = [...out.filter((x) => !apart(x, p)), p]
  }
  for (let n = -1; n !== out.length;) {
    n = out.length
    out = out.filter((p) => !p.onlyWith || [...out, ...held].some((x) => x !== p && has(p.onlyWith!, x.file)) || Object.values(variants).some((v) => has(p.onlyWith!, v)))
  }
  return mod.packs.filter((p) => out.includes(p)).map((p) => p.file)
}

/** Load order of a mod's own files: patches for one of its files on top, then its extras, then a whole edition, then the main packs. */
const rank = (p: PackRef | undefined) => (!p || !p.optional ? 3 : p.below ? 4 : p.onlyWith ? 0 : p.exclusiveGroup ? 2 : 1)

/** Files of one mod in that order; files the catalog does not know and those of the same rank stay as they are. */
export function inFileOrder<T>(mod: Mod | undefined, items: T[], fileOf: (x: T) => string): T[] {
  const of = (x: T) => rank(mod?.packs.find((p) => low(p.file) === low(fileOf(x))))
  return items.map((x, i) => ({ x, i, r: of(x) })).sort((a, b) => a.r - b.r || a.i - b.i).map((o) => o.x)
}

/** Whether a list names the mod's files, or only the mod itself (many shared lists do for one with versions): then its main packs are the catalog's. */
export const namesFiles = (mod: Mod, base: string[] | undefined): boolean => !!base?.some((f) => /\.pack$/i.test(f) || has(mod.packs.map((p) => p.file), f))

/**
 * Every pack a mod loads with the player's pick, highest first. `base`: the packs its entry has already (a template's or an imported
 * list's, a pack another mod needs): they keep their order, only their optional ones follow the pick; without it the mod's main packs.
 */
export function packsWithPick(mod: Mod, files: string[], variants: Record<string, string> = {}, base?: string[], exact: string[] = []): string[] {
  const ref = (f: string) => mod.packs.find((p) => low(p.file) === low(f))
  if (!namesFiles(mod, base)) base = undefined
  // The main packs a list names are there whatever is picked: a voice pack made for one of them goes with it.
  const picked = cleanFiles(mod, files, variants, [...exact, ...(base ?? []).filter((f) => !ref(f)?.optional)])
  const main = base ?? mod.packs.filter((p) => !p.optional && !p.exclusiveGroup).map((p) => p.file).concat(
    [...new Set(mod.packs.flatMap((p) => (!p.optional && p.exclusiveGroup ? [p.exclusiveGroup] : [])))].map((g) => {
      const all = mod.packs.filter((p) => p.exclusiveGroup === g)
      return (all.find((p) => low(p.file) === low(variants[g] ?? '')) ?? all.find((p) => !p.optional)!).file
    }))
  const kept = main.filter((f) => !ref(f)?.optional || has(picked, f) || has(exact, f))
  const added = picked.filter((f) => !has(kept, f))
  const above = inFileOrder(mod, added.filter((f) => !ref(f)!.below), (f) => f)
  return [...above, ...kept, ...added.filter((f) => ref(f)!.below)]
}

/** Optional files of a mod that stay out although they are installed and nobody picked: one that needs a file that is not there, and of two
 * that exclude each other the later one (TDW's twelve confederations in one file next to the single ones crash the game). */
export function leftOutUnpicked(mod: Mod | undefined, installed: string[]): string[] {
  const here = (mod?.packs ?? []).filter((p) => has(installed, p.file))
  const optional = here.filter((p) => p.optional)
  const out: PackRef[] = []
  for (const p of optional) {
    if (optional.some((q) => q !== p && !out.includes(q) && (has(q.notWith ?? [], p.file) || has(p.notWith ?? [], q.file)) && optional.indexOf(q) < optional.indexOf(p))) out.push(p)
  }
  return optional.filter((p) => out.includes(p) || (p.onlyWith && !here.some((q) => !out.includes(q) && has(p.onlyWith!, q.file)))).map((p) => p.file)
}

/** The mod's files among all packs on this PC. Some are a mod of their own in the catalog too (Hooveric's LOD fix is the Workshop's Improved LOD). */
export function filesHere<T extends { file: string }>(mod: Mod | undefined, packs: T[]): T[] {
  const mine = new Set((mod?.packs ?? []).map((p) => low(p.file)))
  return packs.filter((p) => mine.has(low(p.file)))
}

/** The mod of the playset that loads the very file already, as its own main pack. */
export function fileElsewhere(index: CatalogIndex, mod: Mod, file: string, keys: Iterable<string>): string | undefined {
  for (const k of keys) {
    const other = k.startsWith('mod:') ? index.mods.get(k.slice(4)) : undefined
    if (other && other.id !== mod.id && other.packs.some((p) => !p.optional && !p.exclusiveGroup && low(p.file) === low(file))) return other.name
  }
  return undefined
}

/** Why a file does not go with the playset: the mods in it the catalog says it breaks, or a campaign it is not for. */
export function fileClash(index: CatalogIndex, mod: Mod, file: string, keys: Iterable<string>, characters: string[] = []): { mods: string[]; character?: string } | null {
  const loaded = new Set(keys)
  const mods = mod.relations.filter((r) => r.kind === 'incompatible' && r.whenPack && low(r.whenPack) === low(file) && loaded.has(targetKey(r.target)))
    .flatMap((r) => ('mod' in r.target ? [index.mods.get(r.target.mod)?.name ?? r.target.mod] : []))
  const norm = (s: string) => low(s).replace(/[^a-z]/g, '')
  const character = mod.packs.find((p) => low(p.file) === low(file))?.notFor?.find((c) => characters.some((x) => norm(x) === norm(c)))
  return mods.length || character ? { mods: [...new Set(mods)], ...(character ? { character } : {}) } : null
}

/** Mods a file needs that the playset does not have: they come along with it. */
export function fileNeeds(index: CatalogIndex, mod: Mod, file: string, keys: Iterable<string>): string[] {
  const loaded = new Set(keys)
  return [...new Set(mod.relations.filter((r) => r.kind === 'requires' && r.whenPack && low(r.whenPack) === low(file) && !loaded.has(targetKey(r.target)))
    .flatMap((r) => ('mod' in r.target ? [index.mods.get(r.target.mod)?.name ?? r.target.mod] : [])))]
}

/** The playset with the player's pick for one mod. */
export function withPick<P extends Pick<Profile, 'files' | 'variants'>>(profile: P, key: string, pick: FilePick): P {
  return {
    ...profile, files: { ...profile.files, [key]: pick.files },
    ...(Object.keys(pick.variants).length || profile.variants?.[key] ? { variants: { ...profile.variants, [key]: { ...profile.variants?.[key], ...pick.variants } } } : {})
  }
}
