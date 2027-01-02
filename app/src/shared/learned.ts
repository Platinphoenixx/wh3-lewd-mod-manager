import type { InstalledPack } from './api'
import { copyOrigin, targetFor, targetKey, type CatalogIndex } from './match'
import { isOwnKey, ownKeyOf } from './own'
import type { Profile } from './profile'

/**
 * A playset names a mod the catalog does not know by its Workshop item or pack file ("steamId:123", "pack:x.pack"). Once the
 * catalog learns that mod, the pack on the PC belongs to the catalog's entry and the old name would stand for nothing: the
 * mod would look as if it were missing and would not be loaded. So every playset is read with the names of today's catalog.
 */
export function learnedKey(index: CatalogIndex, key: string, packs: InstalledPack[] = []): string {
  if (!isOwnKey(key)) return key
  const here = packs.filter((p) => ownKeyOf(p) === key)
  // What is on this PC counts as what the scan makes of it (a copy whose content differs stays the player's own).
  for (const p of here) {
    const t = targetFor(index, p)
    if (t) return targetKey(t)
  }
  if (here.length) return key
  const [steamId, file] = key.startsWith('steamId:') ? [key.slice(8), ''] : [undefined, key.slice(5)]
  const t = steamId ? index.bySteamId.get(steamId) : copyOrigin(file) && !index.byPack.has(file.toLowerCase()) ? undefined
    : targetFor(index, { file, source: 'data', path: '', size: 0, mtime: 0 })
  return t ? targetKey(t) : key
}

/**
 * An entry that stood for several mods of their own (a Workshop series, each item now its own mod): its packs are all optional and
 * the catalog calls it superseded. Of a playset that names it, the mods of the packs the list loads (an imported list) or that are
 * on the PC take its place; nothing when none is known.
 */
export function splitKeys(index: CatalogIndex, key: string, files: string[]): string[] | undefined {
  const m = key.startsWith('mod:') ? index.mods.get(key.slice(4)) : undefined
  if (!m || m.status !== 'superseded' || !m.packs.length || m.packs.some((p) => !p.optional)) return undefined
  const own = new Set(m.packs.map((p) => p.file.toLowerCase()))
  const keys = files.filter((f) => own.has(f.toLowerCase())).flatMap((f) => {
    const t = index.byPack.get(f.toLowerCase())
    return t && targetKey(t) !== key ? [targetKey(t)] : []
  })
  return keys.length ? [...new Set(keys)] : undefined
}

/** The profile with such a series entry replaced by the mods it stood for (see `splitKeys`). */
function withSplit(index: CatalogIndex, profile: Profile, packs: InstalledPack[]): Profile {
  const { imported } = profile
  const named = [...new Set([...profile.extras, ...profile.removed, ...(profile.off ?? []), ...(profile.takenOut ?? []), ...(profile.forcedOff ?? []), ...(imported?.order ?? [])])]
  const split = new Map<string, { keys: string[]; files: string[] }>()
  for (const k of named) {
    const files = imported?.packs[k] ?? packs.map((p) => p.file)
    const keys = splitKeys(index, k, files)
    if (keys) split.set(k, { keys, files })
  }
  if (!split.size) return profile
  const list = (l: string[]) => [...new Set(l.flatMap((k) => split.get(k)?.keys ?? [k]))]
  const one = (k: string) => split.get(k)?.keys[0] ?? k
  const places = (m: Record<string, string | null>) => Object.fromEntries(Object.entries(m).map(([k, v]) => [one(k), v === null ? null : one(v)]))
  const packsOf = { ...imported?.packs }
  for (const [k, { keys, files }] of split) {
    delete packsOf[k]
    for (const n of keys) {
      const mine = files.filter((f) => index.byPack.get(f.toLowerCase()) && targetKey(index.byPack.get(f.toLowerCase())!) === n)
      if (imported && mine.length) packsOf[n] = mine
    }
  }
  return {
    ...profile,
    extras: list(profile.extras), removed: list(profile.removed),
    ...(profile.off ? { off: list(profile.off) } : {}),
    ...(profile.forcedOff ? { forcedOff: list(profile.forcedOff) } : {}),
    ...(profile.takenOut ? { takenOut: list(profile.takenOut) } : {}),
    ...(profile.filesOnly ? { filesOnly: list(profile.filesOnly) } : {}),
    ...(profile.declined ? { declined: list(profile.declined) } : {}),
    ...(profile.pins ? { pins: places(profile.pins) } : {}),
    ...(profile.moved ? { moved: places(profile.moved) } : {}),
    ...(imported ? { imported: { ...imported, order: list(imported.order), packs: packsOf } } : {})
  }
}

/** The profile with the names of mods the catalog has learned since; the same object when there are none. */
export function withLearned(index: CatalogIndex, profile: Profile, packs: InstalledPack[] = []): Profile {
  return withSplit(index, renamed(index, profile, packs), packs)
}

function renamed(index: CatalogIndex, profile: Profile, packs: InstalledPack[]): Profile {
  const names = new Map<string, string>()
  const named = [...profile.extras, ...profile.removed, ...(profile.off ?? []), ...(profile.takenOut ?? []), ...(profile.forcedOff ?? []), ...(profile.imported?.order ?? []), ...Object.keys(profile.pins ?? {})]
  for (const k of named) {
    if (names.has(k) || !isOwnKey(k)) continue
    const now = learnedKey(index, k, packs)
    if (now !== k) names.set(k, now)
  }
  if (!names.size) return profile
  const of = (k: string) => names.get(k) ?? k
  const list = (l: string[]) => [...new Set(l.map(of))]
  const places = (m: Record<string, string | null>) => {
    const out: Record<string, string | null> = {}
    for (const [k, v] of Object.entries(m)) {
      const at = v === null ? null : of(v)
      if (at !== of(k) && !(of(k) in out)) out[of(k)] = at
    }
    return out
  }
  const { pins, moved, imported } = profile
  const own = places(pins ?? {})
  // A place the player chose for it as an own mod stays its place; an imported list has its order anyway.
  const kept = imported ? {} : Object.fromEntries(Object.entries(own).filter(([k]) => !isOwnKey(k)))
  const allMoved = { ...kept, ...places(moved ?? {}) }
  const packsOf = { ...imported?.packs }
  // The list's exact packs: each file it named of that mod, of a Workshop item all the mod has from it.
  for (const was of imported?.order ?? []) {
    const now = names.get(was)
    if (!now) continue
    const files = was.startsWith('pack:') ? [was.slice(5)] : (index.mods.get(now.slice(4))?.packs ?? []).filter((p) => p.steamId === was.slice(8)).map((p) => p.file)
    const have = packsOf[now] ?? []
    const all = [...have, ...files.filter((f) => !have.some((h) => h.toLowerCase() === f.toLowerCase()))]
    if (all.length) packsOf[now] = all
  }
  return {
    ...profile,
    extras: list(profile.extras), removed: list(profile.removed),
    ...(profile.off ? { off: list(profile.off) } : {}),
    ...(profile.forcedOff ? { forcedOff: list(profile.forcedOff) } : {}),
    ...(profile.takenOut ? { takenOut: list(profile.takenOut) } : {}),
    ...(profile.filesOnly ? { filesOnly: list(profile.filesOnly) } : {}),
    ...(profile.declined ? { declined: list(profile.declined) } : {}),
    ...(pins ? { pins: Object.fromEntries(Object.entries(own).filter(([k]) => isOwnKey(k))) } : {}),
    ...(Object.keys(allMoved).length ? { moved: allMoved } : {}),
    ...(imported ? { imported: { ...imported, order: list(imported.order), packs: packsOf } } : {})
  }
}
