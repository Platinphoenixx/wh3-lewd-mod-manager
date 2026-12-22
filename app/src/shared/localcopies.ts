import type { InstalledPack } from './api'
import { targetFor, type CatalogIndex, type StaleWarning } from './match'

/**
 * Packs in the game's data folder that load instead of a Workshop file (`staleDataPacks`). Most players have an old copy there
 * they forgot; a modder has their own. So a copy that is the same file as the Workshop's says nothing, and one the player
 * keeps ("Keep mine") is asked about again only when the Workshop's file changes.
 */
export interface LocalCopy {
  pack: InstalledPack
  modId?: string
  reason: string
  /** The Workshop files it stands in for: those of the same name, else those of its mod. */
  twins: InstalledPack[]
  /** open: the player has not said; kept: theirs; same: byte for byte the Workshop's; comparing: not known yet. */
  state: 'open' | 'kept' | 'same' | 'comparing'
  /** The file is younger than the Workshop's: rather a changed one than a forgotten one. */
  newer: boolean
  /** An old copy from before game 9.0 the game stops on, while the Workshop's file of that name is a current one: never kept. */
  stops?: true
}

/** File (lower case path) → the Workshop files it was kept against (`stampOf`). */
export type KeptCopies = Record<string, string>

const sameName = (a: InstalledPack, b: InstalledPack) => a.file.toLowerCase() === b.file.toLowerCase()

export function twinsOf(index: CatalogIndex, w: StaleWarning, packs: InstalledPack[]): InstalledPack[] {
  const workshop = packs.filter((p) => p.source === 'workshop')
  const named = workshop.filter((p) => sameName(p, w.pack))
  if (named.length || !w.modId) return named
  return workshop.filter((p) => { const t = targetFor(index, p); return !!t && 'mod' in t && t.mod === w.modId })
}

/** What "Keep mine" holds for: exactly these Workshop files. */
export const stampOf = (twins: InstalledPack[]): string => twins.map((p) => `${p.file.toLowerCase()}:${p.size}:${p.mtime}`).sort().join('|')

const couldBeSame = (pack: InstalledPack, twins: InstalledPack[]) => twins.filter((t) => sameName(t, pack) && t.size === pack.size)

/** The files whose hashes decide whether a copy is the Workshop's: only those of the same size. */
export function toCompare(index: CatalogIndex, warnings: StaleWarning[], packs: InstalledPack[]): InstalledPack[] {
  return warnings.flatMap((w) => { const t = couldBeSame(w.pack, twinsOf(index, w, packs)); return t.length ? [w.pack, ...t] : [] })
}

/** `hashes`: path → hash, as far as read; `pending`: still reading (a file left out then could not be read). */
export function localCopies(index: CatalogIndex, warnings: StaleWarning[], packs: InstalledPack[], hashes: Record<string, string>, pending: boolean, kept: KeptCopies): LocalCopy[] {
  return warnings.map((w) => {
    const twins = twinsOf(index, w, packs)
    const alike = couldBeSame(w.pack, twins)
    const mine = hashes[w.pack.path]
    const stops = !!w.pack.old && !w.pack.repaired && twins.length > 0 && twins.every((t) => sameName(t, w.pack) && !t.old)
    const state = mine && alike.some((t) => hashes[t.path] === mine) ? 'same'
      : stops ? 'open'
      : kept[w.pack.path.toLowerCase()] === stampOf(twins) ? 'kept'
      : pending && alike.some((t) => !mine || !hashes[t.path]) ? 'comparing' : 'open'
    return { pack: w.pack, ...(w.modId ? { modId: w.modId } : {}), reason: w.reason, twins, state, newer: twins.length > 0 && twins.every((t) => w.pack.mtime > t.mtime), ...(stops ? { stops } : {}) }
  })
}
