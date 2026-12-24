import type { InstalledPack } from './api'
import type { FileKind } from './recipes'

/**
 * A modder's own changed copy of a mod against the original (Modding → Recipes, mocks/mc1–mc3): value by value, text by text, line by line
 * (main/modified.ts), each change to be taken or left. An original that was updated since the copy was made holds things the copy lacks; taken
 * as the modder's changes they would undo the update. With the version the copy was made from this is certain, without it a guess by the dates.
 */

/** Whose change it is: the modder's, the author's since then, or both changed the same place. */
export type Whose = 'yours' | 'both' | 'theirs'

export interface Change {
  id: string
  whose: Whose
  /** One value of a row or a text · a whole row or text only the copy has · one only the original has · lines of a script · a whole file. */
  what: 'value' | 'added' | 'gone' | 'lines' | 'file'
  row?: string
  /** The row's name in the game. */
  name?: string
  field?: string
  was?: string
  now?: string
  /** Lines: the first one's number in the original, and the lines around it. */
  at?: number
  removed?: string[]
  added?: string[]
  before?: string[]
  after?: string[]
}

/** Why a file goes only as a whole: new · another table format · not text · too many changes · only its line ends differ. */
export type WholeFile = 'new' | 'format' | 'other' | 'many' | 'ends'
export interface ChangedFile {
  path: string
  kind: FileKind
  size: number
  whole?: WholeFile
  /** Another table format: from → to. */
  from?: number
  to?: number
  changes: Change[]
}

export interface ModifiedReport {
  files: ChangedFile[]
  /** Files of the original the copy does not have: a recipe cannot take files out. */
  lacks: string[]
  /** The copy holds only some of the mod's files (a pack with the changes alone). */
  partial: boolean
  /** Sorted with the version the copy was made from. */
  certain: boolean
  /** The files' sizes and when they were written (ms). */
  original: { size: number; mtime: number }
  copy: { size: number; mtime: number }
  /** The files as they were read: what is ticked holds for exactly these. */
  stamp: string
}

/** What the list on the overview says about a copy. */
export interface ModifiedSummary { yours: number; both: number; theirs: number; lacks: number }
export function summaryOf(r: ModifiedReport): ModifiedSummary {
  const n: ModifiedSummary = { yours: 0, both: 0, theirs: 0, lacks: r.lacks.length }
  for (const f of r.files) for (const c of f.changes) n[c.whose]++
  return n
}

export interface ChangeGroup { whose: Whose; n: number; files: { file: ChangedFile; changes: Change[] }[] }
/** The changes by whose they are, each with its files. */
export function groupsOf(r: ModifiedReport): ChangeGroup[] {
  return (['yours', 'both', 'theirs'] as const).flatMap((whose) => {
    const files = r.files.flatMap((file) => { const changes = file.changes.filter((c) => c.whose === whose); return changes.length ? [{ file, changes }] : [] })
    return files.length ? [{ whose, n: files.reduce((s, f) => s + f.changes.length, 0), files }] : []
  })
}

/** What is ticked at first: only what is the modder's alone. */
export const firstPicks = (r: ModifiedReport): string[] => r.files.flatMap((f) => f.changes.filter((c) => c.whose === 'yours').map((c) => c.id))

/** Whose a difference is. `base`: the place in the version the copy was made from (undefined: it had none); null when that version is not known. */
export function whoseIs(theirs: string | undefined, mine: string | undefined, base: string | undefined | null, updatedSince: boolean): Whose {
  if (base === null) return mine === undefined && updatedSince ? 'theirs' : 'yours'
  return mine === base ? 'theirs' : theirs === base ? 'yours' : 'both'
}

export interface ModifiedCopy { copy: InstalledPack; original: InstalledPack }
/** Packs in the data folder next to a Workshop file of the same name, the newest first. Of two with the same size the hashes say whether they differ. */
export function modifiedCopies(packs: InstalledPack[], hashes: Record<string, string>): ModifiedCopy[] {
  const originals = new Map(packs.filter((p) => p.source === 'workshop').map((p) => [p.file.toLowerCase(), p]))
  return packs.flatMap((copy) => {
    const original = copy.source === 'data' ? originals.get(copy.file.toLowerCase()) : undefined
    if (!original) return []
    const [a, b] = [hashes[copy.path], hashes[original.path]]
    return copy.size === original.size && (!a || !b || a === b) ? [] : [{ copy, original }]
  }).sort((a, b) => b.copy.mtime - a.copy.mtime)
}
/** Packs in the data folder of mods the Workshop does not have (Nexus, LoversLab, Discord): there is no original on the PC to compare them with. */
export function withoutOriginal(packs: InstalledPack[], known: (p: InstalledPack) => boolean): InstalledPack[] {
  const originals = new Set(packs.filter((p) => p.source === 'workshop').map((p) => p.file.toLowerCase()))
  return packs.filter((p) => p.source === 'data' && !originals.has(p.file.toLowerCase()) && known(p)).sort((a, b) => a.file.replace(/^\W+/, '').localeCompare(b.file.replace(/^\W+/, '')))
}
/** The files whose hashes that needs. */
export function toHash(packs: InstalledPack[]): InstalledPack[] {
  const originals = new Map(packs.filter((p) => p.source === 'workshop').map((p) => [p.file.toLowerCase(), p]))
  return packs.flatMap((p) => { const o = p.source === 'data' ? originals.get(p.file.toLowerCase()) : undefined; return o && o.size === p.size ? [p, o] : [] })
}

/** "building_levels_tables" → "Building levels". */
export const tableTitle = (path: string): string => { const t = (path.split('/')[1] ?? path).replace(/_tables$/, '').replace(/_/g, ' '); return t.charAt(0).toUpperCase() + t.slice(1) }
