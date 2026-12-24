import type { Preset } from '@catalog/schema'
import type { Profile } from './profile'

/**
 * A mod can have packs that stand apart in a list as it was played: Kerberos' assets at the top, Alarielle, Temptation's Bloom itself at the
 * bottom, and between them MrDustV's pack that has to win over it. The load order shows such a mod as one row, where its first pack
 * stands; the game gets every pack at its own place.
 */

/** The files of the list a playset comes from, one by one in the order they were played (highest priority first). */
export function listedFiles(preset: Pick<Preset, 'entries'>, profile: Pick<Profile, 'imported'>): string[] {
  return profile.imported ? profile.imported.files ?? [] : preset.entries.map((e) => e.pack)
}

/**
 * `items` (a playset's packs, mod by mod) with the packs of one mod that stood apart in `listed` back at their places: directly above
 * the pack that followed them there. A mod the player moved (`moved`) keeps its packs together where they put it.
 */
export function placeApart<T extends { key: string; file: string }>(items: T[], listed: string[], moved: Record<string, unknown> = {}): T[] {
  const at = new Map<string, number>()
  listed.forEach((f, i) => { if (!at.has(f.toLowerCase())) at.set(f.toLowerCase(), i) })
  const place = (x: T) => (x.key in moved ? undefined : at.get(x.file.toLowerCase()))
  const owner = new Map<number, string>()
  for (const x of items) { const i = place(x); if (i !== undefined) owner.set(i, x.key) }
  const places = [...owner.keys()].sort((a, b) => a - b)
  // The first place of each mod, and those of its later packs that another mod's pack stands before.
  const first = new Map<string, number>()
  const apart = new Set<number>()
  let before: string | undefined
  for (const i of places) {
    const key = owner.get(i)!
    if (!first.has(key)) first.set(key, i)
    else if (before !== key || apart.has(places[places.indexOf(i) - 1])) apart.add(i)
    before = key
  }
  if (!apart.size) return items
  const out = items.filter((x) => { const i = place(x); return i === undefined || !apart.has(i) })
  // From the bottom up, so whatever followed a pack in the list already stands where it belongs.
  for (const i of [...apart].sort((a, b) => b - a)) {
    const group = items.filter((x) => place(x) === i)
    const near = (dir: 1 | -1) => {
      let best = -1
      out.forEach((x, n) => {
        const p = place(x)
        if (p === undefined || (p - i) * dir <= 0) return
        const now = best < 0 ? undefined : place(out[best])!
        // The nearest place in the list; of a pack that is there twice (two copies) the upper one below, the lower one above.
        if (now === undefined || (p - now) * dir < 0 || (p === now && dir < 0)) best = n
      })
      return best
    }
    const below = near(1)
    out.splice(below >= 0 ? below : near(-1) + 1, 0, ...group)
  }
  return out
}

/**
 * The packs that load away from their mod's row: per mod each such file with the row it loads above (null = below them all).
 * `items` are the rows' packs in row order.
 */
export function apartOf(items: { key: string; file: string }[], listed: string[], moved?: Record<string, unknown>): Map<string, { file: string; above: string | null }[]> {
  const out = new Map<string, { file: string; above: string | null }[]>()
  const list = placeApart(items, listed, moved)
  if (list === items) return out
  const rows = new Map<string, number>() // key → where its row's packs start
  list.forEach((x, i) => { if (!rows.has(x.key)) rows.set(x.key, i) })
  list.forEach((x, i) => {
    let from = i
    while (from > 0 && list[from - 1].key === x.key) from--
    if (rows.get(x.key) === from) return
    const above = list.slice(i + 1).find((y, n) => rows.get(y.key) === i + 1 + n)?.key ?? null
    out.set(x.key, [...(out.get(x.key) ?? []), { file: x.file, above }])
  })
  return out
}

/** The listed files with a mod's (`mine`) put directly above another's (`theirs`): a mod moved in an imported list for good. */
export function filesAbove(listed: string[], mine: string[], theirs: string[]): string[] {
  const has = (l: string[], f: string) => l.some((x) => x.toLowerCase() === f.toLowerCase())
  const rest = listed.filter((f) => !has(mine, f))
  const at = rest.findIndex((f) => has(theirs, f))
  return at < 0 ? listed : [...rest.slice(0, at), ...listed.filter((f) => has(mine, f)), ...rest.slice(at)]
}
