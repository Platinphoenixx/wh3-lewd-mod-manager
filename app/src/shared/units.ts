/**
 * Units a list names that nobody has. The game closes without a word while loading when a faction or a group of armies is given a
 * unit that does not exist (seen 2026-12-18: an older copy of a merged pack in the data folder, without the units a newer pack
 * builds on). Of all lists the launch tests started, none that reached the main menu had such a unit.
 */

/** What one pack says about units, per table file: those it brings (`has`) and those it only names (`names`). */
export interface PackUnits {
  tables: Record<string, { has?: string[]; names?: string[] }>
  /** Packs it declares as required; the game takes those from its data folder by itself. */
  needs?: string[]
  /** A table of units in a format the app does not know: nothing can be said about a list with this pack. */
  unread?: boolean
}

export interface UnitPack<P> { pack: P; file: string; units: PackUnits; inData?: boolean }

export interface MissingUnits<P> {
  /** The pack that names them. */
  pack: P
  units: string[]
  /** Packs of the list it builds on, from the data folder and with units of their own: one of them may be an older version. */
  old: P[]
}

const low = (s: string) => s.toLowerCase()
const brings = (u: PackUnits) => Object.values(u.tables).some((t) => t.has?.length)

/**
 * `list`: what the game loads, the first wins (a table file of the same path replaces a lower one whole). `game`: the game's own
 * units. `data`: the packs of the data folder, which the game adds by itself where a loaded pack declares them as required.
 */
export function missingUnits<P>(list: UnitPack<P>[], game: Iterable<string>, data: UnitPack<P>[] = []): MissingUnits<P>[] {
  const files = new Map<string, { from: UnitPack<P>; has?: string[]; names?: string[] }>()
  const loaded = new Set<string>()
  const take = (p: UnitPack<P>) => {
    if (loaded.has(low(p.file))) return
    loaded.add(low(p.file))
    for (const [path, t] of Object.entries(p.units.tables)) if (!files.has(low(path))) files.set(low(path), { from: p, ...t })
  }
  const all = [...list]
  list.forEach(take)
  // Grows while it runs: a pack that came along can declare others.
  for (const p of all) for (const n of p.units.needs ?? []) {
    const d = !loaded.has(low(n)) && data.find((x) => low(x.file) === low(n))
    if (d) { take(d); all.push(d) }
  }
  if (all.some((p) => p.units.unread)) return []
  const there = new Set([...game].map(low))
  if (!there.size) return []
  for (const f of files.values()) f.has?.forEach((u) => there.add(low(u)))
  const out = new Map<UnitPack<P>, Set<string>>()
  for (const f of files.values()) for (const u of f.names ?? []) {
    if (there.has(low(u))) continue
    out.set(f.from, (out.get(f.from) ?? new Set()).add(u))
  }
  return list.filter((p) => out.has(p)).map((p) => {
    const needs = new Set((p.units.needs ?? []).map(low))
    return { pack: p.pack, units: [...out.get(p)!].sort(), old: list.filter((x) => x !== p && x.inData && needs.has(low(x.file)) && brings(x.units)).map((x) => x.pack) }
  })
}

/** Which of these packs (installed, not in the list) bring the units, the one with the most first; only as many as it takes. */
export function whoHas<P>(units: string[], others: UnitPack<P>[]): { packs: P[]; left: string[] } {
  let left = units.map(low)
  const packs: P[] = []
  const has = others.map((o) => ({ o, set: new Set(Object.values(o.units.tables).flatMap((t) => t.has ?? []).map(low)) })).filter((x) => left.some((u) => x.set.has(u)))
  while (left.length && has.length) {
    has.sort((a, b) => left.filter((u) => b.set.has(u)).length - left.filter((u) => a.set.has(u)).length)
    const best = has.shift()!
    if (!left.some((u) => best.set.has(u))) break
    packs.push(best.o.pack)
    left = left.filter((u) => !best.set.has(u))
  }
  return { packs, left: units.filter((u) => left.includes(low(u))) }
}
