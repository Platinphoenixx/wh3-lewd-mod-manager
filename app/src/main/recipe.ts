import { createHash } from 'node:crypto'
import { inflateRawSync } from 'node:zlib'
import type { Catalog } from '@catalog/schema'
import type { InstalledPack } from '@shared/api'
import { readPackFiles } from './pack'
import miaoAlchemy from './recipes/miao-alchemy.json'

/**
 * Repairs for mods that need more than one table written again (main/repair.ts). A recipe says, for each file the repair
 * changes, which pieces to copy from the player's own copy of the mod and the few bytes to put between them; nothing of
 * the mod itself is in it. The result is exactly the pack that was tested in the game: every file is compared with its hash, so
 * a recipe works for the version of the mod it was made from and no other. Made from the original packs and a tested repair
 * by wh3-dev-tools/alchemy/make_recipe.mjs, only with the mod author's permission.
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

const RECIPES: Recipe[] = [miaoAlchemy]

/** A mod whose recipe this app has can be repaired; the catalog only names the recipe, since it also reaches older apps. */
export function offerRecipes(c: Catalog): Catalog {
  for (const m of c.mods) if (m.recipe && RECIPES.some((r) => r.id === m.recipe)) m.repair = true
  return c
}

const sameFile = (p: InstalledPack, r: Recipe['packs'][number]) => p.file.toLowerCase() === r.file.toLowerCase() && p.size === r.size

/** The recipe's files made from the player's packs (in the recipe's order); null when they are not the version it is for. */
export async function applyRecipe(r: Recipe, paths: string[]): Promise<{ path: string; data: Buffer }[] | null> {
  const sources = await Promise.all(paths.map(async (path, i) => {
    const want = new Set(r.files.filter((f) => f[1] === i).map((f) => String(f[0]).toLowerCase()))
    return new Map((await readPackFiles(path, (p) => want.has(p.toLowerCase()))).map((f) => [f.path.toLowerCase(), f.data]))
  }))
  const all = inflateRawSync(Buffer.from(r.data, 'base64'))
  let at = 4
  let fresh = 4 + all.readUInt32LE(0)
  const num = (): number => {
    let n = 0
    for (let k = 1; ; k *= 128) {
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
      parts.push(all.subarray(fresh, fresh += add), source.subarray(pos, pos += copy))
    }
    const data = Buffer.concat(parts)
    if (createHash('sha256').update(data).digest('hex').slice(0, sha.length) !== sha) return null
    out.push({ path, data })
  }
  return out
}

/** The recipe for a pack, by its name and size (whether it really fits only applying it tells). */
export const recipeFor = (p: InstalledPack, recipes = RECIPES): Recipe | undefined => recipes.find((r) => r.packs.some((x) => sameFile(p, x)))

/** The packs of a recipe among these, in the recipe's order; null when one is missing. */
export function packsFor(r: Recipe, packs: InstalledPack[]): InstalledPack[] | null {
  const found = r.packs.flatMap((x) => packs.find((p) => sameFile(p, x)) ?? [])
  return found.length === r.packs.length ? found : null
}

/** The recipes that fit the installed packs, with the packs each is for. */
export async function fittingRecipes(packs: InstalledPack[], recipes = RECIPES): Promise<{ recipe: Recipe; packs: InstalledPack[] }[]> {
  const out: { recipe: Recipe; packs: InstalledPack[] }[] = []
  for (const recipe of recipes) {
    const own = packsFor(recipe, packs)
    if (own && await applyRecipe(recipe, own.map((p) => p.path)).catch(() => null)) out.push({ recipe, packs: own })
  }
  return out
}
