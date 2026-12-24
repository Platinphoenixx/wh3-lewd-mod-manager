import type { CommunityRecipe, RecipeKinds } from '@catalog/schema'
import type { PackDiff } from './packdiff'

/**
 * Recipes: repairs of mods that hold only what changes (main/recipe.ts puts them together from the player's own copy).
 * Modding → Recipes: players share theirs; the rules here say which are offered. The relay (relay/recipes.js) and the catalog's
 * build (curator/recipes.py) read the kinds of files the same way.
 */

export interface Recipe {
  id: string
  /** The game version the repair was tested with. */
  game: string
  packs: { file: string; size: number }[]
  /** Path, the pack it changes a file of (-1: a new file), the start of the result's SHA-256. */
  files: (string | number)[][]
  /** Deflated: the length of the steps, the steps (per file: how many; each: new bytes, bytes to copy, how far to jump before), the new bytes. */
  data: string
}

/** Limits a shared recipe keeps (the relay and the build refuse more). */
export const RECIPE_LIMITS = { data: 600_000, files: 1500, packs: 6, inflated: 24 * 1024 * 1024, result: 256 * 1024 * 1024 }

export type FileKind = keyof RecipeKinds
export function fileKind(path: string): FileKind {
  const p = path.toLowerCase()
  if (p.endsWith('.lua')) return 'scripts'
  if (/^db\/[a-z0-9_]+_tables\/[^/]+$/.test(p)) return 'tables'
  if (/^text\/.+\.loc$/.test(p)) return 'texts'
  return p.startsWith('ui/') && /\.(xml|twui\.xml|layout)$/.test(p) ? 'ui' : 'other'
}
export function kindsOf(paths: string[]): RecipeKinds {
  const out: RecipeKinds = {}
  for (const p of paths) { const k = fileKind(p); out[k] = (out[k] ?? 0) + 1 }
  return out
}
/** Only tables and texts: nothing in it can run, so it needs nobody's look before players get it. */
export const onlyData = (k: RecipeKinds): boolean => !k.scripts && !k.ui && !k.other && !!(k.tables || k.texts)

/** From this many answers on they decide: mostly "works" makes the mod playable again, mostly "doesn't" ends the offer. */
export const RATED = 3
export type Rating = 'none' | 'few' | 'good' | 'bad'
export function rating(v?: { up: number; down: number }): Rating {
  if (!v || !(v.up + v.down)) return 'none'
  if (v.down >= RATED && v.down > v.up) return 'bad'
  return v.up >= RATED && v.up > v.down ? 'good' : 'few'
}

/** May the app offer it: still for the mod's newest version, not voted down, and checked when it holds more than data. */
export const offered = (r: CommunityRecipe): boolean => !r.ended && rating(r.votes) !== 'bad' && (onlyData(r.kinds) || !!r.checked)

const score = (r: CommunityRecipe) => {
  const n = (r.votes?.up ?? 0) + (r.votes?.down ?? 0)
  if (!n) return 0.4 // nobody said anything: behind one most say works, before one half of them do not
  const z = 1.28, p = (r.votes!.up) / n
  return (p + (z * z) / (2 * n) - z * Math.sqrt((p * (1 - p) + (z * z) / (4 * n)) / n)) / (1 + (z * z) / n) + (rating(r.votes) === 'good' ? 1 : 0)
}
/** Best rated first; of equals the newer one. */
export const byRating = (a: CommunityRecipe, b: CommunityRecipe): number => score(b) - score(a) || b.at.localeCompare(a.at)

/** The id a vote on a recipe and the count of its users go by (relay /vote, /use). */
export const recipeVoteId = (id: string): string => `recipe-${id}`

/** What this install shared (userData/my-recipes.json). */
export interface MyRecipe { id: string; mod?: string; modName: string; what: string; at: string; waiting?: boolean; url?: string; kinds: RecipeKinds; original?: string; fixed?: string }

export interface ScriptLines { path: string; hunks: { at: number; removed: string[]; added: string[] }[] }
export interface RecipeTable { table: string; file: string; isNew?: boolean; rows?: number; from?: number; to?: number }

/** What a recipe changes (main/recipeMake.ts). `here`: the mod is on this PC in the version it is for, so the rows and lines are known too. */
export interface RecipeInside {
  id: string
  game: string
  packs: Recipe['packs']
  kinds: RecipeKinds
  size: number
  safe: boolean
  here: boolean
  files: { path: string; kind: FileKind; isNew?: boolean }[]
  tables: RecipeTable[]
  /** Scripts and user interface files. */
  scripts: ScriptLines[]
  diff?: PackDiff
}
/** A recipe being made: what it changes, and what else the modder should know. */
/** `used`: the packs it is made from, by their paths. */
export interface RecipeDraft { inside: RecipeInside; stops: boolean; used: string[] }
/** `asks`: a pack of the list that asks for the mod by its file name, so the game loaded the modder's own copy too. */
export interface RecipeTest { ok: boolean; menu: boolean; message: string; stop?: { pack?: string; table?: string }; asks?: string }

/** Two versions of a script, line by line: the places that differ. */
export function lineChanges(a: string, b: string): ScriptLines['hunks'] {
  const x = a.split(/\r?\n/), y = b.split(/\r?\n/)
  let s = 0
  while (s < x.length && s < y.length && x[s] === y[s]) s++
  let e = 0
  while (e < x.length - s && e < y.length - s && x[x.length - 1 - e] === y[y.length - 1 - e]) e++
  const p = x.slice(s, x.length - e), q = y.slice(s, y.length - e)
  if (!p.length && !q.length) return []
  if (p.length * q.length > 20_000_000 || Math.max(p.length, q.length) > 65_000) return [{ at: s + 1, removed: p, added: q }]
  const w = q.length + 1
  const len = new Uint16Array((p.length + 1) * w)
  for (let i = p.length - 1; i >= 0; i--) for (let j = q.length - 1; j >= 0; j--) len[i * w + j] = p[i] === q[j] ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1])
  const out: ScriptLines['hunks'] = []
  let cur: ScriptLines['hunks'][number] | null = null
  for (let i = 0, j = 0; i < p.length || j < q.length;) {
    if (i < p.length && j < q.length && p[i] === q[j]) { cur = null; i++; j++; continue }
    if (!cur) out.push((cur = { at: s + i + 1, removed: [], added: [] }))
    if (j >= q.length || (i < p.length && len[(i + 1) * w + j] >= len[i * w + j + 1])) cur.removed.push(p[i++])
    else cur.added.push(q[j++])
  }
  return out
}
