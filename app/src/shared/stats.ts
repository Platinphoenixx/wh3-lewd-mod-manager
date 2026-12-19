import type { Catalog, CatalogStats, Preset } from '@catalog/schema'
import type { InstalledPack, Settings } from './api'
import { matchInstalled, parseTargetKey, type CatalogIndex } from './match'
import { resolveProfile } from './profile'
import { subjectsOf, tiersFor, type Subject } from './setups'

/**
 * Anonymous statistics (mocks/stats1–7, relay/stats.js): on unless the player turned them off. Fair share: who does not
 * share them does not see what they show either (players without a crash, players of a setup, broken downloads, the
 * app in numbers).
 */
export const statsOn = (s?: Settings | null): boolean => s?.stats !== false

/** The catalog mods among entry keys ("mod:ll-1"). */
const modIds = (keys: string[]) => keys.map(parseTargetKey).flatMap((t) => (t && 'mod' in t ? [t.mod] : []))

/** A session counts from an hour on, quit normally (exit code 0), got to the main menu and no mod failed in it. */
export const PLAYED_MS = 60 * 60 * 1000

/** What a clean session played: its catalog mods, the Play sizes and shared setups every mod of which was in it. */
export function playedFrom(catalog: Catalog, index: CatalogIndex, keys: string[], subjects = subjectsOf(catalog, index)): { mods: string[]; tiers: string[]; setups: string[] } {
  const mods = [...new Set(keys.map(parseTargetKey).flatMap((t) => (t && 'mod' in t && index.mods.has(t.mod) ? [t.mod] : [])))].sort()
  const have = new Set(mods)
  const all = (p: Preset, extras: string[] = []) => {
    const ids = modIds(resolveProfile(catalog, index, p, { extras, removed: [] }).entries.map((e) => e.key))
    return ids.length > 0 && ids.every((id) => have.has(id))
  }
  const tiers: string[] = []
  const setups: string[] = []
  for (const s of subjects) {
    // Only subjects whose lists the session touched (their sizes are worked out only then).
    if (!s.presets.some((p) => p.entries.some((e) => e.target && 'mod' in e.target && have.has(e.target.mod)))) continue
    for (const ti of tiersFor(catalog, index, s)) if (all(ti.preset, ti.extras)) tiers.push(`${s.key}:${ti.id}`)
    for (const p of s.presets) if (p.origin === 'community' && all(p)) setups.push(p.id)
  }
  for (const c of catalog.collections ?? []) if (all(c)) setups.push(c.id)
  return { mods, tiers: [...new Set(tiers)].sort(), setups: [...new Set(setups)].sort() }
}

/** Workshop items installed that the catalog does not know, with the template of a profile that loads them. */
export function gapsFrom(index: CatalogIndex, packs: InstalledPack[], profiles: { presetId: string; extras: string[] }[]): { steamId: string; preset?: string }[] {
  const ids = [...new Set(matchInstalled(index, packs).unknown.filter((p) => p.source === 'workshop' && p.steamId && !index.bySteamId.has(p.steamId)).map((p) => p.steamId!))]
  return ids.sort().map((id) => {
    const p = profiles.find((x) => x.extras.includes(`steamId:${id}`))
    return { steamId: id, ...(p ? { preset: p.presetId } : {}) }
  })
}

/** Game versions newest first ("9.0.10" after "9.0.9"). */
const newestFirst = (a: string, b: string) => b.localeCompare(a, undefined, { numeric: true })

/** Players per game version → the newest version with numbers and its count. */
export function latestCount(byGame?: Record<string, number>): { players: number; game: string } | null {
  const game = Object.keys(byGame ?? {}).filter((g) => g !== '?').sort(newestFirst)[0]
  return game ? { players: byGame![game], game } : null
}

export const modPlayers = (stats: CatalogStats | undefined, mod: string) => latestCount(stats?.played.mods[mod])
export const tierPlayers = (stats: CatalogStats | undefined, subject: Subject, tier: string) => latestCount(stats?.played.tiers[`${subject.key}:${tier}`])
export const setupPlayers = (stats: CatalogStats | undefined, setup: string) => latestCount(stats?.played.setups[setup])

/** A subject's line: the most players of a mod every one of its sizes has (its campaign or core mod). */
export function subjectPlayers(stats: CatalogStats | undefined, catalog: Catalog, index: CatalogIndex, subject: Subject): { players: number; game: string } | null {
  if (!stats) return null
  const lists = tiersFor(catalog, index, subject).map((ti) => new Set(modIds(resolveProfile(catalog, index, ti.preset, { extras: ti.extras, removed: [] }).entries.map((e) => e.key))))
  if (!lists.length) return null
  // Not a tool every list has (the Variant Selector says nothing about a campaign), nor a mod the start page leads with
  // as something new: the sessions counted so far were without its new campaign.
  const says = (m: string) => !index.mods.get(m)?.tags.includes('general') && !index.mods.get(m)?.featured?.headline
  const core = [...lists[0]].filter((m) => lists.every((l) => l.has(m)) && says(m))
  return core.map((m) => modPlayers(stats, m)).filter((x): x is { players: number; game: string } => !!x)
    .sort((a, b) => newestFirst(a.game, b.game) || b.players - a.players)[0] ?? null
}

/** Downloads of a mod that failed for several players lately (the catalog keeps those from 3 players on). */
export const brokenDownloads = (stats: CatalogStats | undefined, mod: string) => (stats?.broken ?? []).filter((b) => b.mod === mod)
