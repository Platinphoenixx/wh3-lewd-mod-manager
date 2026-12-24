import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { inflateRawSync } from 'node:zlib'
import { app, net } from 'electron'
import type { Catalog, CommunityRecipe } from '@catalog/schema'
import { DEFAULTS, type InstalledPack } from '@shared/api'
import { byRating, kindsOf, offered, onlyData, rating, RECIPE_LIMITS, type Recipe } from '@shared/recipes'
import { readPackFiles } from './pack'
import miaoAlchemy from './recipes/miao-alchemy.json'

export type { Recipe }

/**
 * Repairs for mods that need more than one table written again (main/repair.ts). A recipe says, for each file the repair
 * changes, which pieces to copy from the player's own copy of the mod and the few bytes to put between them; nothing of
 * the mod itself is in it. The result is exactly the pack that was tested in the game: every file is compared with its hash, so
 * a recipe works for the version of the mod it was made from and no other.
 * Some come with the app; those of players (Modding → Recipes) lie next to the catalog (recipes/<id>.json), which names them and
 * their rating (`Catalog.recipes`). Only those for packs on this PC are fetched, and kept in userData/recipes.
 */
const BUNDLED: Recipe[] = [miaoAlchemy]
/** Every recipe the app can put together now, by id. */
const known = new Map<string, Recipe>(BUNDLED.map((r) => [r.id, r]))
let shared: CommunityRecipe[] = []
let proven = new Set<string>()

/**
 * A mod whose recipe this app has can be repaired; the catalog only names the recipe, since it also reaches older apps. So can
 * one players fixed and mostly say it works.
 */
export function offerRecipes(c: Catalog): Catalog {
  for (const m of c.mods) if (m.recipe && BUNDLED.some((r) => r.id === m.recipe)) m.repair = true
  shared = c.recipes ?? []
  proven = new Set(c.mods.flatMap((m) => (m.repair && !m.recipe ? m.packs.map((p) => p.file.toLowerCase()) : [])))
  const good = new Set(shared.filter((r) => r.mod && offered(r) && rating(r.votes) === 'good').map((r) => r.mod))
  for (const m of c.mods) if (m.stopsGame && good.has(m.id)) m.repair = true
  return c
}
/** The launch tests showed that writing this pack's old table again is enough (Mod.repair). */
export const tableIsEnough = (file: string): boolean => proven.has(file.toLowerCase())
/** The app has a recipe of its own for this mod, because writing the old table again was not enough: whatever version of the pack it is. */
export const needsRecipe = (file: string): boolean => BUNDLED.some((r) => r.packs.some((p) => p.file.toLowerCase() === file.toLowerCase()))
/** Of the Workshop packs of a mod with such a recipe, those that are not the files it is for: by size, else all of them (the content differs). */
export function notForRecipe(packs: InstalledPack[], fitting: Set<InstalledPack>): InstalledPack[] {
  return BUNDLED.flatMap((r) => {
    const own = packs.filter((p) => p.source === 'workshop' && !fitting.has(p) && r.packs.some((x) => x.file.toLowerCase() === p.file.toLowerCase()))
    const other = own.filter((p) => !r.packs.some((x) => sameFile(p, x)))
    return other.length ? other : own.length === r.packs.length ? own : []
  })
}
/** What the catalog says about a community recipe. */
export const recipeInfo = (id: string): CommunityRecipe | undefined => shared.find((r) => r.id === id)
/** For tests and for a recipe that is being made or looked at (Modding → Recipes). */
export const learnRecipe = (r: Recipe): void => void known.set(r.id, r)
export const knownRecipe = (id: string): Recipe | undefined => known.get(id)

const sameFile = (p: InstalledPack, r: { file: string; size: number }) => p.file.toLowerCase() === r.file.toLowerCase() && p.size === r.size

/** Is this a recipe at all, within the limits? What comes from the network is looked at before anything is done with it. */
export function validRecipe(x: unknown): x is Recipe {
  const r = x as Recipe
  return !!r && typeof r.id === 'string' && /^[a-z0-9-]{3,60}$/.test(r.id) && typeof r.game === 'string' && typeof r.data === 'string' && r.data.length <= RECIPE_LIMITS.data
    && Array.isArray(r.packs) && r.packs.length > 0 && r.packs.length <= RECIPE_LIMITS.packs && r.packs.every((p) => typeof p?.file === 'string' && Number.isSafeInteger(p.size))
    && Array.isArray(r.files) && r.files.length > 0 && r.files.length <= RECIPE_LIMITS.files
    && r.files.every((f) => Array.isArray(f) && f.length === 3 && typeof f[0] === 'string' && !/[\\\0]|(^|\/)\.\.?(\/|$)|^\//.test(f[0]) && Number.isInteger(f[1]) && (f[1] as number) >= -1 && (f[1] as number) < r.packs.length && /^[0-9a-f]{32}$/.test(String(f[2])))
}

const base = (catalogUrl?: string) => (catalogUrl || DEFAULTS.catalogUrl).replace(/catalog\/catalog\.json(\?.*)?$/, 'recipes/')
const tried = new Map<string, number>() // not asked again for ten minutes after a failure
/** A community recipe's file: the kept copy, else from the catalog's repository. It must be the one the catalog means (hash), and only hold what the catalog says. */
async function fetchRecipe(info: CommunityRecipe, catalogUrl?: string): Promise<Recipe | null> {
  const have = known.get(info.id)
  if (have) return have
  const file = join(app.getPath('userData'), 'recipes', `${info.id}.json`)
  const take = (b: Buffer): Recipe | null => {
    if (createHash('sha256').update(b).digest('hex').slice(0, info.sha.length) !== info.sha || !info.sha) return null
    let r: unknown
    try { r = JSON.parse(b.toString('utf8')) } catch { return null }
    if (!validRecipe(r) || r.id !== info.id) return null
    if (!onlyData(kindsOf(r.files.map((f) => String(f[0])))) && !info.checked) return null
    known.set(r.id, r)
    return r
  }
  const kept = await readFile(file).catch(() => null)
  const ok = kept && take(kept)
  if (ok) return ok
  if ((tried.get(info.id) ?? 0) > Date.now() - 10 * 60_000) return null
  try {
    const res = await net.fetch(`${base(catalogUrl)}${info.id}.json`, { cache: 'no-cache', signal: AbortSignal.timeout(15000) })
    const got = res.ok ? Buffer.from(await res.arrayBuffer()) : null
    const r = got && take(got)
    if (r) { await mkdir(join(app.getPath('userData'), 'recipes'), { recursive: true }); await writeFile(file, got) } else tried.set(info.id, Date.now())
    return r
  } catch {
    tried.set(info.id, Date.now())
    return null
  }
}
/** Fetches the recipes players shared for packs that are on this PC. `keep`: those the player uses stay although they are no longer offered. */
export async function loadRecipes(packs: InstalledPack[], keep: Set<string> = new Set(), catalogUrl?: string): Promise<void> {
  const here = new Set(packs.map((p) => `${p.file.toLowerCase()}|${p.size}`))
  await Promise.all(shared.filter((r) => (offered(r) || keep.has(r.id)) && r.packs.every((p) => here.has(`${p.file.toLowerCase()}|${p.size}`))).map((r) => fetchRecipe(r, catalogUrl)))
}
export const fetchKnown = async (id: string, catalogUrl?: string): Promise<Recipe | null> => {
  const info = recipeInfo(id)
  return known.get(id) ?? (info ? fetchRecipe(info, catalogUrl) : null)
}

/** The recipe's files made from the player's packs (in the recipe's order); null when they are not the version it is for. */
export async function applyRecipe(r: Recipe, paths: string[]): Promise<{ path: string; data: Buffer }[] | null> {
  const sources = await Promise.all(paths.map(async (path, i) => {
    const want = new Set(r.files.filter((f) => f[1] === i).map((f) => String(f[0]).toLowerCase()))
    return new Map((await readPackFiles(path, (p) => want.has(p.toLowerCase()))).map((f) => [f.path.toLowerCase(), f.data]))
  }))
  const all = inflateRawSync(Buffer.from(r.data, 'base64'), { maxOutputLength: RECIPE_LIMITS.inflated })
  let at = 4
  let fresh = 4 + all.readUInt32LE(0)
  let made = 0
  const num = (): number => {
    let n = 0
    for (let k = 1; ; k *= 128) {
      if (at >= all.length) throw new Error('The recipe ends too early.')
      const b = all[at++]
      n += (b & 127) * k
      if (b < 128) return n
    }
  }
  const out: { path: string; data: Buffer }[] = []
  for (const [path, from, sha] of r.files as [string, number, string][]) {
    const source = from < 0 ? Buffer.alloc(0) : sources[from].get(path.toLowerCase())
    if (!source) return null
    const parts: Buffer[] = []
    let pos = 0
    for (let steps = num(); steps > 0; steps--) {
      const add = num()
      const copy = num()
      const jump = num()
      pos += jump % 2 ? -(jump + 1) / 2 : jump / 2
      if ((made += add + copy) > RECIPE_LIMITS.result) throw new Error('The recipe makes too much.')
      if (pos < 0 || pos + copy > source.length) return null // not the file it was made from
      parts.push(all.subarray(fresh, fresh += add), source.subarray(pos, pos += copy))
    }
    const data = Buffer.concat(parts)
    if (createHash('sha256').update(data).digest('hex').slice(0, sha.length) !== sha) return null
    out.push({ path, data })
  }
  return out
}

/** The packs of a recipe among these, in the recipe's order; null when one is missing. */
export function packsFor(r: Pick<Recipe, 'packs'>, packs: InstalledPack[]): InstalledPack[] | null {
  const found = r.packs.flatMap((x) => packs.find((p) => sameFile(p, x)) ?? [])
  return found.length === r.packs.length ? found : null
}

const fits = new Map<string, boolean>() // recipe and files → does it fit; each version of a file is tried once per run
/**
 * The recipes that fit the installed packs, with the packs each is for: the app's own first, then the best rated. `keep`: community recipes the
 * player uses count although they are no longer offered. A pack can be there twice (the Workshop's and a copy in the data folder): every copy
 * the recipe fits is named, so none of them is taken for another version (a player's report, 2026-12-24).
 */
export async function fittingRecipes(packs: InstalledPack[], recipes?: Recipe[], keep: Set<string> = new Set()): Promise<{ recipe: Recipe; packs: InstalledPack[] }[]> {
  const list = recipes ?? [...BUNDLED, ...shared.filter((r) => offered(r) || keep.has(r.id)).sort(byRating).flatMap((r) => known.get(r.id) ?? [])]
  const out: { recipe: Recipe; packs: InstalledPack[] }[] = []
  for (const recipe of list) {
    const copies = recipe.packs.map((x) => packs.filter((p) => sameFile(p, x)))
    if (copies.some((c) => !c.length)) continue
    // Every choice of one copy each; more than a few there never are.
    const sets = copies.reduce<InstalledPack[][]>((l, c) => l.flatMap((s) => c.map((p) => [...s, p])), [[]]).slice(0, 16)
    const good = new Set<InstalledPack>()
    for (const own of sets) {
      if (own.every((p) => good.has(p))) continue
      const key = [recipe.id, ...own.map((p) => `${p.path}|${p.size}|${p.mtime}`)].join('\n')
      if (!fits.has(key)) fits.set(key, !!(await applyRecipe(recipe, own.map((p) => p.path)).catch(() => null)))
      if (fits.get(key)) for (const p of own) good.add(p)
    }
    if (good.size) out.push({ recipe, packs: copies.flat().filter((p) => good.has(p)) })
  }
  return out
}
