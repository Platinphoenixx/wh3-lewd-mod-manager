import type { Catalog, Mod, ModTarget, Preset, PresetEntry, Relation } from '@catalog/schema'
import { parseTargetKey, targetKey, type CatalogIndex } from './match'
import { endsOf, listedFiles } from './apart'
import { isOwnKey } from './own'
import { missingPacks, wantedPacks } from './install'
import { namesFiles, packsWithPick } from './modfiles'
import { say } from './text'
import { playsetCharacters, sameCharacter } from './onlyfor'
import type { FriendLink, HostLink } from './friends'

/** A user's profile: a community preset as base, plus switched-on extras and switched-off base entries. */
export interface Profile {
  id: string
  name: string
  presetId: string
  /** targetKeys of optional mods the user switched on. */
  extras: string[]
  /** targetKeys of base entries the user switched off (they stay in the load order view, switched off). */
  removed: string[]
  /** Added mods (extras, own mods) the player switched off in the load order: kept in the profile, not loaded or installed. */
  off?: string[]
  /**
   * Mods the player switched off although a loaded mod needs them ("Switch off anyway": the catalog can be wrong – a
   * translation, a patch, a mod that no longer needs it). They are not pulled back in as a requirement, not installed and
   * not loaded; a template mod among them is in `removed` too, an added one in `off`.
   */
  forcedOff?: string[]
  /**
   * Mods the player took out of the playset, not only off: the load order no longer lists them, only "Put back…" does. A template mod
   * among them is in `removed` too, one that loaded mods still need in `forcedOff`; one that is in the list again anyway counts no more.
   */
  takenOut?: string[]
  /** Positions the user chose for own mods: own key → key of the entry it sits above (null = bottom). */
  pins?: Record<string, string | null>
  /** Mods the player dragged to another place in the load order: key → key of the entry it sits above (null = bottom);
   * applied on top of the recommended order, template entries included (`applyMoves` in moves.ts). */
  moved?: Record<string, string | null>
  /** Pick-one pack variants the player chose: entry key → exclusiveGroup → pack file (default: first installed). */
  variants?: Record<string, Record<string, string>>
  /**
   * The optional files the player picked for a mod (modfiles.ts): entry key → their catalog names. Exactly these load with its main
   * packs, and what is not installed of them is fetched; a mod without an entry loads whatever of it is installed.
   */
  files?: Record<string, string[]>
  /**
   * Mods that are only here because others need some of their files, and of which the player wants only those loaded (Azazel's Realm
   * needs Kerberos' assets, not ATB's campaign): entry keys. It holds while nothing loaded needs more of the mod (`neededFiles`).
   */
  filesOnly?: string[]
  /** Suggestions the player turned down ("None of these"); they are not offered again. */
  declined?: string[]
  /** Outdated mods the app replaced by the current one (replaced.ts). `there`: the new one was in the playset already. */
  replaced?: { from: string; to: string; there?: boolean }[]
  /** Community fixes the profile uses: mod id → fix id (Mod.fixes). */
  fixes?: Record<string, string>
  /**
   * A list imported from another launcher, kept as it was played: its load order (entry keys, highest priority first) and
   * the exact packs per entry. Nothing is added to it on its own; a mod the player adds later is placed by the catalog's rules.
   * `files`: every pack one by one, since those of one mod can stand apart (apart.ts; not in lists imported before 1.3.5).
   */
  imported?: { source: string; at: string; order: string[]; packs: Record<string, string[]>; files?: string[] }
  /**
   * The character an imported list plays when it is not its template's: the list has a "play as" mod for another character
   * that the template does not (MrDustV's pack that plays Miao Ying in Alarielle's ATB). Sharing the list uses it.
   */
  playAs?: string[]
  /** The player chose whom the playset plays ("Plays as" in the header of a playset of their own): `playAs` is their word, not a guess. */
  playAsChosen?: boolean
  /** Rule ids of points the player keeps as they are (Check tab). */
  keptPoints?: string[]
  /**
   * Changes the playset's makers made (Preset.authorChanges): the day of the newest one the player has decided on – taken
   * over, or kept their list (`templateKept`, the entries as they were). Without it the profile's creation day counts.
   */
  templateSeen?: string
  templateKept?: { date: string; entries: PresetEntry[] }
  /** Rules that take something out of its mods (shared/modrules.ts): what the player said about them, by id. */
  ruleChoice?: Record<string, boolean>
  /** Rule ids the player flagged as wrong → the day it was sent. */
  flagged?: Record<string, string>
  /** Play with friends: a playset taken over from a friend's code; it follows theirs (its list is `imported`, kept locked). */
  friend?: FriendLink
  /** Play with friends: this playset is shared by a code; every change goes to it. */
  hosting?: HostLink
  createdAt: string
  updatedAt: string
}

/** The "template" of a playset that starts empty: nothing in it, for no character. Not in the catalog. */
export const EMPTY_ID = 'empty'
export const EMPTY_PRESET: Preset = { id: EMPTY_ID, name: 'Empty playset', playAs: [], phase: 'any', origin: 'guide', source: { type: 'derived' }, entries: [] }

/** What a profile (or a vote) builds on: a template or shared setup, a small collection, or nothing. */
export function templateOf(catalog: Catalog, id: string): Preset | undefined {
  const p = id === EMPTY_ID ? EMPTY_PRESET : catalog.presets.find((x) => x.id === id) ?? catalog.collections?.find((x) => x.id === id)
  // A template that was taken back stands for no character in the catalog (apps before 1.7.0 offer it otherwise); the playsets on it still play theirs.
  if (!p?.retiredAs?.length) return p
  let as = playedAs.get(p)
  if (!as) playedAs.set(p, as = { ...p, playAs: p.retiredAs })
  return as
}
const playedAs = new WeakMap<Preset, Preset>()

/** A playset for no character – started empty or from a small collection: the player adds mods, nothing is suggested for a lord. */
export const isLoose = (p: Pick<Preset, 'id' | 'kind'>): boolean => p.id === EMPTY_ID || p.kind === 'collection'

/** A new empty playset; the name gets a number when the player has one called so already. */
export function emptyProfile(name: string, taken: string[], at = new Date().toISOString()): Profile {
  let n = name
  for (let i = 2; taken.includes(n); i++) n = `${name} ${i}`
  return { id: crypto.randomUUID(), name: n, presetId: EMPTY_ID, extras: [], removed: [], createdAt: at, updatedAt: at }
}

export type CandidateGroup = 'recommended' | 'character' | 'translation' | 'other' | 'general'
const GROUP_RANK: Record<CandidateGroup, number> = { recommended: 0, character: 1, translation: 2, other: 3, general: 4 }

export interface Candidate {
  key: string
  mod?: Mod
  name: string
  group: CandidateGroup
  /** Why it is offered: relation notes / "Extends X" / "For Alarielle". */
  reasons: string[]
  /** Profile mods this one conflicts with. */
  conflicts: string[]
  /** Profile mods this one is an alternative to (same exclusiveGroup: pick one). */
  alternativeTo: string[]
  /** Dependencies that would be added automatically. */
  addsDependencies: string[]
  /** Mods of the list it needs more of than the list loads (ATB's campaign where only its files are there): it would bring that in. */
  needsWhole: string[]
  /** Outdated/abandoned; only switched-on mods can have this (such mods are not offered). */
  superseded: boolean
}

export interface ResolvedEntry {
  key: string
  name: string
  /** 'base' = from the preset, 'extra' = switched on, 'dependency' = pulled in by an extra. */
  origin: 'base' | 'extra' | 'dependency'
  pack?: string
  /** Every pack the template lists for this mod (e.g. Azazel's Realm's main pack and its overwrite); all are loaded. */
  packs?: string[]
  steamId?: string
  from?: 'steam' | 'download'
  requiredBy?: string
  /**
   * Packs this entry must load as named: one a mod in the profile needs exactly (`Relation.pack`: dd_bst needs Community
   * Beastmen's full version). Another installed version of the same pick-one group does not stand in for it.
   */
  exact?: string[]
  /** The player picked the mod's files (`Profile.files`): of these no other version stands in when one is not installed. */
  picked?: string[]
  /** The list the playset comes from names the mod's files (not only the mod): its versions are not the player's to choose. */
  fixed?: boolean
  /** `packs` is all of the mod the list loads (an imported list, kept as it was played): nothing else of it is missing. */
  asListed?: boolean
  /** Others need only these files of it; `whole`: loaded mods that need all of it, or build on it. */
  needed?: NeededFiles
  /** Only those files load (`Profile.filesOnly`). */
  only?: boolean
  /** Set by the install step: the download packs of the mod still missing (all are fetched in one go). */
  need?: string[]
}

/** Of a mod others need only some files of: those files, who needs them (`by`), and the loaded mods all of it has to be there for (`whole`). */
export interface NeededFiles { files: string[]; by: string[]; whole: string[] }

export interface ResolvedProfile {
  entries: ResolvedEntry[]
  conflicts: { a: string; b: string; note?: string }[]
  /**
   * Incompatibilities between mods a tested template contains together: the community played them
   * together, so the catalog's rule only applies in a special case (a variant, a faction, old versions).
   */
  notes: { a: string; b: string; note?: string }[]
}

const OPTIONAL_KINDS: Relation['kind'][] = ['recommends', 'optional']

export function nameOf(catalog: Catalog, index: CatalogIndex, key: string): string {
  const t = parseTargetKey(key)
  if ('mod' in t) return index.mods.get(t.mod)?.name ?? t.mod
  if ('external' in t) return catalog.external.find((e) => e.id === t.external)?.name ?? t.external
  if ('steamId' in t) return `Steam ${t.steamId}`
  return t.pack
}

/** Target keys of the preset's entries (entries without a known target fall back to their pack). */
export function baseKeys(preset: Preset): string[] {
  return preset.entries.map((e) => targetKey(e.target ?? (e.steamId ? { steamId: e.steamId } : { pack: e.pack })))
}

function relationsOf(index: CatalogIndex, key: string): Relation[] {
  const t = parseTargetKey(key)
  return 'mod' in t ? index.mods.get(t.mod)?.relations ?? [] : []
}

/**
 * The packs an entry loads, for requirements tied to one pack (`whenPack`): the template's packs when it names them,
 * else what the install step fetches (needed packs, the profile's characters' version of a pick-one group).
 */
export type PacksOf = (key: string) => string[] | undefined
export function defaultPacksOf(index: CatalogIndex, characters: string[] = [], known: Map<string, string[]> = new Map()): PacksOf {
  return (key) => {
    if (known.has(key)) return known.get(key)
    const t = parseTargetKey(key)
    const mod = 'mod' in t ? index.mods.get(t.mod) : undefined
    if (!mod) return undefined
    const need = missingPacks(mod, undefined, []).map((p) => p.file)
    return need.length ? need : wantedPacks(mod, undefined, characters) ?? []
  }
}

/** Whether mods of the list need only some files of `key` (`Relation.files`), and which ones are there for all of it. Null when nobody says so. */
export function neededFiles(index: CatalogIndex, loaded: string[], key: string, packsOf?: PacksOf): NeededFiles | null {
  const files: string[] = [], by: string[] = [], whole: string[] = []
  for (const k of loaded) {
    if (k === key) continue
    for (const r of relationsOf(index, k)) {
      if (targetKey(r.target) !== key) continue
      // A translation of it only has texts: nothing breaks without what they belong to.
      if (r.kind === 'extends') { if (index.mods.get(k.slice(4))?.kind !== 'translation') whole.push(k); continue }
      if (r.kind !== 'requires' || (r.condition && !(r.whenPack && packsOf?.(k)?.some((p) => p.toLowerCase() === r.whenPack!.toLowerCase())))) continue
      if (!r.files?.length) { whole.push(k); continue }
      by.push(k)
      files.push(...r.files)
      whole.push(...(r.wholeWith ?? []).map((id) => `mod:${id}`).filter((x) => loaded.includes(x)))
    }
  }
  return files.length ? { files: [...new Set(files)], by: [...new Set(by)], whole: [...new Set(whole)] } : null
}

/** Whom the playset plays of those all of a mod is for, though others need only some of its files: its own campaign's, or `wholeFor`. */
export function wholePlayed(index: CatalogIndex, loaded: string[], key: string, played: string[]): string | undefined {
  const mod = key.startsWith('mod:') ? index.mods.get(key.slice(4)) : undefined
  const plays = [...(mod?.playAs ?? []).map((p) => p.character), ...loaded.flatMap((k) => relationsOf(index, k).filter((r) => r.kind === 'requires' && targetKey(r.target) === key).flatMap((r) => r.wholeFor ?? []))]
  return played.find((c) => plays.some((p) => sameCharacter(p, c)))
}

/** Whether these packs are only what others use of a mod – its first needed pack, the mod itself, is not among them (Kerberos' assets in Miao Ying's lists). */
export function onlyPart(index: CatalogIndex, key: string, packs: string[] | undefined): boolean {
  const main = (key.startsWith('mod:') ? index.mods.get(key.slice(4))?.packs : undefined)?.filter((p) => !p.optional && !p.exclusiveGroup).map((p) => p.file.toLowerCase()) ?? []
  const got = packs?.map((p) => p.toLowerCase()) ?? []
  return main.length > 1 && got.length > 0 && !got.includes(main[0])
}

/** All dependencies (transitively) of the given keys that are not in `have`. */
export function missingDependencies(index: CatalogIndex, keys: string[], have: Set<string>, packsOf?: PacksOf): Map<string, string> {
  const added = new Map<string, string>() // dependency key -> required by key
  const queue = [...keys]
  // A mod that replaces the required one does its job (Soil's merged pack for Soil's Corrupted Units).
  const replaced = (dk: string) => [...have, ...keys, ...added.keys()]
    .some((k) => relationsOf(index, k).some((r) => r.kind === 'supersedes' && targetKey(r.target) === dk))
  while (queue.length) {
    const k = queue.shift()!
    for (const r of relationsOf(index, k)) {
      if (r.kind !== 'requires') continue
      // A condition the app can read is a pack of the mod itself; other conditions stay with the player.
      if (r.condition && !(r.whenPack && packsOf?.(k)?.some((p) => p.toLowerCase() === r.whenPack!.toLowerCase()))) continue
      const dk = targetKey(r.target)
      if (have.has(dk) || added.has(dk) || replaced(dk)) continue
      added.set(dk, k)
      queue.push(dk)
    }
  }
  return added
}

/**
 * The profile as it is loaded: added mods switched off in the load order (`off`) left out. Template mods switched off
 * are in `removed` already.
 */
export function activeProfile<P extends Pick<Profile, 'extras' | 'removed' | 'off' | 'forcedOff'>>(profile: P): P {
  const off = new Set(profile.off ?? [])
  return off.size ? { ...profile, extras: profile.extras.filter((k) => !off.has(k)) } : profile
}

/** The profile with everything switched on: what the load order view lists, the switched-off mods in their places. */
export function everythingOn<P extends Pick<Profile, 'extras' | 'removed' | 'off' | 'forcedOff' | 'takenOut'>>(profile: P): P {
  const out = new Set(profile.takenOut ?? [])
  return { ...profile, removed: profile.removed.filter((k) => out.has(k)), off: [], forcedOff: (profile.forcedOff ?? []).filter((k) => out.has(k)) }
}

/** Taken out of the playset: gone from the load order, too. `anyway`: loaded mods need it and stay (it is not pulled back in). */
export function takeModsOut<P extends Pick<Profile, 'extras' | 'removed' | 'off' | 'forcedOff' | 'takenOut' | 'variants' | 'files' | 'filesOnly'>>(profile: P, base: Set<string>, keys: string[], anyway = false): P {
  const gone = new Set(keys)
  const without = (l: string[] | undefined) => (l ?? []).filter((k) => !gone.has(k))
  // A playset that started empty is put together by adding and removing: there only what stays out against a need is remembered.
  const noted = keys.filter((k) => anyway || base.has(k) || (base.size > 0 && profile.extras.includes(k)))
  const forcedOff = [...without(profile.forcedOff), ...(anyway ? keys : [])]
  const takenOut = [...without(profile.takenOut), ...noted]
  return {
    ...profile,
    extras: without(profile.extras),
    removed: [...without(profile.removed), ...keys.filter((k) => base.has(k))],
    ...(profile.off ? { off: without(profile.off) } : {}),
    ...(forcedOff.length || profile.forcedOff ? { forcedOff } : {}),
    ...(takenOut.length || profile.takenOut ? { takenOut } : {}),
    // The version chosen for an added mod goes with it; a template mod's is there again when it is put back.
    ...(profile.variants ? { variants: Object.fromEntries(Object.entries(profile.variants).filter(([k]) => !gone.has(k) || base.has(k))) } : {}),
    ...(profile.files ? { files: Object.fromEntries(Object.entries(profile.files).filter(([k]) => !gone.has(k) || base.has(k))) } : {}),
    ...(profile.filesOnly ? { filesOnly: without(profile.filesOnly) } : {})
  }
}

/**
 * Mods switched on or put back (`keys`) with what they need of the mods that are off or out (`off`): a template mod is not pulled in
 * as a requirement, so it would be missing without a word. What the player keeps off against a need (`forcedOff`) stays off and is named.
 */
export function withNeeds(index: CatalogIndex, keys: string[], loaded: string[], off: string[], forcedOff: string[] | undefined, packsOf?: PacksOf): string[] {
  const needs = missingDependencies(index, keys, new Set([...loaded, ...keys, ...(forcedOff ?? []).filter((k) => !keys.includes(k))]), packsOf)
  return [...keys, ...[...needs.keys()].filter((k) => off.includes(k))]
}

/** Back in the playset and switched on: a template mod in its place, any other as an added one. */
export function putModsBack<P extends Pick<Profile, 'extras' | 'removed' | 'off' | 'forcedOff' | 'takenOut'>>(profile: P, base: Set<string>, keys: string[]): P {
  const back = new Set(keys)
  const without = (l: string[] | undefined) => (l ?? []).filter((k) => !back.has(k))
  const added = keys.filter((k) => !base.has(k) && !profile.extras.includes(k))
  return {
    ...profile, extras: [...profile.extras, ...added], removed: without(profile.removed), takenOut: without(profile.takenOut),
    ...(profile.off ? { off: without(profile.off) } : {}), ...(profile.forcedOff ? { forcedOff: without(profile.forcedOff) } : {})
  }
}

/** Switched off or on in the load order: a template mod goes to `removed`, an added one to `off`; `anyway` keeps a mod
 * off that loaded mods need (`forcedOff`). Switching on undoes all three. */
export function switched<P extends Pick<Profile, 'extras' | 'removed' | 'off' | 'forcedOff' | 'takenOut'>>(profile: P, base: Set<string>, keys: string[], on: boolean, anyway = false): P {
  const put = (list: string[] | undefined, k: string, yes: boolean) => (yes ? (list ?? []).includes(k) ? list ?? [] : [...(list ?? []), k] : (list ?? []).filter((x) => x !== k))
  let { removed, off, forcedOff, extras } = profile
  for (const k of keys) {
    if (base.has(k)) {
      removed = put(removed, k, !on)
      if (!on) extras = extras.filter((x) => x !== k) // added a second time by an older version: off is off
    } else if (extras.includes(k)) off = put(off, k, !on)
    else if (on && profile.takenOut?.includes(k)) extras = [...extras, k] // taken out although others need it: back as an added one
    if (on || anyway) forcedOff = put(forcedOff, k, !on)
  }
  return { ...profile, extras, removed, off, ...(forcedOff?.length || profile.forcedOff ? { forcedOff } : {}), ...(profile.takenOut ? { takenOut: profile.takenOut.filter((k) => !keys.includes(k)) } : {}) }
}

/**
 * The mods the player switched off anyway that a loaded mod still needs, each with the loaded mods that need it directly.
 * A mod switched off anyway that nothing loaded needs any more is just off.
 */
export function neededButOff(index: CatalogIndex, loaded: string[], forcedOff: string[] | undefined, packsOf?: PacksOf): Map<string, string[]> {
  const out = new Map<string, string[]>()
  if (!forcedOff?.length) return out
  const have = new Set(loaded)
  for (const k of loaded) {
    for (const d of missingDependencies(index, [k], have, packsOf).keys()) {
      if (forcedOff.includes(d)) out.set(d, [...(out.get(d) ?? []), k])
    }
  }
  return out
}

/**
 * What else has to go when `key` is switched off: the loaded mods that need it, and the mods that need those (strict
 * requirements, the same the profile builder follows). `loaded` is the load order as it is now.
 */
export function dependentsOf(index: CatalogIndex, loaded: string[], key: string, packsOf?: PacksOf): string[] {
  const gone = new Set([key])
  for (let grew = true; grew;) {
    grew = false
    const have = new Set(loaded.filter((k) => !gone.has(k)))
    for (const k of have) {
      const needs = missingDependencies(index, [k], have, packsOf)
      if ([...needs.keys()].some((d) => gone.has(d))) { gone.add(k); grew = true }
    }
  }
  gone.delete(key)
  return loaded.filter((k) => gone.has(k))
}

/** Incompatibility pairs inside a set of keys (declared on either side). */
export function conflictsIn(index: CatalogIndex, keys: string[], packsOf?: PacksOf): ResolvedProfile['conflicts'] {
  const set = new Set(keys)
  const out: ResolvedProfile['conflicts'] = []
  const seen = new Set<string>()
  for (const k of keys) {
    for (const r of relationsOf(index, k)) {
      // Rules with a condition ('only when playing as Miao') are not a general conflict, unless the condition is one of
      // the mod's own packs and that pack is loaded (Beauty and Beasts with the full Community Beastmen).
      if (r.kind !== 'incompatible') continue
      if (r.condition && !(r.whenPack && packsOf?.(k)?.some((p) => p.toLowerCase() === r.whenPack!.toLowerCase()))) continue
      const other = targetKey(r.target)
      const pair = [k, other].sort().join('|')
      if (set.has(other) && !seen.has(pair)) {
        seen.add(pair)
        out.push({ a: k, b: other, note: r.note })
      }
    }
  }
  return out
}

function isSuperseded(index: CatalogIndex, key: string): boolean {
  const t = parseTargetKey(key)
  return 'mod' in t && ['superseded', 'abandoned'].includes(index.mods.get(t.mod)?.status ?? '')
}

/**
 * Everything the user could add to a profile, grouped by how closely it relates to it.
 * Translations are offered only when they translate something in the profile.
 */
export function candidates(catalog: Catalog, index: CatalogIndex, preset: Preset, profile: Pick<Profile, 'extras' | 'removed' | 'imported' | 'variants' | 'files'> & Partial<Pick<Profile, 'playAs' | 'playAsChosen' | 'filesOnly'>>): Candidate[] {
  const removed = new Set(profile.removed)
  const chosen = [...baseKeys(preset).filter((k) => !removed.has(k)), ...profile.extras]
  // What the extras pull in is part of the profile too (a conflict with SFO counts when a switched-on patch needs SFO).
  const known = new Map<string, string[]>()
  preset.entries.forEach((e, i) => { const k = baseKeys(preset)[i]; known.set(k, [...(known.get(k) ?? []), e.pack]) })
  // The version the player chose for an added mod is the one it loads (resolveProfile does the same).
  for (const k of profile.extras) if (!known.has(k) && profile.variants?.[k]) known.set(k, Object.values(profile.variants[k]))
  // An imported list loads exactly the packs it names of each mod.
  for (const [k, files] of Object.entries(profile.imported?.packs ?? {})) if (!known.has(k) && files.length) known.set(k, files)
  const fromPreset = new Set(baseKeys(preset))
  for (const [k, files] of Object.entries(profile.files ?? {})) {
    const mod = k.startsWith('mod:') ? index.mods.get(k.slice(4)) : undefined
    if (mod) known.set(k, packsWithPick(mod, files, profile.variants?.[k], fromPreset.has(k) ? known.get(k) : undefined))
  }
  const packsOf = defaultPacksOf(index, preset.playAs, known)
  // A relation that holds for one version of a mod ("with the full version") counts while the list loads that version.
  const loads = (key: string, pack?: string) => !pack || !!packsOf(key)?.some((p) => p.toLowerCase() === pack.toLowerCase())
  // (An imported list pulls nothing in: what its mods miss is not part of it, so nothing is offered as an add-on of that.)
  const asPlayed = new Set(profile.imported?.order ?? [])
  const current = [...chosen, ...missingDependencies(index, chosen.filter((k) => !asPlayed.has(k)), new Set(chosen), packsOf).keys()]
  // A pack a mod needs by name loads too (resolveProfile does the same): next to those the list itself or the player names of the
  // mod (Readman's CCC and ATB's campaign), else instead of the version it would take. What an imported list names stays as played.
  const needsPack = (keys: Iterable<string>, packsIn: PacksOf) => {
    const out = new Map<string, string[]>()
    for (const k of keys) for (const r of relationsOf(index, k)) {
      const t = targetKey(r.target)
      if (r.kind !== 'requires' || !r.pack || r.condition || (asPlayed.has(t) && !index.mods.get(k.slice(4))?.story)) continue
      const have = out.get(t) ?? packsIn(t) ?? []
      const same = (f: string) => f.toLowerCase() === r.pack!.toLowerCase()
      if (have.some(same)) continue
      const packs = (t.startsWith('mod:') ? index.mods.get(t.slice(4))?.packs : undefined) ?? []
      const main = packs.some((p) => (p.optional || !p.exclusiveGroup) && same(p.file)) ? packs.filter((p) => !p.optional && !p.exclusiveGroup).map((p) => p.file) : []
      out.set(t, [...new Set([...(fromPreset.has(t) || profile.files?.[t] ? have : main), r.pack])])
    }
    return out
  }
  for (const [k, packs] of needsPack(current, packsOf)) known.set(k, packs)
  // Only the files others need of it, where the player wants that (resolveProfile does the same).
  const only = new Set((profile.filesOnly ?? []).filter((k) => {
    const need = current.includes(k) && !chosen.includes(k) ? neededFiles(index, current, k, packsOf) : null
    if (!need || need.whole.length) return false
    known.set(k, need.files)
    return true
  }))
  const inProfile = new Set(current)
  const found = new Map<string, Candidate>()

  // Alternatives: options that share an exclusiveGroup on the same mod ("pick one of these versions").
  const groupMembers = new Map<string, string[]>()
  for (const k of current) {
    for (const r of relationsOf(index, k)) {
      if (!r.exclusiveGroup) continue
      const g = `${k}#${r.exclusiveGroup}`
      groupMembers.set(g, [...(groupMembers.get(g) ?? []), targetKey(r.target)])
    }
  }
  const alternativesOf = (key: string) =>
    [...groupMembers.values()].filter((ms) => ms.includes(key)).flat().filter((m) => m !== key && inProfile.has(m))

  // Packs the profile already loads: a mod whose own packs are all among them (a LoversLab page bundling two
  // Workshop items, say) adds nothing.
  const loaded = new Set([
    ...preset.entries.filter((e) => !removed.has(baseKeys({ ...preset, entries: [e] })[0])).map((e) => e.pack.toLowerCase()),
    ...profile.extras.flatMap((k) => (k.startsWith('mod:') ? index.mods.get(k.slice(4))?.packs ?? [] : []).map((p) => p.file.toLowerCase()))
  ])
  const alreadyLoaded = (mod?: Mod) => {
    const needed = (mod?.packs ?? []).filter((p) => !p.optional && !p.exclusiveGroup)
    return needed.length > 0 && needed.every((p) => loaded.has(p.file.toLowerCase()))
  }

  const add = (key: string, group: CandidateGroup, reason: string) => {
    if (inProfile.has(key) || isSuperseded(index, key)) return
    const t = parseTargetKey(key)
    if ('steamId' in t || 'pack' in t) return // unknown to the catalog, nothing to show
    const mod = 'mod' in t ? index.mods.get(t.mod) : undefined
    if (alreadyLoaded(mod)) return
    if (mod?.kind === 'translation') group = 'translation'
    const c = found.get(key)
    if (c) {
      if (GROUP_RANK[group] < GROUP_RANK[c.group]) c.group = group
      if (reason && !c.reasons.includes(reason)) c.reasons.push(reason)
      return
    }
    found.set(key, {
      key, mod, name: nameOf(catalog, index, key), group, reasons: reason ? [reason] : [],
      conflicts: [], alternativeTo: [], addsDependencies: [], needsWhole: [], superseded: false
    })
  }

  // A mod the list loads only part of (Katarin's lists take the framework pack of Lazy's Miao Ying progression, not its story)
  // is no mod of the list for what builds on it or what it recommends: its add-ons are for those who play it. The first needed
  // pack is the mod itself, the others are what it uses (main + assets).
  const partly = (k: string) => onlyPart(index, k, packsOf(k))
  // The mods some mod of the list needs only files of: who needs one of them without a word about files needs all of it.
  const inFiles = new Set(current.flatMap((k) => relationsOf(index, k).filter((r) => r.files?.length).map((r) => targetKey(r.target))))
  // Nor is a mod that is only here because others need some of its files (Azazel's Realm needs Kerberos' assets, and ATB comes along
  // whole): nobody added it, and the playset plays nobody its story is for.
  const needing = (k: string) => current.flatMap((x) => relationsOf(index, x).filter((r) => r.kind === 'requires' && !r.condition && targetKey(r.target) === k))
  const played = playsetCharacters(index, preset, profile, chosen)
  const forFiles = (k: string) => {
    if (chosen.includes(k)) return false
    const needs = needing(k)
    if (!needs.length || needs.some((r) => !r.files?.length)) return false
    return !wholePlayed(index, current, k, played)
  }
  const aside = (k: string) => partly(k) || forFiles(k)
  // 1. What the profile's mods recommend, and what extends them (submods, patches, translations).
  for (const k of current) {
    if (aside(k)) continue
    const from = nameOf(catalog, index, k)
    for (const r of relationsOf(index, k)) {
      if (OPTIONAL_KINDS.includes(r.kind) && loads(k, r.whenPack)) add(targetKey(r.target), 'recommended', `${r.kind === 'optional' ? 'Optional for' : 'Recommended by'} ${from}${r.note ? `: ${r.note}` : ''}`)
    }
  }
  // What the community behind a setup recommends with it, and what runs against its point (shown with the reason).
  for (const x of preset.recommends ?? []) add(targetKey(x.target), 'recommended', `Recommended for this setup${x.note ? `: ${x.note}` : ''}`)
  for (const x of preset.avoid ?? []) add(targetKey(x.target), 'other', say('Not for this setup: {note}', { note: x.note ?? '' }))
  // What builds on a general mod of the list (MIXER: Lustria Rises, Grudgebringers, Immortal Empires Expanded …) belongs to that mod's
  // world, not to the list's: every Miao Ying size took nine overhauls in since MIXER came into the corruption lists (Xaendrael, 2026-12-28).
  const general = (k: string) => (k.startsWith('mod:') ? index.mods.get(k.slice(4))?.tags?.includes('general') : false)
  for (const m of catalog.mods) {
    for (const r of m.relations) {
      if (r.kind === 'extends' && inProfile.has(targetKey(r.target)) && !general(targetKey(r.target)) && !aside(targetKey(r.target)) && loads(targetKey(r.target), r.pack)) {
        add(`mod:${m.id}`, 'recommended', `Extends ${nameOf(catalog, index, targetKey(r.target))}`)
      }
      // An add-on that needs a profile mod is built on it too (Community Beastmen slaves for Marks of the Wild), unless
      // what it needs is only a framework or shared assets many unrelated mods use, or it is a campaign of its own.
      const base = r.kind === 'requires' && 'mod' in r.target ? index.mods.get(r.target.mod) : undefined
      if (base && inProfile.has(`mod:${base.id}`) && !aside(`mod:${base.id}`) && !['framework', 'utility', 'assets'].includes(base.kind) && !general(`mod:${base.id}`) &&
          !['campaign', 'progression'].includes(m.kind) && !r.condition && loads(`mod:${base.id}`, r.pack)) {
        add(`mod:${m.id}`, 'recommended', `Extends ${base.name}`)
      }
    }
  }
  // 2. Mods for the preset's characters.
  const chars = preset.playAs.map((c) => c.toLowerCase())
  for (const m of catalog.mods) {
    const hit = m.playAs?.find((p) => chars.some((c) => p.character.toLowerCase().includes(c.split(' ')[0])))
    if (hit) add(`mod:${m.id}`, 'character', say('For {name}', { name: hit.character }))
  }
  // 3. The rest of the catalog (no translations of things that are not in the profile, no collections);
  //    normal gameplay/UI mods (tag "general") in their own group.
  //    A playset of no character is put together by hand: there a translation can be found before its mod is in it.
  for (const m of catalog.mods) {
    if ((m.kind === 'translation' && !isLoose(preset)) || m.kind === 'collection') continue
    add(`mod:${m.id}`, m.tags.includes('general') ? 'general' : 'other', '')
  }
  const list = [...found.values()]
  // A clash the list has already is no candidate's doing, also when the candidate changes the version of a mod in it.
  const clash = (p: { a: string; b: string }) => [p.a, p.b].sort().join('|')
  const before = new Set(conflictsIn(index, current, packsOf).map(clash))
  for (const c of list) {
    c.alternativeTo = alternativesOf(c.key)
    c.addsDependencies = [...missingDependencies(index, [c.key], inProfile, packsOf).keys()]
    c.needsWhole = [...new Set([c.key, ...c.addsDependencies].flatMap((k) => relationsOf(index, k)).flatMap((r) => {
      const t = targetKey(r.target)
      if (r.kind !== 'requires' || r.condition || !inProfile.has(t)) return []
      return (only.has(t) || forFiles(t) || (inFiles.has(t) && partly(t)) ? !r.files?.length : !!r.pack && !loads(t, r.pack)) ? [t] : []
    }))]
    // What it brings along counts too: a submod that pulls in SFO conflicts with what SFO conflicts with.
    // So does the version it needs (the Community Beastmen Slaanesh version needs the full pack, which does not go with Vassal Dilemmas).
    const named = needsPack([c.key, ...c.addsDependencies], packsOf)
    const brings = new Set([c.key, ...c.addsDependencies, ...named.keys()])
    c.conflicts = [...new Set(conflictsIn(index, [...new Set([...current, ...brings])], (k) => named.get(k) ?? packsOf(k))
      .filter((p) => brings.has(p.a) !== brings.has(p.b) && !before.has(clash(p)))
      .map((p) => (brings.has(p.a) ? p.b : p.a)))]
  }
  return list.sort((a, b) => GROUP_RANK[a.group] - GROUP_RANK[b.group] || a.name.localeCompare(b.name))
}

/**
 * Added mods are placed one after another, each by its own rules, so a rule of one can still be broken by where another
 * went (Generic Framework must beat ATB and lose to the Lin translation, both added). Moves added mods until every
 * load-order rule between two entries holds, whichever of the two declares it, and every add-on beats what it builds on;
 * template entries keep their tested order.
 * Each step takes the move that breaks the fewest rules; it stops when nothing improves (rules that contradict each other).
 */
function keepOrderRules(index: CatalogIndex, entries: ResolvedEntry[], endAt: (keys: string[], i: number) => number): void {
  const pairs: [string, string][] = [] // [must come first (wins), must come later]
  const present = new Set(entries.map((e) => e.key))
  for (const e of entries) {
    const m = e.key.startsWith('mod:') ? index.mods.get(e.key.slice(4)) : undefined
    for (const t of m?.loadOrder?.above ?? []) if (present.has(targetKey(t))) pairs.push([e.key, targetKey(t)])
    for (const t of m?.loadOrder?.below ?? []) if (present.has(targetKey(t))) pairs.push([targetKey(t), e.key])
  }
  // A submod, patch or translation beats what it builds on (the Slaanesh UI theme over Unique Faction UI), unless a
  // load-order rule between the two says otherwise (Readman's UUU versions below CCC, as he plays them) or the add-on
  // has to lose to something by its own rule (the Selector Submod below the reskin packs it switches).
  const ruled = new Set(pairs.flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]))
  for (const e of entries) {
    const m = e.key.startsWith('mod:') ? index.mods.get(e.key.slice(4)) : undefined
    if (!m || !['submod', 'patch', 'translation'].includes(m.kind) || m.loadOrder?.below?.length) continue
    for (const r of m.relations) {
      const t = targetKey(r.target)
      if (['extends', 'requires'].includes(r.kind) && !r.condition && present.has(t) && !ruled.has(`${e.key}|${t}`)) pairs.push([e.key, t])
    }
  }
  const movable = new Set(entries.filter((e) => e.origin !== 'base').map((e) => e.key))
  const rules = pairs.filter(([a, b]) => a !== b && (movable.has(a) || movable.has(b)))
  if (!rules.length) return
  const broken = (list: ResolvedEntry[]) => {
    const keys = list.map((e) => e.key)
    const at = new Map(keys.map((k, i) => [k, i]))
    return rules.filter(([a, b]) => at.get(a)! > at.get(b)! || (movable.has(b) && at.get(b)! < endAt(keys, at.get(a)!)))
  }
  const moved = (list: ResolvedEntry[], key: string, beside: string, before: boolean) => {
    const e = list.find((x) => x.key === key)!
    const rest = list.filter((x) => x.key !== key)
    const i = rest.findIndex((x) => x.key === beside)
    rest.splice(before ? i : endAt(rest.map((x) => x.key), i), 0, e)
    return rest
  }
  let now = [...entries]
  for (let step = 0, bad = broken(now); bad.length && step < entries.length * 4; step++) {
    const tries: ResolvedEntry[][] = []
    for (const [a, b] of bad) {
      if (movable.has(a)) tries.push(moved(now, a, b, true))
      if (movable.has(b)) tries.push(moved(now, b, a, false))
    }
    const best = tries.map((t) => ({ t, n: broken(t).length })).sort((x, y) => x.n - y.n)[0]
    if (!best || best.n >= bad.length) break
    now = best.t
    bad = broken(now)
  }
  entries.splice(0, entries.length, ...now)
}

/**
 * The final mod list of a profile in load order (first = highest priority).
 * Base entries keep the preset's tested order. Extras are placed by their load-order rules, otherwise
 * right above the profile mod they extend or relate to, otherwise reskins on top and the rest at the bottom.
 */
export function resolveProfile(catalog: Catalog, index: CatalogIndex, preset: Preset, profile: Pick<Profile, 'extras' | 'removed' | 'imported' | 'variants' | 'files' | 'forcedOff'> & Partial<Pick<Profile, 'filesOnly'>>): ResolvedProfile {
  const removed = new Set(profile.removed)
  const entries: ResolvedEntry[] = []
  preset.entries.forEach((e, i) => {
    const key = baseKeys(preset)[i]
    if (removed.has(key)) return
    const known = entries.find((x) => x.key === key)
    if (known) {
      // A second pack of the same mod in the template: it belongs to that entry and is loaded with it.
      if (!known.packs?.some((p) => p.toLowerCase() === e.pack.toLowerCase())) known.packs = [...(known.packs ?? []), e.pack]
      return
    }
    entries.push({ key, name: nameOf(catalog, index, key), origin: 'base', pack: e.pack, packs: [e.pack], steamId: e.steamId, from: e.from })
  })

  const have = new Set(entries.map((e) => e.key))
  // The player's own mods are placed later from their pack contents (placeOwnMods).
  const allExtras = profile.extras.filter((k) => !have.has(k) && !isOwnKey(k))
  // An imported list stays as it was played: its mods in its order with its packs, and nothing pulled in on their account
  // (the Check tab says what the catalog misses). Only what the player adds later is placed and completed as usual.
  const listed = new Map((profile.imported?.order ?? []).map((k, i) => [k, i]))
  for (const k of allExtras) if (listed.has(k)) entries.push({ key: k, name: nameOf(catalog, index, k), origin: 'extra' })
  if (listed.size) {
    entries.sort((a, b) => (listed.get(a.key) ?? Infinity) - (listed.get(b.key) ?? Infinity))
    for (const e of entries) {
      const packs = profile.imported?.packs[e.key]
      if (packs?.length) { e.pack = packs[0]; e.packs = packs; e.asListed = true }
    }
  }
  const extras = allExtras.filter((k) => !listed.has(k))
  const tellsStory = (k: string) => k.startsWith('mod:') && !!index.mods.get(k.slice(4))?.story
  // The files the player picked of a mod: known before its requirements, since a file can bring one of its own.
  const pickOf = (key: string, base?: string[], exact?: string[]): string[] | undefined => {
    const files = profile.files?.[key]
    const mod = files && key.startsWith('mod:') ? index.mods.get(key.slice(4)) : undefined
    // Names the catalog no longer has (an author renamed them) are no pick: the mod loads as if none were made.
    if (files?.length && !files.some((f) => mod?.packs.some((p) => p.file.toLowerCase() === f.toLowerCase()))) return undefined
    return mod && packsWithPick(mod, files!, profile.variants?.[key], base, exact)
  }
  // A mod's row stands where its first pack does. With that one left out it is where the next one stands in the list (Azazel's Realm far
  // below its "Play as Azazel" file): otherwise the rest of the mod would load above mods that have to win over it.
  const files = listedFiles(preset, profile).map((f) => f.toLowerCase())
  const placeOf = (packs: string[] | undefined) => Math.min(...(packs ?? []).map((p) => files.indexOf(p.toLowerCase())).filter((i) => i >= 0))
  for (const e of [...entries]) {
    const packs = profile.files?.[e.key] && pickOf(e.key, e.packs)
    const now = packs ? placeOf(packs) : Infinity
    if (now === Infinity || now <= placeOf(e.packs)) continue
    entries.splice(entries.indexOf(e), 1)
    const next = entries.findIndex((x) => { const at = placeOf(profile.files?.[x.key] ? pickOf(x.key, x.packs) : x.packs); return at !== Infinity && at > now })
    entries.splice(next < 0 ? entries.length : next, 0, e)
  }
  // What the player switched off anyway counts as there: it is not pulled back in, nor what only it needs.
  const there = new Set([...entries.map((e) => e.key), ...extras, ...(profile.forcedOff ?? [])])
  // A file picked for a mod of the list brings what that file needs (the list itself is not completed on its own account).
  const brought = new Map<string, string>()
  for (const e of entries) {
    const packs = profile.files?.[e.key] && pickOf(e.key, e.packs)
    for (const r of packs ? relationsOf(index, e.key) : []) {
      const file = r.kind === 'requires' ? r.whenPack?.toLowerCase() : undefined
      if (!file || !packs!.some((p) => p.toLowerCase() === file) || e.packs?.some((p) => p.toLowerCase() === file)) continue
      const dk = targetKey(r.target)
      if (!there.has(dk) && ![...there].some((k) => relationsOf(index, k).some((x) => x.kind === 'supersedes' && targetKey(x.target) === dk))) brought.set(dk, e.key)
    }
  }
  const deps = missingDependencies(index, [...extras, ...brought.keys()], new Set([...there, ...brought.keys()]), defaultPacksOf(index, preset.playAs, new Map([
    ...entries.map((e) => [e.key, pickOf(e.key, e.packs) ?? e.packs ?? []] as const),
    ...Object.keys(profile.files ?? {}).filter((k) => !have.has(k)).flatMap((k) => { const packs = pickOf(k); return packs ? [[k, packs] as const] : [] })
  ])))
  for (const [k, by] of brought) deps.set(k, by)
  const toPlace: ResolvedEntry[] = [
    ...extras.map((k) => ({ key: k, name: nameOf(catalog, index, k), origin: 'extra' as const })),
    ...[...deps].map(([k, by]) => ({ key: k, name: nameOf(catalog, index, k), origin: 'dependency' as const, requiredBy: nameOf(catalog, index, by) }))
  ]

  // Below a mod means below all its packs, also one that loads further down (apart.ts).
  const ends = listed.size ? new Map<string, string>() : endsOf(baseKeys(preset), removed)
  const endAt = (keys: string[], i: number) => Math.max(i, keys.indexOf(ends.get(keys[i]) ?? '')) + 1
  for (const e of toPlace) {
    const t = parseTargetKey(e.key)
    const mod = 'mod' in t ? index.mods.get(t.mod) : undefined
    const keysNow = entries.map((x) => x.key)
    const above = (mod?.loadOrder?.above ?? []).map(targetKey).map((k) => keysNow.indexOf(k)).filter((i) => i >= 0)
    const below = (mod?.loadOrder?.below ?? []).map(targetKey).map((k) => keysNow.indexOf(k)).filter((i) => i >= 0)
    const related = (mod?.relations ?? [])
      .filter((r) => ['extends', 'requires'].includes(r.kind))
      .map((r) => keysNow.indexOf(targetKey(r.target)))
      .filter((i) => i >= 0)
    let pos: number
    if (above.length) pos = Math.min(...above) // directly above the highest-priority mod it must beat
    else if (below.length) pos = Math.max(...below.map((i) => endAt(keysNow, i)))
    else if (related.length && (mod?.kind === 'translation' || mod?.kind === 'patch' || mod?.kind === 'submod')) pos = Math.min(...related)
    else if (e.origin === 'dependency') pos = entries.length // dependencies go low so dependants win
    // A look the player picked has to beat the template's mods that change the same models (its own reskins, asset
    // packs): reskins go on top, as players place them.
    // An army's look goes below the character looks the player picked: a look of the lord (the Sisters of Twilight) must
    // beat the army reskin that changes the lord too.
    else if (mod?.kind === 'reskin' && !related.length && mod.factionLook?.length) {
      const look = (x: ResolvedEntry) => { const m = x.origin !== 'base' && x.key.startsWith('mod:') ? index.mods.get(x.key.slice(4)) : undefined; return m?.kind === 'reskin' && !m.factionLook?.length }
      pos = entries.findIndex((x) => !look(x))
      if (pos < 0) pos = entries.length
    }
    else if (mod?.kind === 'reskin' && !related.length) pos = 0
    else pos = related.length ? Math.min(...related) : entries.length
    entries.splice(pos, 0, e)
  }
  if (!listed.size) keepOrderRules(index, entries, endAt)
  // (An imported list keeps its order, but a play-as patch has to win over the campaign where the list was not played with both: a patch the
  // player added, or a campaign that only comes along now.)
  const without = (x: ResolvedEntry) => relationsOf(index, x.key).some((r) => r.kind === 'requires' && r.pack && !r.condition &&
    entries.some((d) => d.key === targetKey(r.target) && !(listed.has(d.key) && d.packs?.some((f) => f.toLowerCase() === r.pack!.toLowerCase()))))
  if (listed.size) for (const e of entries.filter((x) => tellsStory(x.key) && (!listed.has(x.key) || without(x)))) {
    const over = (index.mods.get(e.key.slice(4))!.loadOrder?.above ?? []).map((t) => entries.findIndex((x) => x.key === targetKey(t))).filter((i) => i >= 0)
    const at = entries.indexOf(e)
    if (over.length && Math.min(...over) < at) entries.splice(Math.min(...over), 0, ...entries.splice(at, 1))
  }
  // A requirement can name the pack it needs of a mod with versions; an entry that does not fix its pack takes that one.
  for (const e of entries) {
    for (const r of relationsOf(index, e.key)) {
      if (r.kind !== 'requires' || !r.pack || r.condition) continue
      const dep = entries.find((x) => x.key === targetKey(r.target))
      // What an imported list names of a mod stays as played – unless it has a patch that plays all of its campaign, which does not
      // start without it (also one the list came with: nobody played it that way).
      const told = tellsStory(e.key)
      if (!dep || (listed.has(dep.key) && !told)) continue
      if (!dep.exact?.some((x) => x.toLowerCase() === r.pack!.toLowerCase())) dep.exact = [...(dep.exact ?? []), r.pack]
      // A template entry keeps its packs and gets the needed one too; of an added mod with versions just that version loads.
      // (A listed mod the player took out comes back as a whole mod, without the packs the list names.)
      if (dep.origin === 'base' || (listed.has(dep.key) && dep.packs)) {
        if (dep.packs?.some((x) => x.toLowerCase() === r.pack!.toLowerCase())) continue
        // The campaign itself stands above its files, as in every list that was played with it, and is what the row names.
        dep.packs = told ? [r.pack, ...(dep.packs ?? [])] : [...(dep.packs ?? []), r.pack]
        const ref = told ? index.mods.get(dep.key.slice(4))?.packs.find((p) => p.file.toLowerCase() === r.pack!.toLowerCase()) : undefined
        if (ref) Object.assign(dep, { pack: ref.file, steamId: ref.steamId, from: ref.from })
      }
      // With an optional edition or one of the main packs, the mod's other main packs stay (Slaanesh Expanded's visuals need Total
      // Warmaidens' Original Females Edition, which takes its models from the resource packs; CCC names ATB's campaign pack, which
      // needs ATB's assets).
      else {
        const t = parseTargetKey(dep.key)
        const packs = 'mod' in t ? index.mods.get(t.mod)?.packs ?? [] : []
        // (All of the mod loads anyway, with what the player has of its optional files.)
        if (told && !dep.packs && packs.some((p) => !p.optional && !p.exclusiveGroup && p.file.toLowerCase() === r.pack!.toLowerCase())) continue
        const main = packs.some((p) => (p.optional || !p.exclusiveGroup) && p.file.toLowerCase() === r.pack!.toLowerCase()) ? packs.filter((p) => !p.optional && !p.exclusiveGroup).map((p) => p.file) : []
        dep.packs = [...new Map([...main, r.pack].map((p) => [p.toLowerCase(), p])).values()]
        dep.pack = dep.packs[0]
      }
    }
  }
  // A version the player chose for an added mod (Community Beastmen's Light version) is the one it needs and loads, even
  // when another version is installed (its Steam full version): the install step fetches it, the launch takes exactly it.
  for (const e of entries) {
    const chosen = profile.variants?.[e.key]
    const mod = e.origin !== 'base' && !listed.has(e.key) && chosen && e.key.startsWith('mod:') ? index.mods.get(e.key.slice(4)) : undefined
    if (!mod || !chosen || e.pack) continue
    const groups = new Set<string>()
    const packs = mod.packs.filter((p) => !p.optional).flatMap((p) => {
      if (!p.exclusiveGroup) return [p.file]
      if (groups.has(p.exclusiveGroup)) return []
      groups.add(p.exclusiveGroup)
      const want = chosen[p.exclusiveGroup]
      return [mod.packs.some((x) => x.exclusiveGroup === p.exclusiveGroup && x.file === want) ? want : p.file]
    })
    if (packs.length) { e.pack = packs[0]; e.packs = packs }
  }
  // The player's pick of its optional files goes on top of what the entry has.
  for (const e of entries) {
    const mod = e.key.startsWith('mod:') ? index.mods.get(e.key.slice(4)) : undefined
    if (!mod) continue
    if ((e.origin === 'base' || listed.has(e.key)) && namesFiles(mod, e.packs)) e.fixed = true
    const packs = pickOf(e.key, e.packs, e.exact)
    if (!packs) continue
    const optional = (f: string) => !!mod.packs.find((p) => p.file.toLowerCase() === f.toLowerCase())?.optional
    e.packs = packs
    e.pack = packs.find((f) => !optional(f)) ?? packs[0]
    e.picked = packs.filter((f) => (optional(f) ? profile.files![e.key].some((x) => x.toLowerCase() === f.toLowerCase()) : !e.fixed && Object.values(profile.variants?.[e.key] ?? {}).includes(f)))
  }
  // Of a mod that is here only for some of its files just those, when the player wants it so and nothing loaded needs more of it.
  const keys = entries.map((e) => e.key)
  const inPart = new Set(keys.flatMap((k) => relationsOf(index, k).filter((r) => r.files?.length).map((r) => targetKey(r.target))))
  for (const e of entries) {
    const need = inPart.has(e.key) ? neededFiles(index, keys, e.key, (k) => entries.find((x) => x.key === k)?.packs) : null
    if (!need) continue
    e.needed = need
    if (e.origin !== 'dependency' || need.whole.length || !profile.filesOnly?.includes(e.key)) continue
    const ref = index.mods.get(e.key.slice(4))?.packs.find((p) => p.file.toLowerCase() === need.files[0].toLowerCase())
    Object.assign(e, { only: true, asListed: true, packs: need.files, pack: need.files[0], exact: need.files, steamId: ref?.steamId, from: ref?.from })
    delete e.picked
  }
  const loaded = new Map(entries.map((e) => [e.key, e.packs ?? (e.pack ? [e.pack] : undefined)]))
  const all = conflictsIn(index, entries.map((e) => e.key), (k) => loaded.get(k) ?? defaultPacksOf(index, preset.playAs)(k))
  const testedTogether = preset.origin === 'tested' ? new Set(entries.filter((e) => e.origin === 'base').map((e) => e.key)) : new Set<string>()
  const together = (c: { a: string; b: string }) => testedTogether.has(c.a) && testedTogether.has(c.b)
  return { entries, conflicts: all.filter((c) => !together(c)), notes: all.filter(together) }
}

/**
 * A small collection put into a playset: its mods as added ones – those another of its mods needs come along by
 * themselves –, switched on, in the versions the collection names (a pick-one pack). Mods the playset has stay as they are.
 */
export function withCollection(index: CatalogIndex, preset: Preset, profile: Profile, collection: Preset): Profile {
  const keys = [...new Set(baseKeys(collection))]
  let roots = keys
  for (const k of keys) {
    const others = roots.filter((x) => x !== k)
    if (missingDependencies(index, others, new Set(others)).has(k)) roots = others
  }
  const base = new Set(baseKeys(preset))
  const had = new Set([...base].filter((k) => !profile.removed.includes(k)).concat(profile.extras))
  const variants = { ...profile.variants }
  collection.entries.forEach((e, i) => {
    const key = baseKeys(collection)[i]
    const mod = key.startsWith('mod:') ? index.mods.get(key.slice(4)) : undefined
    const group = mod?.packs.find((p) => p.file.toLowerCase() === e.pack.toLowerCase())?.exclusiveGroup
    if (group && !had.has(key) && !variants[key]?.[group]) variants[key] = { ...variants[key], [group]: e.pack }
  })
  return {
    ...profile,
    extras: [...profile.extras, ...roots.filter((k) => !base.has(k) && !profile.extras.includes(k))],
    removed: profile.removed.filter((k) => !keys.includes(k)),
    ...(profile.off ? { off: profile.off.filter((k) => !keys.includes(k)) } : {}),
    ...(profile.forcedOff ? { forcedOff: profile.forcedOff.filter((k) => !keys.includes(k)) } : {}),
    ...(profile.takenOut ? { takenOut: profile.takenOut.filter((k) => !keys.includes(k)) } : {}),
    ...(Object.keys(variants).length ? { variants } : {}),
    updatedAt: new Date().toISOString()
  }
}

/** What a collection would do to a playset: how many of its mods are new, how many it has, and conflicts it would bring. */
export function collectionFit(catalog: Catalog, index: CatalogIndex, preset: Preset, profile: Profile, collection: Preset): { adds: number; has: number; conflicts: string[] } {
  const before = resolveProfile(catalog, index, preset, activeProfile(profile))
  const after = resolveProfile(catalog, index, preset, activeProfile(withCollection(index, preset, profile, collection)))
  const now = new Set(before.entries.map((e) => e.key))
  const pair = (c: { a: string; b: string }) => [c.a, c.b].sort().join('|')
  const known = new Set([...before.conflicts, ...before.notes].map(pair))
  const keys = new Set(baseKeys(collection))
  return {
    adds: after.entries.filter((e) => !now.has(e.key)).length,
    has: [...keys].filter((k) => now.has(k)).length,
    conflicts: [...new Set(after.conflicts.filter((c) => !known.has(pair(c))).map((c) => nameOf(catalog, index, now.has(c.a) ? c.a : c.b)))]
  }
}
