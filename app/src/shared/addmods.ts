import type { Catalog, Mod } from '@catalog/schema'
import { parseTargetKey, targetKey, type CatalogIndex } from './match'
import { missingDependencies, nameOf, type Candidate, type ResolvedEntry } from './profile'
import { goneNeeds, unobtainable } from './gone'
import { isHeldBack } from './suggest'
import { notSuggested } from './install'
import { wrongCharacter } from './onlyfor'

/**
 * The "Add mods" step of a playset that started empty (mocks/ep1, ep2): what a pasted link names, what came along with
 * each added mod, and what is made for the mods in it.
 */

/** A pasted mod page: Steam Workshop (also a bare id), LoversLab or Nexus Mods. Null for a typed name. */
export function linkIn(text: string): { steam?: string; ll?: string; nexus?: string } | null {
  const q = text.trim()
  const steam = /steamcommunity\.com\/(?:sharedfiles|workshop)\/filedetails\/?\?(?:.*&)?id=(\d+)/i.exec(q)?.[1] ?? (/^\d{8,12}$/.test(q) ? q : undefined)
  const ll = /loverslab\.com\/files\/file\/(\d+)/i.exec(q)?.[1]
  const nexus = /nexusmods\.com\/(?:games\/)?[^/]+\/mods\/(\d+)/i.exec(q)?.[1]
  return steam ? { steam } : ll ? { ll } : nexus ? { nexus } : null
}

/** The catalog mods a link names (translations included: they are added like any other mod). */
export function modsOfLink(catalog: Catalog, link: { steam?: string; ll?: string; nexus?: string }): Mod[] {
  return catalog.mods.filter((m) => m.kind !== 'collection' && (
    (!!link.steam && (!!m.sources.steam?.some((s) => s.id === link.steam) || m.packs.some((p) => p.steamId === link.steam)))
    || (!!link.ll && m.sources.loverslab?.fileId === link.ll) || (!!link.nexus && m.sources.nexus?.modId === link.nexus)))
}

/** Added mods with what came along because of each: a requirement several need stands with the first of them. */
export function cameAlong(index: CatalogIndex, entries: ResolvedEntry[]): Map<string, ResolvedEntry[]> {
  const left = new Map(entries.filter((e) => e.origin === 'dependency').map((e) => [e.key, e]))
  const out = new Map<string, ResolvedEntry[]>()
  for (const e of entries) {
    if (e.origin === 'dependency') continue
    // Every requirement the mod brings, found on its own; only those of the list count.
    const mine = [...missingDependencies(index, [e.key], new Set([e.key]), (k) => entries.find((x) => x.key === k)?.packs).keys()]
      .flatMap((k) => { const d = left.get(k); left.delete(k); return d ? [d] : [] })
    if (mine.length) out.set(e.key, mine)
  }
  return out
}

/** The mods of the list a mod is made for (it extends or needs them), frameworks and tools last resort. */
export function madeFor(catalog: Catalog, index: CatalogIndex, mod: Mod | undefined, keys: Set<string>): string[] {
  const of = (kinds: string[]) => (mod?.relations ?? []).filter((r) => kinds.includes(r.kind) && keys.has(targetKey(r.target))).map((r) => targetKey(r.target))
  const tool = (k: string) => { const t = parseTargetKey(k); return 'mod' in t ? ['framework', 'utility', 'assets'].includes(index.mods.get(t.mod)?.kind ?? '') : true }
  const all = [...new Set([...of(['extends']), ...of(['requires'])])]
  const direct = all.filter((k) => !tool(k))
  return (direct.length ? direct : all).map((k) => nameOf(catalog, index, k))
}

/** What a translation, patch or submod is made for that the list does not have (adding it alone would do nothing). */
export function lacksBase(index: CatalogIndex, mod: Mod | undefined, keys: Set<string>): string[] {
  if (!mod || !['translation', 'patch', 'submod'].includes(mod.kind)) return []
  const of = [...new Set(mod.relations.filter((r) => r.kind === 'extends' && !r.condition).map((r) => targetKey(r.target)))]
  return of.some((k) => keys.has(k)) ? [] : of.filter((k) => { const t = parseTargetKey(k); return 'mod' in t && index.mods.has(t.mod) })
}

/** Why a mod is not offered here: the game does not start with it, or nobody can get it (or what it needs). */
export function notUsable(index: CatalogIndex, mod?: Mod): 'stops' | 'gone' | null {
  if (!mod) return null
  if (mod.stopsGame && !mod.repair) return 'stops'
  return unobtainable(mod) || goneNeeds(index, mod).length ? 'gone' : null
}

/**
 * Translations, patches and add-ons made for the mods of the list: those for a mod the player added first, translations
 * on top, then by name. Nothing that conflicts, replaces one in the list, does not start or waits for a game update.
 */
export function madeForThese(catalog: Catalog, index: CatalogIndex, options: Candidate[], entries: ResolvedEntry[], characters: string[] = []): { c: Candidate; for: string[] }[] {
  const keys = new Set(entries.map((e) => e.key))
  const added = new Set(entries.filter((e) => e.origin !== 'dependency').map((e) => e.key))
  const major = (catalog.gameUpdates ?? []).map((u) => u.date.slice(0, 10)).sort().pop() ?? ''
  const rank = (c: Candidate) => (madeFor(catalog, index, c.mod, added).length ? 0 : 2) + (c.mod?.kind === 'translation' ? 0 : 1)
  return options
    .filter((c) => c.mod && !notSuggested(c.mod) && !wrongCharacter(c.mod, characters) && !c.conflicts.length && !c.alternativeTo.length && !c.superseded && !notUsable(index, c.mod) && !isHeldBack(c.mod, major))
    .map((c) => ({ c, for: madeFor(catalog, index, c.mod, keys) }))
    .filter((x) => x.for.length > 0 && (x.c.group === 'recommended' || x.c.group === 'translation'))
    .sort((a, b) => rank(a.c) - rank(b.c) || a.c.name.localeCompare(b.c.name))
}
