import type { InstalledPack } from './api'

/** The app's repair of "x.pack" is loaded as this + "x.pack" (main/repair.ts). */
export const REPAIR_PREFIX = 'wh3lmm_repair_'

/** The mod's pack a file name in the game's report means: a repair stands for the pack it repairs. */
export const repairedName = (file: string): string => (file.toLowerCase().startsWith(REPAIR_PREFIX) ? file.slice(REPAIR_PREFIX.length) : file)

export interface OldMod {
  key: string
  name: string
  packs: InstalledPack[]
  /** "repairable": the app can write its old table again; "broken": it has more faults (or the repair did not help). */
  state: 'repairable' | 'broken'
  /** Its files are not the ones the app's repair is for: these Workshop items have to be downloaded again. */
  again?: string[]
}

/**
 * The loaded mods that stop the game since 9.0 as they are: from the packs a start would load (`keyOf`: the mod a pack
 * belongs to). Repaired ones are not in it. A mod with one pack beyond repair counts as broken.
 */
export function oldMods(packs: InstalledPack[], keyOf: (p: InstalledPack) => string | undefined, nameOf: (key: string) => string): OldMod[] {
  const out = new Map<string, OldMod>()
  for (const p of packs) {
    if (!p.old || p.repaired) continue
    const key = keyOf(p) ?? `pack:${p.file}`
    const m = out.get(key) ?? { key, name: nameOf(key), packs: [], state: 'repairable' as const }
    m.packs.push(p)
    if (p.old === 'broken') m.state = 'broken'
    const again = packs.filter((x) => x.differs && x.steamId && keyOf(x) === key).map((x) => x.steamId!)
    if (again.length) m.again = [...new Set(again)]
    out.set(key, m)
  }
  return [...out.values()]
}
