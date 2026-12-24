/**
 * The order the WH3 Mod Manager loads mods in (worked out from its public source, checked against it with random lists): by name in
 * character codes, then its user's rules ("A loads before B"), then mods with a place of their own (`loadOrder`, counted among those that are on).
 */
export interface MmMod { name: string; loadOrder?: number | null }
export interface MmRule { before: string; after: string; subjectPackName?: string }

const keyOf = (name: string): string => {
  const bare = name.trim().replace(/^.*[\\/]/, '').toLowerCase()
  return !bare || bare.endsWith('.pack') ? bare : `${bare}.pack`
}

/** `on`: the mods that load; `known`: the names of all mods in its list, off ones too (a rule needs both of its mods there). */
export function mmOrder<T extends MmMod>(on: T[], rules: MmRule[] = [], known: string[] = on.map((m) => m.name)): T[] {
  const sorted = byRules([...on].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)), rules, new Set(known.map(keyOf)))
  const fixed = sorted.filter((m) => m.loadOrder != null).sort((a, b) => a.loadOrder! - b.loadOrder!)
  const free = sorted.filter((m) => m.loadOrder == null)
  const out: T[] = []
  while (free.length || fixed.length) out.push(fixed.length && (!free.length || fixed[0].loadOrder! <= out.length) ? fixed.shift()! : free.shift()!)
  return out
}

function byRules<T extends MmMod>(sorted: T[], given: MmRule[], known: Set<string>): T[] {
  // One rule per pair, the last one given; one that would close a circle with those before it is dropped.
  const pairs = new Map<string, { before: string; after: string; about: string[] }>()
  for (const r of given) {
    if (!r?.before || !r.after) continue
    const [before, after, about] = [keyOf(r.before), keyOf(r.after), keyOf(r.subjectPackName ?? '')]
    if (before === after || !known.has(before) || !known.has(after)) continue
    pairs.set([before, after].sort().join('\t'), { before, after, about: about === before || about === after ? [about] : [before, after] })
  }
  const next = new Map<string, Set<string>>()
  const reach = (from: string): Set<string> => {
    const seen = new Set<string>()
    const todo = [...(next.get(from) ?? [])]
    while (todo.length) { const k = todo.pop()!; if (!seen.has(k)) { seen.add(k); todo.push(...(next.get(k) ?? [])) } }
    return seen
  }
  const movers = new Set<string>()
  const kept: { before: string; after: string }[] = []
  for (const r of [...pairs.values()].sort((a, b) => a.before.localeCompare(b.before) || a.after.localeCompare(b.after))) {
    if (reach(r.after).has(r.before)) continue
    next.set(r.before, (next.get(r.before) ?? new Set()).add(r.after))
    kept.push(r)
    r.about.forEach((k) => movers.add(k))
  }
  if (!kept.length || sorted.length < 2) return sorted
  const later = new Map([...next.keys()].map((k) => [k, reach(k)]))
  // Only the mods rules are about move, each as little as it must; what is still broken then makes both of its mods movable.
  const pass = () => {
    const out = sorted.filter((m) => !movers.has(keyOf(m.name)))
    sorted.forEach((m, i) => {
      const key = keyOf(m.name)
      if (!movers.has(key)) return
      let [low, high] = [0, out.length]
      out.forEach((x, n) => {
        const k = keyOf(x.name)
        if (later.get(k)?.has(key)) low = Math.max(low, n + 1)
        if (later.get(key)?.has(k)) high = Math.min(high, n)
      })
      out.splice(Math.max(low, Math.min(high, i, out.length)), 0, m)
    })
    return out
  }
  for (;;) {
    const list = pass()
    const at = new Map<string, number>()
    list.forEach((m, i) => { const k = keyOf(m.name); if (!at.has(k)) at.set(k, i) })
    const broken = kept.filter((r) => at.has(r.before) && at.has(r.after) && at.get(r.before)! > at.get(r.after)!)
    const had = movers.size
    for (const r of broken) { movers.add(r.before); movers.add(r.after) }
    if (movers.size === had) return list
  }
}
